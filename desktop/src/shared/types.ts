/** Types partagés entre le processus principal et la fenêtre. */

export interface Entry {
  id: string;
  name: string;
  surname: string | null;
  ruleset: string;
  region: string;
  faction: string | null;
  class: string | null;
  level: number | null;
  guild: string | null;
  category: string;
  note: string;
  author: string;
  createdAt: number;
  updatedAt: number;
  disputed: boolean;
  hasEvidence: boolean;
  detected: boolean;
  screenshots: number;
  reporters: number;
  mine: boolean;
}

export interface Settings {
  /** Lancer l'application à l'ouverture de la session Windows (dans la zone de notification). */
  openAtLogin: boolean;
  /** La croix de la fenêtre la cache dans la zone de notification au lieu de quitter. */
  closeToTray: boolean;
  /** Notification Windows quand un nouveau joueur arrive dans la liste. */
  notifyNew: boolean;
  /** Message de bienvenue déjà vu. */
  welcomed: boolean;
  /** Bulle « l'application continue en arrière-plan » déjà montrée. */
  trayHintShown: boolean;
}

export type LogLevel = "info" | "ok" | "warn" | "error";

export interface LogLine {
  at: number;
  level: LogLevel;
  text: string;
}

export interface AppState {
  version: string;
  /** starting : lancement ; needs-folder : dossier du jeu introuvable ; ready : surveille le jeu. */
  phase: "starting" | "needs-folder" | "ready";
  wow: string | null;
  addonInstalled: boolean;
  registered: boolean;
  syncing: boolean;
  /** Dernière synchronisation réussie (ms). */
  lastSyncAt: number | null;
  error: { kind: "network" | "token" | "other"; message: string } | null;
  entries: Entry[];
  /** Modifications de l'add-on pas encore acceptées par le serveur. */
  pending: number;
  /** La liste a changé depuis la dernière connexion en jeu : /reload pour la voir. */
  needsReload: boolean;
  settings: Settings;
  update: { version: string } | null;
}

export interface RollInfo {
  name: string;
  surname?: string | null;
  class?: string | null;
  choice?: string;
  roll?: number | null;
  winner?: boolean;
}

export interface ReportDetails {
  id: string;
  player: {
    name: string;
    surname: string | null;
    ruleset: string;
    region: string;
    faction: string | null;
    class: string | null;
    level: number | null;
    guild: string | null;
  };
  category: string;
  note: string;
  source: "manual" | "addon_detected";
  status: string;
  author: string;
  mine: boolean;
  createdAt: string;
  updatedAt: string;
  evidence: {
    id: string;
    kind: "roll_log" | "screenshot";
    detected: string | null;
    takenAt: number | null;
    uploaded?: boolean;
    size?: number;
    payload: Record<string, unknown>;
  }[];
}

export type OpenTarget = "site" | "addon" | "config" | "addons" | "screenshots";
export type WindowAction = "minimize" | "maximize" | "close";

/** Ce que la fenêtre peut demander (exposé par preload.ts sous window.sbl). */
export interface Bridge {
  getState(): Promise<AppState>;
  getLog(): Promise<LogLine[]>;
  onState(cb: (s: AppState) => void): void;
  onLog(cb: (l: LogLine) => void): void;
  syncNow(): Promise<void>;
  chooseWow(): Promise<boolean>;
  report(id: string): Promise<ReportDetails>;
  screenshot(evidenceId: string): Promise<string>;
  setSettings(patch: Partial<Settings>): Promise<void>;
  rotateToken(): Promise<void>;
  reRegister(): Promise<void>;
  open(target: OpenTarget): Promise<void>;
  window(action: WindowAction): void;
}
