/**
 * Fichiers du jeu. L'application LIT seulement les SavedVariables de
 * Shared Blacklist (jamais celles d'un autre add-on) et ÉCRIT seulement dans
 * le dossier de l'add-on de données SharedBlacklist_Data. Elle ne touche
 * jamais aux SavedVariables, que le jeu réécrit à chaque déconnexion.
 */
import { existsSync, promises as fs, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parseSavedVariables, toJs, toLua } from "./lua.js";

export const ADDON = "SharedBlacklist";
export const DATA_ADDON = "SharedBlacklist_Data";

/** Dossiers où l'on cherche le client WoW Forever. */
export function candidateWowPaths(): string[] {
  const roots = new Set<string>();
  for (const drive of ["C", "D", "E", "F", "G"]) {
    for (const base of ["Program Files (x86)", "Program Files", "Games", "Jeux", ""]) {
      roots.add(path.join(`${drive}:\\`, base, "World of Warcraft", "_forever_"));
    }
    roots.add(path.join(`${drive}:\\`, "Battle.net", "World of Warcraft", "_forever_"));
  }
  return [...roots];
}

export function isWowFolder(dir: string): boolean {
  return existsSync(path.join(dir, "Interface", "AddOns")) && existsSync(path.join(dir, "WTF"));
}

export function findWowFolder(): string | null {
  return candidateWowPaths().find(isWowFolder) ?? null;
}

/** Accepte le dossier _forever_, « World of Warcraft » ou le dossier AddOns. */
export function normalizeWowFolder(input: string): string | null {
  const dir = path.resolve(input.replace(/^"|"$/g, ""));
  const tries = [dir, path.join(dir, "_forever_"), path.resolve(dir, "..", ".."), path.resolve(dir, "..", "..", "..")];
  return tries.find(isWowFolder) ?? null;
}

/** Fichiers SavedVariables de l'add-on, un par compte. */
export function savedVariablesFiles(wow: string): string[] {
  const accounts = path.join(wow, "WTF", "Account");
  if (!existsSync(accounts)) return [];
  const files: string[] = [];
  for (const account of readdirSync(accounts)) {
    const file = path.join(accounts, account, "SavedVariables", `${ADDON}.lua`);
    if (existsSync(file)) files.push(file);
  }
  return files;
}

export interface Outbox {
  file: string;
  ops: Record<string, unknown>[];
}

/** Lit la file d'envoi d'un fichier SavedVariables (sans exécuter le Lua). */
export async function readOutbox(file: string): Promise<Outbox> {
  const source = await fs.readFile(file, "utf8");
  const vars = parseSavedVariables(source);
  const db = vars.get("SharedBlacklistDB");
  const ops: Record<string, unknown>[] = [];
  if (db && typeof db === "object") {
    const outbox = db.hash.get("outbox");
    if (outbox && typeof outbox === "object") {
      for (const [ref, value] of outbox.hash) {
        const op = toJs(value);
        if (op && typeof op === "object" && !Array.isArray(op)) {
          const o = op as Record<string, unknown>;
          // Les preuves sont une liste ; une ancienne version en mettait une seule.
          if (o.evidence && !Array.isArray(o.evidence)) o.evidence = [o.evidence];
          ops.push({ ...o, ref });
        }
      }
    }
  }
  return { file, ops };
}

export async function readAllOutboxes(wow: string): Promise<{ ops: Record<string, unknown>[]; files: string[]; errors: string[] }> {
  const ops: Record<string, unknown>[] = [];
  const errors: string[] = [];
  const files = savedVariablesFiles(wow);
  const seen = new Set<string>();
  for (const file of files) {
    try {
      const box = await readOutbox(file);
      for (const op of box.ops) {
        if (!seen.has(op.ref as string)) {
          seen.add(op.ref as string);
          ops.push(op);
        }
      }
    } catch (err) {
      errors.push(`${file} : ${(err as Error).message}`);
    }
  }
  return { ops, files, errors };
}

/** Date de dernière modification la plus récente des SavedVariables (pour la surveillance). */
export function savedVariablesStamp(wow: string): string {
  return savedVariablesFiles(wow)
    .map((f) => {
      try {
        const s = statSync(f);
        return `${f}:${s.mtimeMs}:${s.size}`;
      } catch {
        return f;
      }
    })
    .join("|");
}

// ---------------------------------------------------------------------------
// Add-on de données
// ---------------------------------------------------------------------------

function readFileSyncUtf8(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function interfaceVersion(wow: string): string {
  const toc = readFileSyncUtf8(path.join(wow, "Interface", "AddOns", ADDON, `${ADDON}.toc`)) ?? "";
  return /^## Interface:\s*([0-9, ]+)/m.exec(toc)?.[1].trim() ?? "16001";
}

export function dataFolder(wow: string): string {
  return path.join(wow, "Interface", "AddOns", DATA_ADDON);
}

export function addonInstalled(wow: string): boolean {
  return existsSync(path.join(wow, "Interface", "AddOns", ADDON, `${ADDON}.toc`));
}

async function writeAtomic(file: string, content: string) {
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, content, "utf8");
  await fs.rename(tmp, file);
}

/** Crée l'add-on de données s'il manque (son .toc suit la version de l'add-on). */
export async function ensureDataAddon(wow: string) {
  const dir = dataFolder(wow);
  await fs.mkdir(dir, { recursive: true });
  const toc = [
    `## Interface: ${interfaceVersion(wow)}`,
    "## Title: Shared Blacklist (data)",
    "## Notes: Shared list written by the Shared Blacklist companion app. Do not edit.",
    "## Notes-frFR: Liste partagée écrite par l'application compagnon Shared Blacklist. Ne pas modifier.",
    "## Author: AgouhaForever",
    "## Version: 1",
    "",
    "Data.lua",
    "",
  ].join("\n");
  const tocFile = path.join(dir, `${DATA_ADDON}.toc`);
  if (readFileSyncUtf8(tocFile) !== toc) await writeAtomic(tocFile, toc);
}

export interface DataFile {
  format: number;
  syncedAt: number;
  group: { id?: string; name: string };
  acked: Record<string, string>;
  rejected: Record<string, string>;
  entries: Record<string, unknown>[];
}

export function renderDataLua(data: DataFile): string {
  return [
    "-- Shared Blacklist : données partagées.",
    "-- Écrit par l'application compagnon à chaque synchronisation. Ne pas modifier :",
    "-- le fichier est remplacé à la prochaine synchronisation.",
    `SharedBlacklist_Data = ${toLua(data)}`,
    "",
  ].join("\n");
}

/** Écrit Data.lua (en remplaçant le fichier d'un coup). Renvoie false s'il n'a pas changé. */
export async function writeDataLua(wow: string, data: DataFile): Promise<boolean> {
  await ensureDataAddon(wow);
  const file = path.join(dataFolder(wow), "Data.lua");
  const content = renderDataLua(data);
  // syncedAt change à chaque fois : on compare le reste.
  const old = readFileSyncUtf8(file);
  const strip = (s: string) => s.replace(/syncedAt = \d+/, "");
  if (old !== null && strip(old) === strip(content)) return false;
  await writeAtomic(file, content);
  return true;
}

// ---------------------------------------------------------------------------
// Captures d'écran
// ---------------------------------------------------------------------------

/** WoWScrnShot_MMDDYY_HHMMSS.jpg (heure locale) → secondes depuis 1970. */
export function screenshotTime(fileName: string): number | null {
  const m = /^WoWScrnShot_(\d\d)(\d\d)(\d\d)_(\d\d)(\d\d)(\d\d)\.(jpe?g|png|tga)$/i.exec(fileName);
  if (!m) return null;
  const [, mo, d, y, h, mi, s] = m.map(Number) as unknown as number[];
  const date = new Date(2000 + y, mo - 1, d, h, mi, s);
  return Math.floor(date.getTime() / 1000);
}

/** La capture prise à cette heure (± quelques secondes), ou null. */
export function findScreenshot(wow: string, takenAt: number): string | null {
  const dir = path.join(wow, "Screenshots");
  if (!existsSync(dir)) return null;
  let best: { file: string; diff: number } | null = null;
  for (const name of readdirSync(dir)) {
    let t = screenshotTime(name);
    const file = path.join(dir, name);
    if (t === null) {
      if (!/\.(jpe?g|png)$/i.test(name)) continue;
      try {
        t = Math.floor(statSync(file).mtimeMs / 1000);
      } catch {
        continue;
      }
    }
    // Le nom du fichier est donné à la capture ; l'add-on note l'heure à la fin.
    const diff = Math.abs(t - takenAt);
    if (diff <= 10 && (!best || diff < best.diff)) best = { file, diff };
  }
  return best?.file ?? null;
}
