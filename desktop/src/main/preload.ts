/** Pont entre la fenêtre (sans accès à Node) et le processus principal. */
import { contextBridge, ipcRenderer } from "electron";
import type { AppState, Bridge, LogLine } from "../shared/types";

const bridge: Bridge = {
  getState: () => ipcRenderer.invoke("state"),
  getLog: () => ipcRenderer.invoke("log"),
  onState: (cb) => void ipcRenderer.on("state", (_e, s: AppState) => cb(s)),
  onLog: (cb) => void ipcRenderer.on("log", (_e, l: LogLine) => cb(l)),
  syncNow: () => ipcRenderer.invoke("sync"),
  chooseWow: () => ipcRenderer.invoke("choose-wow"),
  report: (id) => ipcRenderer.invoke("report", id),
  screenshot: (id) => ipcRenderer.invoke("screenshot", id),
  setSettings: (patch) => ipcRenderer.invoke("settings", patch),
  rotateToken: () => ipcRenderer.invoke("rotate-token"),
  reRegister: () => ipcRenderer.invoke("re-register"),
  open: (target) => ipcRenderer.invoke("open", target),
  window: (action) => ipcRenderer.send("window", action),
};

contextBridge.exposeInMainWorld("sbl", bridge);
