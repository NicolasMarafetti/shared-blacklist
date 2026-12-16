// Assemble l'application dans dist/ : processus principal, pont (preload) et fenêtre.
// Le code de synchronisation vient de ../companion/src (partagé avec la version en ligne de commande).
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const dev = process.argv.includes("--dev");

rmSync(dist, { recursive: true, force: true });
mkdirSync(path.join(dist, "renderer"), { recursive: true });

const common = {
  bundle: true,
  sourcemap: dev ? "inline" : false,
  minify: !dev,
  logLevel: "warning",
  legalComments: "none",
  define: { __DEV__: dev ? "true" : "false" },
};

await Promise.all([
  build({
    ...common,
    entryPoints: [path.join(root, "src/main/index.ts")],
    outfile: path.join(dist, "main.cjs"),
    platform: "node",
    format: "cjs",
    target: "node22",
    external: ["electron"],
  }),
  build({
    ...common,
    entryPoints: [path.join(root, "src/main/preload.ts")],
    outfile: path.join(dist, "preload.cjs"),
    platform: "node",
    format: "cjs",
    target: "node22",
    external: ["electron"],
  }),
  build({
    ...common,
    entryPoints: [path.join(root, "src/renderer/app.ts")],
    outfile: path.join(dist, "renderer", "app.js"),
    platform: "browser",
    format: "iife",
    target: "chrome130",
    loader: { ".woff2": "file", ".woff": "file" },
    assetNames: "fonts/[name]-[hash]",
  }),
]);

cpSync(path.join(root, "src/renderer/index.html"), path.join(dist, "renderer", "index.html"));
cpSync(path.join(root, "src/renderer/assets"), path.join(dist, "renderer", "assets"), { recursive: true });
console.log("dist/ prêt");
