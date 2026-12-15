/** Réglages de l'application : %APPDATA%\SharedBlacklist\config.json. */
import { existsSync, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

export const DEFAULT_SERVER = "https://shared-blacklist.vercel.app";

export interface Config {
  server: string;
  token?: string;
  memberName?: string;
  groupId?: string;
  groupName?: string;
  wow?: string;
}

export function configDir(): string {
  if (process.env.SBL_HOME) return process.env.SBL_HOME;
  const base = process.env.APPDATA ?? path.join(os.homedir(), ".config");
  return path.join(base, "SharedBlacklist");
}

export function configFile(): string {
  return path.join(configDir(), "config.json");
}

export async function loadConfig(): Promise<Config> {
  const file = configFile();
  let config: Config = { server: DEFAULT_SERVER };
  if (existsSync(file)) {
    try {
      config = { ...config, ...JSON.parse(await fs.readFile(file, "utf8")) };
    } catch {
      throw new Error(`Le fichier de réglages est illisible : ${file}`);
    }
  }
  if (process.env.SBL_SERVER) config.server = process.env.SBL_SERVER;
  return config;
}

export async function saveConfig(config: Config): Promise<void> {
  await fs.mkdir(configDir(), { recursive: true });
  const file = configFile();
  const tmp = file + ".tmp";
  // Le jeton est personnel : le fichier n'est lisible que par l'utilisateur (sous Windows,
  // %APPDATA% l'est déjà).
  await fs.writeFile(tmp, JSON.stringify(config, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  await fs.rename(tmp, file);
}
