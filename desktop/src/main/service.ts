/**
 * Le travail de l'application, sans interface : trouver le jeu, s'inscrire,
 * surveiller les SavedVariables et synchroniser (même logique que la version
 * en ligne de commande, companion/src/cli.ts).
 */
import { EventEmitter } from "node:events";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { Api, ServerError } from "../../../companion/src/api.js";
import { loadConfig, saveConfig, type Config } from "../../../companion/src/config.js";
import { syncOnce } from "../../../companion/src/engine.js";
import { parseSavedVariables, toJs } from "../../../companion/src/lua.js";
import {
  addonInstalled,
  dataFolder,
  findWowFolder,
  normalizeWowFolder,
  savedVariablesFiles,
  savedVariablesStamp,
} from "../../../companion/src/wow.js";
import type { AppState, Entry, LogLevel, LogLine, ReportDetails, Settings } from "../shared/types";

declare const __DEV__: boolean; // remplacé au build (scripts/build.mjs)

const WATCH_EVERY = 3000; // regarde si le jeu a écrit ses SavedVariables
const FETCH_EVERY = 5 * 60 * 1000; // récupère les signalements des autres joueurs
const CATEGORY: Record<string, string> = {
  NINJA: "Ninja loot",
  TOXIC: "Toxique",
  SCAM: "Arnaque",
  ABANDON: "Abandon",
  OTHER: "Autre",
};

export interface ServiceEvents {
  state: [AppState];
  log: [LogLine];
  newEntries: [Entry[]];
}

export class Service extends EventEmitter<ServiceEvents> {
  private config!: Config;
  private stamp = "";
  private lastAttempt = 0;
  private failures = 0;
  private timer: NodeJS.Timeout | null = null;
  private log: LogLine[] = [];
  private knownIds: Set<string> | null = null;
  private shotCache = new Map<string, string>();
  /** Date des SavedVariables à la dernière connexion en jeu, pour savoir si un /reload est utile. */
  private gameLoadStamp = 0;
  private dataWrittenAt = 0;
  private signature: string | null = null;

  state: AppState;

  constructor(version: string, settings: Settings) {
    super();
    this.state = {
      version,
      phase: "starting",
      wow: null,
      addonInstalled: false,
      registered: false,
      syncing: false,
      lastSyncAt: null,
      error: null,
      entries: [],
      pending: 0,
      needsReload: false,
      settings,
      update: null,
    };
  }

  getLog() {
    return this.log;
  }

  private set(patch: Partial<AppState>) {
    Object.assign(this.state, patch);
    this.emit("state", this.state);
  }

  private say(level: LogLevel, text: string) {
    const line = { at: Date.now(), level, text };
    this.log.push(line);
    if (this.log.length > 400) this.log.splice(0, this.log.length - 400);
    this.emit("log", line);
  }

  setSettings(settings: Settings) {
    this.set({ settings });
  }

  setUpdate(version: string | null) {
    this.set({ update: version ? { version } : null });
  }

  // -------------------------------------------------------------------------
  // Démarrage
  // -------------------------------------------------------------------------

  async start() {
    this.config = await loadConfig();
    const wow = this.config.wow && normalizeWowFolder(this.config.wow) ? this.config.wow : findWowFolder();
    if (!wow) {
      this.say("warn", "Dossier de WoW Forever introuvable : choisis-le pour commencer.");
      this.set({ phase: "needs-folder" });
      return;
    }
    await this.useWow(wow);
  }

  /** Dossier choisi par le joueur. Renvoie false s'il ne contient pas WoW Forever. */
  async chooseWow(input: string): Promise<boolean> {
    const wow = normalizeWowFolder(input);
    if (!wow) return false;
    await this.useWow(wow);
    return true;
  }

  private async useWow(wow: string) {
    if (this.config.wow !== wow) {
      this.config.wow = wow;
      await saveConfig(this.config);
    }
    const installed = addonInstalled(wow);
    this.set({ wow, addonInstalled: installed, phase: "ready", registered: !!this.config.token });
    this.say("info", `Dossier du jeu : ${wow}`);
    if (!installed) this.say("warn", "L'add-on Shared Blacklist n'est pas installé dans ce dossier.");
    this.readDataFile(true);
    this.stamp = savedVariablesStamp(wow);
    this.gameLoadStamp = this.newestSavedVariables();
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => void this.tick(false), WATCH_EVERY);
    await this.tick(true);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  // -------------------------------------------------------------------------
  // Inscription
  // -------------------------------------------------------------------------

  private async ensureRegistered() {
    const old = this.config as Config & Record<string, unknown>;
    const stale = ["groupId", "groupName", "memberName"].filter((k) => k in old);
    for (const k of stale) delete old[k];
    if (this.config.token) {
      if (stale.length) await saveConfig(this.config);
      return;
    }
    const res = await new Api(this.config).register();
    this.config.token = res.token;
    await saveConfig(this.config);
    this.set({ registered: true });
    this.say("ok", "Application inscrite : tu partages maintenant la liste commune.");
  }

  async rotateToken() {
    await this.ensureRegistered();
    const res = await new Api(this.config).rotateToken();
    this.config.token = res.token;
    await saveConfig(this.config);
    this.say("ok", "Nouveau jeton enregistré. L'ancien ne marche plus.");
  }

  /** Après un jeton refusé : nouvelle inscription (les signalements déjà envoyés restent sur le serveur). */
  async reRegister() {
    delete this.config.token;
    await saveConfig(this.config);
    this.set({ registered: false, error: null });
    await this.tick(true);
  }

  // -------------------------------------------------------------------------
  // Synchronisation
  // -------------------------------------------------------------------------

  syncNow() {
    return this.tick(true);
  }

  private async tick(force: boolean) {
    if (this.state.syncing || this.state.phase !== "ready" || !this.config.wow) return;
    const wow = this.config.wow;
    const now = savedVariablesStamp(wow);
    const changed = now !== this.stamp;
    if (changed) this.noteGameWrite();
    if (!force && !changed && Date.now() - this.lastAttempt < FETCH_EVERY) return;
    if (!force && this.state.error?.kind === "token") return;

    this.set({ syncing: true, addonInstalled: addonInstalled(wow) });
    try {
      if (changed) {
        // Le jeu écrit le fichier en plusieurs fois : on attend qu'il ait fini.
        await new Promise((r) => setTimeout(r, 1500));
        this.stamp = savedVariablesStamp(wow);
      }
      await this.ensureRegistered();
      const s = await syncOnce(this.config, (msg) => this.say("info", msg));
      const rejected = Object.entries(s.rejected);
      const pending = Math.max(0, s.sent - s.acked - rejected.length);
      const interesting = force || changed || s.written || s.uploaded > 0 || rejected.length > 0;
      if (interesting) {
        const parts = [`${s.entries} joueur(s) dans la liste`];
        if (s.acked > 0) parts.push(`${s.acked} modification(s) envoyée(s)`);
        if (s.uploaded > 0) parts.push(`${s.uploaded} capture(s) envoyée(s)`);
        this.say("ok", `Synchronisé : ${parts.join(", ")}.`);
      }
      for (const [ref, reason] of rejected) this.say("warn", `Refusé par le serveur (${reason}) : ${ref}`);
      if (pending > 0) this.say("info", `${pending} signalement(s) en attente (limite de 30 par jour) : ils partiront plus tard.`);
      if (s.missingScreenshots > 0) {
        this.say("warn", `${s.missingScreenshots} capture(s) introuvable(s) dans le dossier Screenshots pour l'instant.`);
      }
      this.failures = 0;
      this.readDataFile(false);
      this.set({ lastSyncAt: Date.now(), error: null, pending, registered: true });
    } catch (err) {
      this.failures++;
      const message = (err as Error).message;
      if (err instanceof ServerError && err.status === 401) {
        this.say("error", "Ton jeton n'est plus valable (il a été remplacé).");
        this.set({ error: { kind: "token", message: "Ton jeton personnel a été refusé par le serveur." } });
      } else {
        const kind = err instanceof ServerError && err.status === 0 ? "network" : "other";
        if (this.failures <= 3 || this.failures % 12 === 0) this.say("error", `Échec de la synchronisation : ${message}`);
        this.set({ error: { kind, message } });
      }
    } finally {
      this.lastAttempt = Date.now();
      this.set({ syncing: false, needsReload: this.computeNeedsReload() });
    }
  }

  // -------------------------------------------------------------------------
  // Liste (lue dans Data.lua, exactement ce que voit l'add-on)
  // -------------------------------------------------------------------------

  private readDataFile(initial: boolean) {
    if (!this.config.wow) return;
    const file = path.join(dataFolder(this.config.wow), "Data.lua");
    if (!existsSync(file)) return;
    try {
      const vars = parseSavedVariables(readFileSync(file, "utf8"));
      const data = toJs(vars.get("SharedBlacklist_Data") ?? null) as { entries?: unknown; syncedAt?: number } | null;
      const raw = Array.isArray(data?.entries) ? (data!.entries as Record<string, unknown>[]) : [];
      const entries = raw.filter((e) => e && typeof e.id === "string" && typeof e.name === "string") as unknown as Entry[];
      entries.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
      if (initial && data?.syncedAt) this.state.lastSyncAt = data.syncedAt * 1000;
      if (this.knownIds && !initial) {
        const fresh = entries.filter((e) => !this.knownIds!.has(e.id) && !e.mine);
        if (fresh.length) {
          for (const e of fresh) {
            const who = e.surname ? `${e.name} ${e.surname}` : e.name;
            this.say("info", `Nouveau dans la liste : ${who} (${CATEGORY[e.category] ?? e.category}).`);
          }
          this.emit("newEntries", fresh);
        }
      }
      if (__DEV__ && process.env.SBL_DEMO) entries.splice(0, entries.length, ...require("./demo").demoEntries);
      this.knownIds = new Set(entries.map((e) => e.id));
      const signature = JSON.stringify(entries);
      if (!initial && this.signature !== null && signature !== this.signature) {
        this.dataWrittenAt = Date.now();
        this.say("info", "Liste mise à jour : tape /reload en jeu pour la voir.");
      }
      this.signature = signature;
      this.set({ entries });
    } catch (err) {
      this.say("warn", `Data.lua illisible : ${(err as Error).message}`);
    }
  }

  // Le jeu réécrit les SavedVariables à la déconnexion et au /reload ; à ce moment-là il a
  // aussi relu Data.lua. Si Data.lua a changé après, la liste en jeu n'est pas à jour.
  private newestSavedVariables() {
    if (!this.config.wow) return 0;
    let newest = 0;
    for (const f of savedVariablesFiles(this.config.wow)) {
      try {
        newest = Math.max(newest, statSync(f).mtimeMs);
      } catch {
        /* fichier en cours d'écriture */
      }
    }
    return newest;
  }

  private noteGameWrite() {
    this.gameLoadStamp = Math.max(this.gameLoadStamp, this.newestSavedVariables());
  }

  private computeNeedsReload() {
    return this.dataWrittenAt > 0 && this.dataWrittenAt > this.gameLoadStamp;
  }

  // -------------------------------------------------------------------------
  // Détails d'un signalement
  // -------------------------------------------------------------------------

  async report(id: string): Promise<ReportDetails> {
    if (__DEV__ && process.env.SBL_DEMO) return require("./demo").demoReport(id);
    await this.ensureRegistered();
    const { report } = await new Api(this.config).report(id);
    return report as ReportDetails;
  }

  async screenshot(evidenceId: string): Promise<string> {
    const cached = this.shotCache.get(evidenceId);
    if (cached) return cached;
    if (__DEV__ && process.env.SBL_DEMO && process.env.SBL_DEMO_SHOT) {
      return `data:image/png;base64,${readFileSync(process.env.SBL_DEMO_SHOT).toString("base64")}`;
    }
    const bytes = Buffer.from(await new Api(this.config).downloadScreenshot(evidenceId));
    const mime = bytes[0] === 0x89 ? "image/png" : "image/jpeg";
    const url = `data:${mime};base64,${bytes.toString("base64")}`;
    if (this.shotCache.size > 40) this.shotCache.clear();
    this.shotCache.set(evidenceId, url);
    return url;
  }

  get server() {
    return this.config?.server;
  }
}
