// Paquet de l'add-on prêt à installer, fabriqué à partir de l'archive GitHub du dépôt public :
// un seul dossier SharedBlacklist/ avec les fichiers du jeu, comme le paquet CurseForge
// (mêmes exclusions que la liste « ignore » du .pkgmeta).
import { strFromU8, unzipSync, zipSync, type Zippable } from "fflate";

export const ADDON_REPO = "NicolasMarafetti/SharedBlacklist";
export const ADDON_FOLDER = "SharedBlacklist";
export const ADDON_ARCHIVE_URL = `https://codeload.github.com/${ADDON_REPO}/zip/refs/heads/main`;

const DEFAULT_IGNORE = ["README.md", "DESIGN.md", "PROMPT.md", "dist", "tests", ".github"];

// Liste « ignore: » d'un .pkgmeta (liste YAML simple).
export function pkgmetaIgnore(pkgmeta: string | undefined): string[] {
  if (!pkgmeta) return DEFAULT_IGNORE;
  const lines = pkgmeta.split(/\r?\n/);
  const start = lines.findIndex((l) => /^ignore:\s*$/.test(l));
  if (start < 0) return DEFAULT_IGNORE;
  const out: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const item = line.match(/^\s+-\s+["']?([^"'#]+?)["']?\s*$/);
    if (item) out.push(item[1].replace(/\/+$/, ""));
    else if (line.trim() !== "") break;
  }
  return out.length ? out : DEFAULT_IGNORE;
}

function ignored(rel: string, ignore: string[]) {
  if (rel.split("/").some((part) => part.startsWith("."))) return true;
  return ignore.some((p) => rel === p || rel.startsWith(`${p}/`));
}

export type AddonPackage = { zip: Uint8Array; version: string; files: string[] };

export function repackAddon(archive: Uint8Array): AddonPackage {
  const entries = unzipSync(archive);
  const names = Object.keys(entries);
  // L'archive GitHub met tout dans un dossier racine (ex. SharedBlacklist-main/).
  const root = names[0]?.split("/")[0] ?? "";
  const prefix = names.every((n) => n.startsWith(`${root}/`)) ? `${root}/` : "";

  const pkgmeta = entries[`${prefix}.pkgmeta`];
  const ignore = pkgmetaIgnore(pkgmeta ? strFromU8(pkgmeta) : undefined);

  const out: Zippable = {};
  const files: string[] = [];
  for (const name of names) {
    if (name.endsWith("/")) continue;
    const rel = name.slice(prefix.length);
    if (!rel || ignored(rel, ignore)) continue;
    out[`${ADDON_FOLDER}/${rel}`] = entries[name];
    files.push(rel);
  }

  const toc = entries[`${prefix}${ADDON_FOLDER}.toc`];
  if (!toc) throw new Error(`${ADDON_FOLDER}.toc introuvable dans l'archive`);
  const tocText = strFromU8(toc);
  for (const line of tocText.split(/\r?\n/)) {
    const file = line.trim();
    if (file && !file.startsWith("#") && !files.includes(file.replace(/\\/g, "/"))) {
      throw new Error(`fichier du .toc absent du paquet : ${file}`);
    }
  }
  const version = tocText.match(/^##\s*Version:\s*(\S+)/m)?.[1] ?? "dev";

  files.sort();
  return { zip: zipSync(out, { level: 9 }), version, files };
}
