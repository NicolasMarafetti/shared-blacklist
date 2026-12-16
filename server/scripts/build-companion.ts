// Fabrique l'application compagnon pour Windows (SharedBlacklist.exe) pendant le build du site,
// pour la servir depuis public/. Fonctionne aussi sous Linux (build Vercel) : le programme est
// injecté dans le node.exe officiel de la même version de Node, vérifié par sa somme SHA-256.
import { execFileSync, execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { inject } from "postject";

const SERVER = process.cwd();
const COMPANION = path.resolve(SERVER, "../companion");
const PUBLIC = path.join(SERVER, "public");
const EXE = path.join(PUBLIC, "SharedBlacklist.exe");
const INFO = path.join(PUBLIC, "SharedBlacklist.json");
const CACHE = path.join(SERVER, "node_modules", ".cache", "sbl-node");
const FUSE = "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2";
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

function log(message: string) {
  console.log(`[companion] ${message}`);
}

function sha256(data: Buffer) {
  return createHash("sha256").update(data).digest("hex");
}

function run(cmd: string, args: string[], cwd: string) {
  execFileSync(cmd, args, { cwd, stdio: "inherit" });
}

// npm, lancé par Node lui-même quand c'est possible (pas de shell, y compris sous Windows).
function runNpm(args: string[], cwd: string) {
  const cli = process.env.npm_execpath;
  if (cli && /\.c?js$/.test(cli)) run(process.execPath, [cli, ...args], cwd);
  else execSync(`${npm} ${args.join(" ")}`, { cwd, stdio: "inherit" });
}

async function download(url: string): Promise<Buffer> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url} : HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      lastError = err;
      log(`téléchargement raté (${attempt}/3) : ${String(err)}`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
  throw lastError;
}

// node.exe officiel (Windows x64) de la version de Node qui fait le build.
async function windowsNode(): Promise<Buffer> {
  const version = process.version;
  const cached = path.join(CACHE, `node-${version}-win-x64.exe`);
  if (existsSync(cached)) {
    log(`node.exe ${version} (cache)`);
    return readFileSync(cached);
  }
  const base = `https://nodejs.org/dist/${version}`;
  log(`téléchargement de node.exe ${version}`);
  const sums = (await download(`${base}/SHASUMS256.txt`)).toString("utf8");
  const expected = sums.match(/^([0-9a-f]{64})\s+win-x64\/node\.exe$/m)?.[1];
  if (!expected) throw new Error("somme SHA-256 de win-x64/node.exe introuvable");
  const exe = await download(`${base}/win-x64/node.exe`);
  if (sha256(exe) !== expected) throw new Error("node.exe téléchargé : somme SHA-256 incorrecte");
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(cached, exe);
  return exe;
}

// Retire la signature Authenticode de nodejs.org : elle ne serait plus valable après l'injection.
function stripSignature(exe: Buffer): Buffer {
  const pe = exe.readUInt32LE(0x3c);
  if (exe.toString("latin1", pe, pe + 4) !== "PE\0\0") throw new Error("node.exe : en-tête PE invalide");
  const optional = pe + 24;
  if (exe.readUInt16LE(optional) !== 0x20b) throw new Error("node.exe : PE32+ attendu");
  const security = optional + 112 + 4 * 8;
  const offset = exe.readUInt32LE(security);
  const size = exe.readUInt32LE(security + 4);
  if (offset === 0 || size === 0) return exe;
  if (offset + size !== exe.length) throw new Error("node.exe : signature inattendue");
  const out = Buffer.from(exe.subarray(0, offset));
  out.writeUInt32LE(0, security);
  out.writeUInt32LE(0, security + 4);
  return out;
}

async function main() {
  if (process.env.SBL_SKIP_EXE === "1") {
    log("SBL_SKIP_EXE=1 : pas d'exécutable");
    return;
  }
  const version = JSON.parse(readFileSync(path.join(COMPANION, "package.json"), "utf8")).version as string;

  if (!existsSync(path.join(COMPANION, "node_modules", "esbuild"))) {
    runNpm(["ci", "--include=dev", "--no-audit", "--no-fund"], COMPANION);
  }
  runNpm(["run", "build"], COMPANION);

  const blob = path.join(COMPANION, "dist", "sea-prep.blob");
  const config = path.join(COMPANION, "dist", "sea-blob-config.json");
  writeFileSync(
    config,
    JSON.stringify({
      main: path.join(COMPANION, "dist", "sbl.cjs"),
      output: blob,
      disableExperimentalSEAWarning: true,
      useCodeCache: false,
      useSnapshot: false,
    }),
  );
  run(process.execPath, ["--experimental-sea-config", config], COMPANION);

  mkdirSync(PUBLIC, { recursive: true });
  const tmp = `${EXE}.tmp`;
  writeFileSync(tmp, stripSignature(await windowsNode()));
  await inject(tmp, "NODE_SEA_BLOB", readFileSync(blob), { sentinelFuse: FUSE });
  rmSync(EXE, { force: true });
  renameSync(tmp, EXE);

  const exe = readFileSync(EXE);
  const info = {
    version,
    node: process.version,
    size: statSync(EXE).size,
    sha256: sha256(exe),
    builtAt: new Date().toISOString(),
  };
  writeFileSync(INFO, JSON.stringify(info, null, 2));
  log(`SharedBlacklist.exe ${version} : ${(info.size / 1048576).toFixed(1)} Mo, sha256 ${info.sha256}`);
}

main().catch((err) => {
  console.error("[companion] échec :", err);
  process.exit(1);
});
