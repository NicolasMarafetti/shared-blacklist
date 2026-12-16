/** Réglages de la fenêtre : %APPDATA%\SharedBlacklist\app\settings.json (à côté de config.json). */
import { existsSync, promises as fs, readFileSync } from "node:fs";
import path from "node:path";
import type { Settings } from "../shared/types";

export const DEFAULT_SETTINGS: Settings = {
  openAtLogin: true,
  closeToTray: true,
  notifyNew: true,
  welcomed: false,
  trayHintShown: false,
};

export function loadSettings(dir: string): Settings {
  const file = path.join(dir, "settings.json");
  if (!existsSync(file)) return { ...DEFAULT_SETTINGS };
  try {
    const raw = JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, "")) as Partial<Settings>;
    const out = { ...DEFAULT_SETTINGS };
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
      if (typeof raw[key] === "boolean") out[key] = raw[key] as boolean;
    }
    return out;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(dir: string, settings: Settings) {
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, "settings.json");
  await fs.writeFile(file + ".tmp", JSON.stringify(settings, null, 2) + "\n", "utf8");
  await fs.rename(file + ".tmp", file);
}

/** Ne garde que les clés connues, avec une valeur booléenne. */
export function cleanPatch(patch: unknown): Partial<Settings> {
  const out: Partial<Settings> = {};
  if (!patch || typeof patch !== "object") return out;
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    const v = (patch as Record<string, unknown>)[key];
    if (typeof v === "boolean") out[key] = v;
  }
  return out;
}
