/** Une synchronisation : SavedVariables → serveur → Data.lua, puis captures. */
import { promises as fs } from "node:fs";
import path from "node:path";
import { Api } from "./api.js";
import type { Config } from "./config.js";
import { findScreenshot, readAllOutboxes, writeDataLua } from "./wow.js";

export interface SyncSummary {
  sent: number;
  acked: number;
  rejected: Record<string, string>;
  entries: number;
  written: boolean;
  uploaded: number;
  missingScreenshots: number;
  readErrors: string[];
}

export async function syncOnce(config: Config, log: (msg: string) => void = () => {}): Promise<SyncSummary> {
  if (!config.token || !config.groupId) throw new Error("Pas encore de cercle : crée-le ou rejoins-le d'abord.");
  if (!config.wow) throw new Error("Dossier de WoW Forever inconnu.");
  const api = new Api(config);

  const { ops, errors } = await readAllOutboxes(config.wow);
  for (const e of errors) log(`Fichier illisible, ignoré : ${e}`);

  const result = await api.sync(config.groupId, ops);

  const written = await writeDataLua(config.wow, {
    format: 2,
    syncedAt: result.syncedAt,
    group: { id: config.groupId, name: config.groupName ?? "" },
    acked: result.acked,
    rejected: result.rejected,
    entries: result.entries,
  });

  let uploaded = 0;
  let missing = 0;
  for (const up of result.uploads) {
    const file = findScreenshot(config.wow, up.takenAt);
    if (!file) {
      missing++;
      continue;
    }
    if (!/\.(jpe?g|png)$/i.test(file)) {
      log(`Capture ${path.basename(file)} ignorée : seuls les formats JPEG et PNG sont acceptés.`);
      missing++;
      continue;
    }
    try {
      const bytes = new Uint8Array(await fs.readFile(file));
      await api.uploadScreenshot(up.evidenceId, bytes);
      uploaded++;
      log(`Capture envoyée : ${path.basename(file)}`);
    } catch (err) {
      log(`Capture ${path.basename(file)} non envoyée : ${(err as Error).message}`);
      missing++;
    }
  }

  return {
    sent: ops.length,
    acked: Object.keys(result.acked).length,
    rejected: result.rejected,
    entries: result.entries.length,
    written,
    uploaded,
    missingScreenshots: missing,
    readErrors: errors,
  };
}
