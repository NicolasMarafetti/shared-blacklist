/**
 * Shared Blacklist — application Windows (Electron).
 * Fenêtre, icône dans la zone de notification, lancement avec Windows.
 */
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, shell, Tray } from "electron";
import path from "node:path";
import { configDir } from "../../../companion/src/config.js";
import { dataFolder } from "../../../companion/src/wow.js";
import type { OpenTarget, Settings, WindowAction } from "../shared/types";
import { Service } from "./service";
import { cleanPatch, loadSettings, saveSettings } from "./settings";

const APP_ID = "app.sharedblacklist.desktop";
const SITE = "https://shared-blacklist.vercel.app";
const START_HIDDEN = process.argv.includes("--hidden");

// Tout reste dans %APPDATA%\SharedBlacklist (config.json de la version en ligne de commande compris).
const appDir = path.join(configDir(), "app");
app.setPath("userData", appDir);
app.setAppUserModelId(APP_ID);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  void main();
}

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;

function asset(name: string) {
  return path.join(__dirname, "renderer", "assets", name);
}

function createWindow(service: Service, show: boolean) {
  win = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 960,
    minHeight: 640,
    frame: false,
    show: false,
    backgroundColor: "#0b0806",
    title: "Shared Blacklist",
    icon: asset("emblem.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  win.removeMenu();
  void win.loadFile(path.join(__dirname, "renderer", "index.html"));
  win.once("ready-to-show", () => {
    if (show) win?.show();
    if (!app.isPackaged && process.env.SBL_CAPTURE) void devCapture(process.env.SBL_CAPTURE);
  });
  // Liens : seulement vers le navigateur, jamais dans la fenêtre.
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.on("close", (e) => {
    if (quitting || !service.state.settings.closeToTray) return;
    e.preventDefault();
    win?.hide();
    if (!service.state.settings.trayHintShown && Notification.isSupported()) {
      new Notification({
        title: "Shared Blacklist continue en arrière-plan",
        body: "Elle surveille le jeu depuis la zone de notification, à côté de l'horloge.",
        icon: asset("emblem.png"),
      }).show();
      void updateSettings(service, { trayHintShown: true });
    }
  });
  win.on("closed", () => {
    win = null;
  });
}

// Développement seulement : captures de la fenêtre (SBL_CAPTURE=dossier, SBL_STEPS=JSON
// [[nom, script], …] exécutés l'un après l'autre dans la fenêtre), puis fermeture.
async function devCapture(dir: string) {
  const { writeFileSync, mkdirSync } = await import("node:fs");
  mkdirSync(dir, { recursive: true });
  const steps = JSON.parse(process.env.SBL_STEPS ?? '[["main",""]]') as [string, string][];
  await new Promise((r) => setTimeout(r, 4000));
  for (const [name, script] of steps) {
    if (!win) break;
    if (script) await win.webContents.executeJavaScript(script);
    await new Promise((r) => setTimeout(r, 1500));
    writeFileSync(path.join(dir, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  }
  quit();
}

function showWindow(service: Service) {
  if (!win) createWindow(service, true);
  else {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
}

function createTray(service: Service) {
  tray = new Tray(nativeImage.createFromPath(asset("tray.png")).resize({ width: 16, height: 16 }));
  const refresh = () => {
    const s = service.state;
    const status = s.error ? "problème de connexion" : s.syncing ? "synchronisation…" : `${s.entries.length} joueur(s) dans la liste`;
    tray?.setToolTip(`Shared Blacklist — ${status}`);
    tray?.setContextMenu(
      Menu.buildFromTemplate([
        { label: "Ouvrir Shared Blacklist", click: () => showWindow(service) },
        { label: "Synchroniser maintenant", enabled: s.phase === "ready" && !s.syncing, click: () => void service.syncNow() },
        { type: "separator" },
        { label: "Quitter", click: () => quit() },
      ]),
    );
  };
  refresh();
  let last = "";
  service.on("state", (s) => {
    const key = `${s.error?.kind}|${s.syncing}|${s.entries.length}|${s.phase}`;
    if (key !== last) {
      last = key;
      refresh();
    }
  });
  tray.on("click", () => showWindow(service));
}

function quit() {
  quitting = true;
  app.quit();
}

async function updateSettings(service: Service, patch: Partial<Settings>) {
  const settings = { ...service.state.settings, ...patch };
  await saveSettings(appDir, settings);
  service.setSettings(settings);
  if ("openAtLogin" in patch) applyLoginItem(settings.openAtLogin);
}

function applyLoginItem(enabled: boolean) {
  if (!app.isPackaged) return; // pas en développement : ce serait electron.exe
  app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath, args: ["--hidden"] });
}

function compareVersions(a: string, b: string) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

async function checkUpdate(service: Service) {
  try {
    const res = await fetch(`${service.server ?? SITE}/SharedBlacklist-Setup.json`, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) return;
    const info = (await res.json()) as { version?: unknown };
    if (typeof info.version === "string" && compareVersions(info.version, app.getVersion()) > 0) service.setUpdate(info.version);
  } catch {
    /* hors ligne : on réessaiera */
  }
}

function registerIpc(service: Service) {
  const send = (channel: string, payload: unknown) => {
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  };
  service.on("state", (s) => send("state", s));
  service.on("log", (l) => send("log", l));

  ipcMain.handle("state", () => service.state);
  ipcMain.handle("log", () => service.getLog());
  ipcMain.handle("sync", () => service.syncNow());
  ipcMain.handle("choose-wow", async () => {
    const opts = {
      title: "Dossier de WoW Forever (_forever_)",
      properties: ["openDirectory"] as "openDirectory"[],
      defaultPath: service.state.wow ?? "C:\\Program Files (x86)\\World of Warcraft",
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || !res.filePaths[0]) return false;
    const ok = await service.chooseWow(res.filePaths[0]);
    if (!ok && win) {
      await dialog.showMessageBox(win, {
        type: "warning",
        title: "Shared Blacklist",
        message: "Ce dossier ne contient pas WoW Forever.",
        detail: "Choisis le dossier « _forever_ » (celui qui contient Interface et WTF), ou le dossier « World of Warcraft ».",
      });
    }
    return ok;
  });
  ipcMain.handle("report", (_e, id: unknown) => {
    if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Signalement inconnu.");
    return service.report(id);
  });
  ipcMain.handle("screenshot", (_e, id: unknown) => {
    if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Capture inconnue.");
    return service.screenshot(id);
  });
  ipcMain.handle("settings", (_e, patch: unknown) => updateSettings(service, cleanPatch(patch)));
  ipcMain.handle("rotate-token", () => service.rotateToken());
  ipcMain.handle("re-register", () => service.reRegister());
  ipcMain.handle("open", async (_e, target: OpenTarget) => {
    const wow = service.state.wow;
    switch (target) {
      case "site":
        return void (await shell.openExternal(SITE));
      case "addon":
        return void (await shell.openExternal(`${SITE}/SharedBlacklist.zip`));
      case "config":
        return void (await shell.openPath(configDir()));
      case "addons":
        if (wow) await shell.openPath(path.dirname(dataFolder(wow)));
        return;
      case "screenshots":
        if (wow) await shell.openPath(path.join(wow, "Screenshots"));
        return;
    }
  });
  ipcMain.on("window", (_e, action: WindowAction) => {
    if (!win) return;
    if (action === "minimize") win.minimize();
    else if (action === "maximize") win.isMaximized() ? win.unmaximize() : win.maximize();
    else if (action === "close") win.close();
  });
}

async function main() {
  await app.whenReady();
  const settings = loadSettings(appDir);
  const service = new Service(app.getVersion(), settings);

  registerIpc(service);
  createTray(service);
  createWindow(service, !START_HIDDEN);
  app.on("second-instance", () => showWindow(service));
  app.on("before-quit", () => {
    quitting = true;
    service.stop();
  });
  // Fenêtre fermée et pas de zone de notification voulue : on quitte.
  app.on("window-all-closed", () => {
    if (!service.state.settings.closeToTray) quit();
  });

  service.on("newEntries", (fresh) => {
    if (!service.state.settings.notifyNew || !Notification.isSupported()) return;
    const names = fresh.slice(0, 3).map((e) => (e.surname ? `${e.name} ${e.surname}` : e.name));
    const more = fresh.length > 3 ? ` et ${fresh.length - 3} autre(s)` : "";
    const n = new Notification({
      title: fresh.length > 1 ? "Nouveaux joueurs dans la liste" : "Nouveau joueur dans la liste",
      body: `${names.join(", ")}${more}. Tape /reload en jeu pour mettre la liste à jour.`,
      icon: asset("emblem.png"),
    });
    n.on("click", () => showWindow(service));
    n.show();
  });

  // Réappliqué à chaque lancement : suit le chemin de l'exécutable après une mise à jour.
  applyLoginItem(settings.openAtLogin);
  await service.start().catch((err) => console.error(err));
  void checkUpdate(service);
  setInterval(() => void checkUpdate(service), 6 * 60 * 60 * 1000);
}
