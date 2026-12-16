/** Fenêtre de Shared Blacklist. Tout texte venu du serveur passe par esc(). */
import "./app.css";
import type { AppState, Bridge, Entry, LogLine, ReportDetails, RollInfo } from "../shared/types";
import { CATEGORY, CHOICE, CLASS, RULE, RULESET } from "./labels";

declare global {
  interface Window {
    sbl: Bridge;
  }
}

const sbl = window.sbl;
const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

let state: AppState | null = null;
let log: LogLine[] = [];
let view: "list" | "log" | "settings" = "list";
let query = "";
let filter = "ALL";
let selected: string | null = null;
let detailToken = 0;

// ---------------------------------------------------------------------------
// Outils
// ---------------------------------------------------------------------------

function esc(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

const known = (map: Record<string, string>, key: string | null | undefined) => (key ? (map[key] ?? key) : "");
const safeKey = (key: string | null | undefined) => (key ?? "").replace(/[^A-Z_]/gi, "");
const fullName = (p: { name: string; surname?: string | null }) => (p.surname ? `${p.name} ${p.surname}` : p.name);

const rtf = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });
function ago(ms: number | null) {
  if (!ms) return "jamais";
  const s = Math.round((ms - Date.now()) / 1000);
  const abs = Math.abs(s);
  if (abs < 45) return "à l'instant";
  if (abs < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(s / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(Math.round(s / 86400), "day");
  return new Date(ms).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}
const dateTime = (sec: number) =>
  new Date(sec * 1000).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const ICON = {
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M4 7h3l2-3h6l2 3h3v12H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  warn: '<svg viewBox="0 0 24 24"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/></svg>',
  dice: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1.2"/><circle cx="15" cy="15" r="1.2"/><circle cx="15" cy="9" r="1.2"/><circle cx="9" cy="15" r="1.2"/></svg>',
  sync: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M3 6h6l2 2h10v11H3z"/></svg>',
  close: '<svg viewBox="0 0 12 12"><path d="M3 3l6 6M9 3l-6 6"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z"/></svg>',
};

// ---------------------------------------------------------------------------
// Navigation et fenêtre
// ---------------------------------------------------------------------------

document.querySelectorAll<HTMLButtonElement>("[data-win]").forEach((b) =>
  b.addEventListener("click", () => sbl.window(b.dataset.win as "minimize" | "maximize" | "close")),
);

document.querySelectorAll<HTMLButtonElement>(".tab").forEach((b) =>
  b.addEventListener("click", () => {
    view = b.dataset.view as typeof view;
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t === b));
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("hidden", v.id !== `view-${view}`));
    if (view !== "list") closeDetail();
    if (view === "log") renderLog(true);
    if (view === "settings") renderSettings();
  }),
);

$<HTMLInputElement>("#search").addEventListener("input", (e) => {
  query = (e.target as HTMLInputElement).value.trim().toLowerCase();
  renderRows();
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (!$("#lightbox").classList.contains("hidden")) $("#lightbox").classList.add("hidden");
    else closeDetail();
  }
  if (e.key === "f" && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    $("#search").focus();
  }
});

$("#lightbox").addEventListener("click", () => $("#lightbox").classList.add("hidden"));

// Boutons déclarés par data-action dans le HTML produit.
document.addEventListener("click", async (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-action]");
  if (!el || (el as HTMLButtonElement).disabled) return;
  const action = el.dataset.action!;
  switch (action) {
    case "sync":
      return void sbl.syncNow();
    case "choose-wow":
      return void sbl.chooseWow();
    case "open-site":
      return void sbl.open("site");
    case "get-addon":
      return void sbl.open("addon");
    case "open-config":
      return void sbl.open("config");
    case "open-addons":
      return void sbl.open("addons");
    case "open-screenshots":
      return void sbl.open("screenshots");
    case "re-register":
      return void sbl.reRegister();
    case "rotate-token":
      if (confirm("Remplacer ton jeton personnel ? L'ancien ne marchera plus. Tes signalements restent les tiens.")) {
        await sbl.rotateToken().catch((err) => alert((err as Error).message));
      }
      return;
    case "welcome": {
      const login = $<HTMLInputElement>("#welcome-login");
      await sbl.setSettings({ welcomed: true, openAtLogin: login ? login.checked : true });
      return;
    }
    case "close-detail":
      return closeDetail();
    case "filter":
      filter = el.dataset.value ?? "ALL";
      renderChips();
      renderRows();
      return;
    case "row":
      return openDetail(el.dataset.id!);
    case "shot": {
      const img = el.querySelector("img");
      if (img?.src) {
        $<HTMLImageElement>("#lightbox img").src = img.src;
        $("#lightbox").classList.remove("hidden");
      }
      return;
    }
  }
});

document.addEventListener("change", (e) => {
  const el = e.target as HTMLInputElement;
  const key = el.dataset.setting;
  if (key) void sbl.setSettings({ [key]: el.checked });
});

// ---------------------------------------------------------------------------
// État
// ---------------------------------------------------------------------------

function render() {
  if (!state) return;
  renderStatus();
  renderBanners();
  renderStats();
  renderChips();
  renderRows();
  renderOverlay();
  renderStatusbar();
  if (view === "settings") renderSettings();
}

function renderStatus() {
  const s = state!;
  let gem = "ok";
  let title = "En veille";
  let sub = `Synchronisé ${ago(s.lastSyncAt)}`;
  if (s.phase === "needs-folder") {
    gem = "off";
    title = "Jeu introuvable";
    sub = "Choisis le dossier du jeu";
  } else if (s.phase === "starting") {
    gem = "busy";
    title = "Démarrage…";
    sub = "";
  } else if (s.syncing) {
    gem = "busy";
    title = "Synchronisation…";
  } else if (s.error?.kind === "token") {
    gem = "bad";
    title = "Jeton refusé";
    sub = "Nouvelle inscription nécessaire";
  } else if (s.error) {
    gem = "bad";
    title = s.error.kind === "network" ? "Hors ligne" : "Problème";
    sub = `Dernière synchro ${ago(s.lastSyncAt)}`;
  }
  $("#status").innerHTML = `
    <div class="status-line">
      <span class="gem gem-${gem}"></span>
      <div><strong>${esc(title)}</strong><small>${esc(sub)}</small></div>
    </div>
    <p class="status-hint">${s.phase === "ready" ? "Surveille le jeu et partage tes signalements." : "&nbsp;"}</p>
    <button class="btn btn-red wide" data-action="sync" ${s.phase !== "ready" || s.syncing ? "disabled" : ""}>
      ${ICON.sync}<span>Synchroniser</span>
    </button>`;
}

function banner(kind: "gold" | "red" | "blue", icon: string, text: string, buttons = "") {
  return `<div class="banner banner-${kind}"><span class="banner-icon">${icon}</span><p>${text}</p>${buttons}</div>`;
}

function renderBanners() {
  const s = state!;
  const out: string[] = [];
  if (s.update) {
    out.push(
      banner("gold", ICON.star, `La version <b>${esc(s.update.version)}</b> de l'application est disponible.`, `<button class="btn btn-gold" data-action="open-site">Télécharger</button>`),
    );
  }
  if (s.error?.kind === "token") {
    out.push(
      banner("red", ICON.warn, "Ton jeton personnel a été refusé par le serveur (il a sans doute été remplacé sur un autre ordinateur).", `<button class="btn btn-red" data-action="re-register">Nouvelle inscription</button>`),
    );
  } else if (s.error?.kind === "network") {
    out.push(banner("red", ICON.warn, "Le serveur est injoignable pour l'instant. L'application réessaie toute seule ; tes signalements attendent dans l'add-on."));
  } else if (s.error) {
    out.push(banner("red", ICON.warn, `La dernière synchronisation a échoué : ${esc(s.error.message)}`, `<button class="btn btn-red" data-action="sync">Réessayer</button>`));
  }
  if (s.phase === "ready" && !s.addonInstalled) {
    out.push(
      banner("red", ICON.warn, "L'add-on <b>Shared Blacklist</b> n'est pas installé dans ce dossier du jeu : sans lui, rien à partager.", `<button class="btn btn-gold" data-action="get-addon">Télécharger l'add-on</button><button class="btn btn-red" data-action="open-addons">Ouvrir AddOns</button>`),
    );
  }
  if (s.needsReload) {
    out.push(banner("blue", ICON.sync, "La liste a changé depuis ta connexion : tape <code>/reload</code> en jeu pour la voir."));
  }
  if (s.pending > 0) {
    out.push(banner("blue", ICON.warn, `${s.pending} signalement(s) en attente : la limite est de 30 par jour, ils partiront plus tard tout seuls.`));
  }
  $("#banners").innerHTML = out.join("");
}

function renderStats() {
  const e = state!.entries;
  const mine = e.filter((x) => x.mine).length;
  const detected = e.filter((x) => x.detected).length;
  const stat = (n: number, label: string, cls = "") => `<div class="stat frame ${cls}"><b>${n}</b><span>${label}</span></div>`;
  $("#stats").innerHTML =
    stat(e.length, e.length > 1 ? "joueurs dans la liste" : "joueur dans la liste") +
    stat(mine, mine > 1 ? "signalés par toi" : "signalé par toi", "stat-mine") +
    stat(detected, detected > 1 ? "repérés par l'add-on" : "repéré par l'add-on", "stat-detected");
}

function renderChips() {
  const e = state?.entries ?? [];
  const counts: Record<string, number> = {};
  for (const x of e) counts[x.category] = (counts[x.category] ?? 0) + 1;
  const chip = (value: string, label: string, n: number, cls = "") =>
    `<button class="chip ${cls} ${filter === value ? "on" : ""}" data-action="filter" data-value="${esc(value)}">${esc(label)}<i>${n}</i></button>`;
  const cats = Object.keys(CATEGORY).filter((c) => counts[c]);
  $("#chips").innerHTML =
    chip("ALL", "Tous", e.length) +
    chip("MINE", "Les miens", e.filter((x) => x.mine).length) +
    cats.map((c) => chip(c, CATEGORY[c], counts[c], `cat-${c}`)).join("");
}

function matches(x: Entry) {
  if (filter === "MINE" && !x.mine) return false;
  if (filter !== "ALL" && filter !== "MINE" && x.category !== filter) return false;
  if (!query) return true;
  const hay = [fullName(x), x.guild, x.note, known(CLASS, x.class), known(CATEGORY, x.category), known(RULESET, x.ruleset)]
    .join(" ")
    .toLowerCase();
  return hay.includes(query);
}

function renderRows() {
  if (!state) return;
  const list = state.entries.filter(matches);
  if (!list.length) {
    const empty = state.entries.length === 0;
    $("#rows").innerHTML = `<div class="empty">
      <img src="assets/emblem.png" alt="" />
      <h3>${empty ? "La liste est vide pour l'instant" : "Personne ne correspond"}</h3>
      <p>${
        empty
          ? "Quand un joueur aura été signalé par deux personnes différentes, ou repéré par l'add-on, il apparaîtra ici. En jeu, clic droit sur un nom pour le signaler."
          : "Essaie un autre nom, ou retire le filtre."
      }</p></div>`;
    return;
  }
  $("#rows").innerHTML = list
    .map((x) => {
      const cls = safeKey(x.class);
      const proofs = [
        x.detected ? `<span class="proof proof-detected" title="Détecté par l'add-on (jets en preuve)">${ICON.dice}</span>` : "",
        x.screenshots ? `<span class="proof" title="${x.screenshots} capture(s) d'écran">${ICON.camera}${x.screenshots > 1 ? `<i>${x.screenshots}</i>` : ""}</span>` : "",
        x.disputed ? `<span class="proof proof-disputed" title="Contesté">${ICON.warn}</span>` : "",
      ].join("");
      return `<button class="row ${selected === x.id ? "selected" : ""} ${x.mine ? "mine" : ""}" data-action="row" data-id="${esc(x.id)}">
        <span class="who"><b class="cls-${cls}">${esc(x.name)}</b>${x.surname ? ` <em>${esc(x.surname)}</em>` : ""}${x.guild ? `<small>&lt;${esc(x.guild)}&gt;</small>` : ""}</span>
        <span class="lvl">${x.level ?? "??"}</span>
        <span class="cls c-cls cls-${cls}">${esc(known(CLASS, x.class) || "—")}</span>
        <span class="realm c-realm"><i class="faction faction-${safeKey(x.faction)}"></i>${esc(known(RULESET, x.ruleset))}<small>${esc(x.region)}</small></span>
        <span><span class="badge cat-${safeKey(x.category)}">${esc(known(CATEGORY, x.category))}</span></span>
        <span class="reporters" title="${x.reporters} joueur(s) différent(s)">${"<i></i>".repeat(Math.min(x.reporters, 5))}<b>${x.reporters}</b></span>
        <span class="proofs">${proofs || '<span class="none">—</span>'}</span>
        <span class="date c-date" title="${esc(new Date(x.updatedAt * 1000).toLocaleString("fr-FR"))}">${esc(ago(x.updatedAt * 1000))}</span>
      </button>`;
    })
    .join("");
}

let overlayKind = "";
function renderOverlay() {
  const s = state!;
  const o = $("#overlay");
  const kind = s.phase === "needs-folder" ? "folder" : s.phase === "ready" && !s.settings.welcomed ? "welcome" : "";
  if (kind === overlayKind) return; // ne pas effacer une case que le joueur vient de cocher
  overlayKind = kind;
  if (kind === "folder") {
    o.innerHTML = `<div class="dialog frame">
      <img class="dialog-emblem" src="assets/emblem.png" alt="" />
      <h2>Où est installé WoW Forever ?</h2>
      <p>L'application n'a pas trouvé le jeu toute seule. Choisis le dossier <code>_forever_</code> (celui qui contient <code>Interface</code> et <code>WTF</code>), ou le dossier <code>World of Warcraft</code>.</p>
      <div class="dialog-actions"><button class="btn btn-gold big" data-action="choose-wow">${ICON.folder}<span>Choisir le dossier</span></button></div>
    </div>`;
    o.classList.remove("hidden");
  } else if (kind === "welcome") {
    o.innerHTML = `<div class="dialog frame">
      <img class="dialog-emblem" src="assets/emblem.png" alt="" />
      <h2>Bienvenue, aventurier !</h2>
      <ul class="dialog-list">
        <li>L'application relie l'add-on <b>Shared Blacklist</b> à la liste commune de tous les joueurs. Pas de compte, pas de code.</li>
        <li>Un joueur n'apparaît chez les autres qu'après <b>deux signalements de joueurs différents</b>, ou un jet anormal repéré par l'add-on.</li>
        <li>Elle lit seulement les données de l'add-on et écrit seulement dans <code>SharedBlacklist_Data</code>. Jamais tes identifiants Battle.net.</li>
        <li>Garde-la ouverte quand tu joues ; en jeu, la liste se met à jour à la connexion ou avec <code>/reload</code>.</li>
      </ul>
      <label class="check"><input type="checkbox" id="welcome-login" ${s.settings.openAtLogin ? "checked" : ""} /><span class="box"></span>
        <span>Lancer avec Windows, discrètement dans la zone de notification (recommandé)</span></label>
      <div class="dialog-actions"><button class="btn btn-gold big" data-action="welcome">Entrer</button></div>
    </div>`;
    o.classList.remove("hidden");
  } else {
    o.classList.add("hidden");
    o.innerHTML = "";
  }
}

function renderStatusbar() {
  const s = state!;
  $("#statusbar").innerHTML = `
    <span>${s.wow ? `${ICON.folder}<span class="path">${esc(s.wow)}</span>` : "Dossier du jeu inconnu"}</span>
    <span class="spacer"></span>
    <span>Add-on : ${s.addonInstalled ? '<b class="yes">installé</b>' : '<b class="no">absent</b>'}</span>
    <span>Version ${esc(s.version)}</span>`;
}

// ---------------------------------------------------------------------------
// Journal
// ---------------------------------------------------------------------------

function logLine(l: LogLine) {
  const t = new Date(l.at).toLocaleTimeString("fr-FR");
  return `<p class="log-${l.level}"><time>[${t}]</time> ${esc(l.text)}</p>`;
}

function renderLog(scroll: boolean) {
  const el = $("#log");
  el.innerHTML = log.length ? log.map(logLine).join("") : '<p class="log-info">Rien pour l\'instant.</p>';
  if (scroll) el.scrollTop = el.scrollHeight;
}

// ---------------------------------------------------------------------------
// Réglages
// ---------------------------------------------------------------------------

function toggle(key: keyof AppState["settings"], label: string, hint: string) {
  return `<label class="check"><input type="checkbox" data-setting="${key}" ${state!.settings[key] ? "checked" : ""} /><span class="box"></span>
    <span>${label}<small>${hint}</small></span></label>`;
}

function renderSettings() {
  const s = state!;
  $("#settings").innerHTML = `
    <div class="panel frame">
      <h3>Démarrage</h3>
      ${toggle("openAtLogin", "Lancer avec Windows", "L'application démarre discrètement dans la zone de notification : la liste reste à jour sans y penser.")}
      ${toggle("closeToTray", "La croix garde l'application en arrière-plan", "Pour quitter vraiment : clic droit sur l'icône près de l'horloge, puis Quitter.")}
      ${toggle("notifyNew", "Me prévenir quand un joueur arrive dans la liste", "Une notification Windows quand la liste commune s'agrandit.")}
    </div>
    <div class="panel frame">
      <h3>Le jeu</h3>
      <div class="kv"><span>Dossier</span><code>${esc(s.wow ?? "introuvable")}</code></div>
      <div class="kv"><span>Add-on</span>${s.addonInstalled ? '<b class="yes">Shared Blacklist installé</b>' : '<b class="no">pas installé</b>'}</div>
      <div class="actions">
        <button class="btn btn-red" data-action="choose-wow">${ICON.folder}<span>Changer de dossier</span></button>
        <button class="btn btn-red" data-action="open-addons" ${s.wow ? "" : "disabled"}>Ouvrir AddOns</button>
        <button class="btn btn-red" data-action="open-screenshots" ${s.wow ? "" : "disabled"}>Ouvrir Screenshots</button>
        <button class="btn btn-gold" data-action="get-addon">Télécharger l'add-on</button>
      </div>
    </div>
    <div class="panel frame">
      <h3>Inscription</h3>
      <p>Pas de compte : l'application a un <b>jeton personnel</b>, gardé sur cet ordinateur dans <code>%APPDATA%\\SharedBlacklist</code>. Ne le partage pas.</p>
      <div class="kv"><span>État</span>${s.registered ? '<b class="yes">inscrite à la liste commune</b>' : '<b class="no">pas encore inscrite</b>'}</div>
      <div class="actions">
        <button class="btn btn-red" data-action="rotate-token" ${s.registered ? "" : "disabled"}>Remplacer mon jeton</button>
        <button class="btn btn-red" data-action="open-config">Ouvrir le dossier des réglages</button>
      </div>
    </div>
    <div class="panel frame">
      <h3>À propos</h3>
      <p>Shared Blacklist ${esc(s.version)} · une liste noire commune à tous les joueurs de WoW Forever. L'application avertit, elle n'agit jamais à ta place en jeu.</p>
      <div class="actions"><button class="btn btn-gold" data-action="open-site">Site de Shared Blacklist</button></div>
    </div>`;
}

// ---------------------------------------------------------------------------
// Fiche d'un joueur (style infobulle du jeu)
// ---------------------------------------------------------------------------

function closeDetail() {
  selected = null;
  detailToken++;
  $("#detail").classList.add("hidden");
  document.querySelectorAll(".row.selected").forEach((r) => r.classList.remove("selected"));
}

function entryHead(x: Entry) {
  const cls = safeKey(x.class);
  const line2 = [x.level ? `Niveau ${x.level}` : null, known(CLASS, x.class) || null].filter(Boolean).join(" ");
  return `
    <button class="detail-close" data-action="close-detail" title="Fermer" aria-label="Fermer">${ICON.close}</button>
    <h2 class="cls-${cls}">${esc(fullName(x))}</h2>
    ${x.guild ? `<p class="tt-guild">&lt;${esc(x.guild)}&gt;</p>` : ""}
    ${line2 ? `<p class="tt-white">${esc(line2)}</p>` : ""}
    <p class="tt-faction faction-text-${safeKey(x.faction)}">${esc(x.faction ?? "Faction inconnue")} · ${esc(known(RULESET, x.ruleset))} · ${esc(x.region)}</p>
    <div class="tt-sep"></div>
    <p class="tt-cat cat-${safeKey(x.category)}">${esc(known(CATEGORY, x.category))}</p>
    ${x.note ? `<p class="tt-note">« ${esc(x.note)} »</p>` : ""}
    <p class="tt-meta">Signalé par <b>${x.reporters}</b> joueur${x.reporters > 1 ? "s" : ""} différent${x.reporters > 1 ? "s" : ""}${x.mine ? ", dont toi" : ""}</p>
    ${x.detected ? `<p class="tt-detected">${ICON.dice} Détecté par l'add-on</p>` : ""}
    ${x.disputed ? `<p class="tt-disputed">${ICON.warn} Signalement contesté</p>` : ""}`;
}

function rollsTable(rolls: RollInfo[], suspect: string) {
  if (!rolls.length) return "";
  return `<table class="rolls"><tbody>${rolls
    .map((r) => {
      const who = fullName(r);
      const isSuspect = who.toLowerCase() === suspect.toLowerCase() || r.name?.toLowerCase() === suspect.toLowerCase();
      return `<tr class="${isSuspect ? "suspect" : ""}">
        <td class="cls-${safeKey(r.class)}">${esc(who)}</td>
        <td class="choice choice-${safeKey(r.choice)}">${esc(known(CHOICE, r.choice))}</td>
        <td class="num">${r.roll ?? ""}</td>
        <td>${r.winner ? '<span class="won">gagné</span>' : ""}</td></tr>`;
    })
    .join("")}</tbody></table>`;
}

function evidenceHtml(r: ReportDetails) {
  const parts: string[] = [];
  const author = `<p class="tt-meta">Signalement de <b>${esc(r.author)}</b>, ${esc(
    new Date(r.createdAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }),
  )}${r.source === "addon_detected" ? " · <span class=\"tt-detected-inline\">détecté par l'add-on</span>" : ""}</p>`;
  parts.push(author);
  const rolls = r.evidence.filter((e) => e.kind === "roll_log");
  const shots = r.evidence.filter((e) => e.kind === "screenshot");
  for (const e of rolls) {
    const d = e.payload as Record<string, unknown>;
    parts.push(`<div class="ev">
      <p class="ev-title">${ICON.dice} <b>${esc(known(CHOICE, d.choice as string))}</b> sur <span class="item">[${esc(d.itemName ?? "objet inconnu")}]</span></p>
      <p class="ev-where">${esc(d.instance ?? "?")}${d.boss ? ` · ${esc(d.boss)}` : ""}${typeof d.at === "number" ? ` · ${esc(dateTime(d.at))}` : ""}</p>
      ${e.detected ? `<p class="ev-rule">${esc(known(RULE, e.detected))}</p>` : ""}
      ${rollsTable(Array.isArray(d.rolls) ? (d.rolls as RollInfo[]) : [], String(d.player ?? fullName(r.player)))}
    </div>`);
  }
  if (shots.length) {
    parts.push(`<p class="ev-heading">Captures d'écran</p><div class="shots">${shots
      .map((e) =>
        e.uploaded
          ? `<button class="shot loading" data-action="shot" data-shot="${esc(e.id)}" title="Agrandir"><img alt="" /><span>${e.takenAt ? esc(dateTime(e.takenAt)) : ""}</span></button>`
          : `<div class="shot missing"><span>Pas encore envoyée</span></div>`,
      )
      .join("")}</div>`);
  }
  if (!rolls.length && !shots.length) parts.push('<p class="tt-meta muted">Aucune preuve jointe.</p>');
  return parts.join("");
}

async function openDetail(id: string) {
  const x = state?.entries.find((e) => e.id === id);
  if (!x) return;
  selected = id;
  const token = ++detailToken;
  document.querySelectorAll(".row").forEach((r) => r.classList.toggle("selected", (r as HTMLElement).dataset.id === id));
  const el = $("#detail");
  el.classList.remove("hidden");
  el.innerHTML = `<div class="tooltip">${entryHead(x)}<div class="tt-sep"></div><div id="evidence"><p class="loading-line"><span class="spinner"></span> Chargement des preuves…</p></div></div>`;
  try {
    const report = await sbl.report(id);
    if (token !== detailToken) return;
    $("#evidence").innerHTML = evidenceHtml(report);
    document.querySelectorAll<HTMLElement>("[data-shot]").forEach(async (b) => {
      try {
        const url = await sbl.screenshot(b.dataset.shot!);
        if (token !== detailToken) return;
        b.querySelector("img")!.src = url;
        b.classList.remove("loading");
      } catch {
        b.classList.replace("loading", "missing");
      }
    });
  } catch (err) {
    if (token !== detailToken) return;
    $("#evidence").innerHTML = `<p class="tt-meta muted">Preuves indisponibles : ${esc(cleanError(err))}</p>`;
  }
}

function cleanError(err: unknown) {
  return String((err as Error)?.message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

// ---------------------------------------------------------------------------
// Démarrage
// ---------------------------------------------------------------------------

sbl.onState((s) => {
  state = s;
  render();
  if (selected && !s.entries.some((e) => e.id === selected)) closeDetail();
});
sbl.onLog((l) => {
  log.push(l);
  if (log.length > 400) log.shift();
  if (view === "log") {
    const el = $("#log");
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    renderLog(atBottom);
  }
});

void (async () => {
  log = await sbl.getLog();
  state = await sbl.getState();
  render();
})();

// Les « il y a … » vieillissent.
setInterval(() => {
  if (!state) return;
  renderStatus();
  renderRows();
}, 30_000);
