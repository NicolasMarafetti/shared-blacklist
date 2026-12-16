/**
 * Shared Blacklist — application compagnon.
 *
 * Double-clic (sans argument) : l'application s'inscrit toute seule la
 * première fois (aucune question), puis surveille le jeu et synchronise la
 * liste commune à tous les joueurs.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { Api, APP_VERSION, ServerError, type ReportDetails } from "./api.js";
import { configDir, configFile, loadConfig, saveConfig, type Config } from "./config.js";
import { syncOnce } from "./engine.js";
import { addonInstalled, findWowFolder, normalizeWowFolder, savedVariablesStamp } from "./wow.js";

const CATEGORY: Record<string, string> = {
  NINJA: "Ninja loot",
  TOXIC: "Toxique",
  SCAM: "Arnaque",
  ABANDON: "Abandon",
  OTHER: "Autre",
};
const RULESET: Record<string, string> = {
  NORMAL: "Normal (JcE)",
  PVP: "JcJ",
  RP: "Jeu de rôle",
  RPPVP: "Jeu de rôle JcJ",
  HARDCORE: "Hardcore",
};
const RULE: Record<string, string> = {
  CLOTH_NOT_CLASS: "Besoin sur du tissu par une classe qui n'en porte pas",
  LEATHER_NOT_CLASS: "Besoin sur du cuir par un guerrier ou un paladin",
  NEED_TRADE_GOODS: "Besoin sur un composant d'artisanat",
};
const CLASS: Record<string, string> = {
  WARRIOR: "Guerrier",
  PALADIN: "Paladin",
  HUNTER: "Chasseur",
  ROGUE: "Voleur",
  PRIEST: "Prêtre",
  SHAMAN: "Chaman",
  MAGE: "Mage",
  WARLOCK: "Démoniste",
  DRUID: "Druide",
  DEATHKNIGHT: "Chevalier de la mort",
  MONK: "Moine",
  DEMONHUNTER: "Chasseur de démons",
  EVOKER: "Évocateur",
};
const className = (c: unknown) => (typeof c === "string" ? (CLASS[c] ?? c) : "?");
const CHOICE: Record<string, string> = {
  NEED: "Besoin",
  GREED: "Cupidité",
  TRANSMOG: "Transmo",
  PASS: "Passer",
  WAITING: "pas choisi",
  HIDDEN: "caché",
};

const time = () => new Date().toLocaleTimeString("fr-FR");
const say = (msg = "") => console.log(msg);
const logLine = (msg: string) => console.log(`[${time()}] ${msg}`);

function fail(msg: string): never {
  throw new UserError(msg);
}
class UserError extends Error {}

// ---------------------------------------------------------------------------
// Dossier du jeu
// ---------------------------------------------------------------------------

async function ensureWow(config: Config, ask?: Asker): Promise<string> {
  if (config.wow && normalizeWowFolder(config.wow)) return config.wow;
  let wow = findWowFolder();
  while (!wow) {
    if (!ask) fail('Dossier de WoW Forever introuvable. Indique-le avec : sbl dossier-wow "C:\\...\\World of Warcraft\\_forever_"');
    const input = await ask('Dossier de WoW Forever introuvable. Colle le chemin du dossier « _forever_ » : ');
    wow = normalizeWowFolder(input.trim());
    if (!wow) say("Ce dossier ne contient pas WoW Forever (pas de Interface\\AddOns ni de WTF).");
  }
  config.wow = wow;
  await saveConfig(config);
  if (!addonInstalled(wow)) {
    say(`Attention : l'add-on Shared Blacklist n'est pas installé dans ${path.join(wow, "Interface", "AddOns")}.`);
  }
  return wow;
}

// ---------------------------------------------------------------------------
// Inscription (automatique, sans compte ni question)
// ---------------------------------------------------------------------------

async function ensureRegistered(config: Config) {
  // Réglages d'une ancienne version (cercles) : plus utilisés. Le jeton reste valable.
  const old = config as Config & Record<string, unknown>;
  const stale = ["groupId", "groupName", "memberName"].filter((k) => k in old);
  for (const k of stale) delete old[k];
  if (config.token) {
    if (stale.length) await saveConfig(config);
    return;
  }
  const res = await new Api(config).register();
  config.token = res.token;
  await saveConfig(config);
  say("Application inscrite : tu partages maintenant la liste commune.");
}

// ---------------------------------------------------------------------------
// Synchronisation
// ---------------------------------------------------------------------------

async function runSync(config: Config, quietIfNothing = false) {
  const s = await syncOnce(config, logLine);
  const rejected = Object.entries(s.rejected);
  if (quietIfNothing && s.sent === 0 && !s.written && s.uploaded === 0 && rejected.length === 0) return s;
  const parts = [`${s.entries} joueur(s) dans la liste`];
  if (s.sent > 0) parts.push(`${s.acked} modification(s) envoyée(s)`);
  if (s.uploaded > 0) parts.push(`${s.uploaded} capture(s) envoyée(s)`);
  logLine(`Synchronisé : ${parts.join(", ")}.${s.written ? " Liste mise à jour : tape /reload en jeu pour la voir." : ""}`);
  for (const [ref, reason] of rejected) logLine(`Refusé par le serveur (${reason}) : ${ref}`);
  if (s.missingScreenshots > 0) {
    logLine(`${s.missingScreenshots} capture(s) introuvable(s) dans le dossier Screenshots pour l'instant.`);
  }
  return s;
}

async function watch(config: Config) {
  await ensureWow(config);
  await ensureRegistered(config);
  say(`Shared Blacklist ${APP_VERSION} — liste commune — ${config.wow}`);
  say("L'application surveille le jeu : laisse cette fenêtre ouverte (tu peux la réduire).");
  say("En jeu, la liste se met à jour à la connexion ou avec /reload.");
  say();
  const PERIOD = 5 * 60 * 1000; // récupère les signalements des autres joueurs
  let stamp = savedVariablesStamp(config.wow!);
  let lastSync = 0;
  let busy = false;
  let failures = 0;
  const tick = async (force: boolean) => {
    if (busy) return;
    const now = savedVariablesStamp(config.wow!);
    const changed = now !== stamp;
    if (!force && !changed && Date.now() - lastSync < PERIOD) return;
    busy = true;
    try {
      if (changed) {
        // Le jeu écrit le fichier en plusieurs fois : on attend qu'il ait fini.
        await new Promise((r) => setTimeout(r, 1500));
        stamp = savedVariablesStamp(config.wow!);
      }
      await runSync(config, !force && !changed);
      failures = 0;
    } catch (err) {
      failures++;
      if (err instanceof ServerError && err.status === 401) {
        logLine("Ton jeton n'est plus valable (il a été remplacé). Relance l'application.");
        process.exit(1);
      }
      if (failures <= 3 || failures % 12 === 0) logLine(`Échec de la synchronisation : ${(err as Error).message}`);
    } finally {
      lastSync = Date.now();
      busy = false;
    }
  };
  await tick(true);
  setInterval(() => void tick(false), 3000);
  await new Promise(() => {});
}

// ---------------------------------------------------------------------------
// Consultation
// ---------------------------------------------------------------------------

function playerName(p: { name: string; surname: string | null }) {
  return p.surname ? `${p.name} ${p.surname}` : p.name;
}

async function show(config: Config, query: string, download: boolean) {
  await ensureRegistered(config);
  const api = new Api(config);
  const res = await api.sync([]);
  const q = query.toLowerCase().trim();
  const matches = res.entries.filter((e) => {
    const full = `${e.name} ${e.surname ?? ""}`.toLowerCase().trim();
    return full === q || String(e.name).toLowerCase() === q || full.includes(q);
  });
  if (matches.length === 0) {
    say(`Personne ne correspond à « ${query} » dans la liste.`);
    return;
  }
  for (const entry of matches) {
    const { report } = await api.report(entry.id as string);
    printReport(report);
    if (download) await downloadShots(api, report);
  }
}

function printReport(r: ReportDetails) {
  const p = r.player;
  const details = [
    p.faction,
    RULESET[p.ruleset] ?? p.ruleset,
    p.level ? `niveau ${p.level}` : null,
    p.class ? className(p.class) : null,
    p.guild ? `<${p.guild}>` : null,
  ].filter(Boolean);
  say();
  say(`${playerName(p)} — ${details.join(" · ")}`);
  say(`  ${CATEGORY[r.category] ?? r.category}${r.note ? ` : « ${r.note} »` : ""}`);
  say(`  par ${r.author}, le ${new Date(r.createdAt).toLocaleString("fr-FR")}${r.source === "addon_detected" ? "  [Détecté par l'add-on]" : ""}`);
  for (const e of r.evidence) {
    if (e.kind === "screenshot") {
      say(`  - Capture d'écran du ${new Date((e.takenAt ?? 0) * 1000).toLocaleString("fr-FR")}${e.uploaded ? "" : " (pas encore envoyée)"}`);
    } else {
      const d = e.payload as Record<string, unknown>;
      say(
        `  - ${CHOICE[d.choice as string] ?? d.choice} sur ${d.itemName ?? "?"} (${d.instance ?? "?"}${d.boss ? `, ${d.boss}` : ""}, ${new Date(
          (d.at as number) * 1000,
        ).toLocaleString("fr-FR")})${e.detected ? ` — ${RULE[e.detected] ?? e.detected}` : ""}`,
      );
      const rolls = (d.rolls as Record<string, unknown>[]) ?? [];
      for (const roll of rolls) {
        say(
          `      ${playerName(roll as { name: string; surname: string | null })} (${className(roll.class)}) : ${CHOICE[roll.choice as string] ?? roll.choice}${
            roll.roll != null ? ` ${roll.roll}` : ""
          }${roll.winner ? " — gagné" : ""}`,
        );
      }
    }
  }
}

async function downloadShots(api: Api, r: ReportDetails) {
  const dir = path.join(configDir(), "Captures");
  await fs.mkdir(dir, { recursive: true });
  for (const e of r.evidence) {
    if (e.kind !== "screenshot" || !e.uploaded) continue;
    const bytes = await api.downloadScreenshot(e.id);
    const ext = bytes[0] === 0x89 ? "png" : "jpg";
    const file = path.join(dir, `${playerName(r.player)} ${e.takenAt}.${ext}`.replace(/[<>:"/\\|?*]/g, "_"));
    await fs.writeFile(file, bytes);
    say(`  Capture enregistrée : ${file}`);
  }
}

async function status(config: Config) {
  say(`Shared Blacklist ${APP_VERSION}`);
  say(`Réglages : ${configFile()}`);
  say(`Serveur : ${config.server}`);
  say(`Dossier du jeu : ${config.wow ?? findWowFolder() ?? "introuvable"}`);
  if (config.wow) say(`Add-on installé : ${addonInstalled(config.wow) ? "oui" : "NON"}`);
  try {
    const h = await new Api(config).health();
    say(`Serveur joignable : ${h.ok ? "oui" : "oui, mais sa base ne répond pas"}`);
  } catch (err) {
    say(`Serveur joignable : non (${(err as Error).message})`);
  }
  if (config.token) {
    try {
      await new Api(config).me();
      say("Inscrite : oui (liste commune)");
    } catch (err) {
      say(`Jeton : refusé (${(err as Error).message})`);
    }
  } else {
    say("Pas encore inscrite : lance l'application sans rien taper.");
  }
}

// ---------------------------------------------------------------------------
// Première fois (questions)
// ---------------------------------------------------------------------------

type Asker = (q: string) => Promise<string>;

async function setup(config: Config, ask?: Asker) {
  say("Bienvenue dans Shared Blacklist !");
  say("Cette application partage ta liste noire WoW Forever avec tous les joueurs qui l'utilisent.");
  say("Un joueur n'apparaît chez les autres que s'il est signalé par 2 personnes différentes, ou si");
  say("l'add-on a détecté un jet anormal. Tes propres signalements, tu les vois toujours.");
  say("Elle lit seulement les données de l'add-on Shared Blacklist et écrit seulement dans son add-on de données.");
  say("Elle ne demande ni ne lit jamais tes identifiants Battle.net.");
  say();
  await ensureWow(config, ask);
  await ensureRegistered(config);
}

// ---------------------------------------------------------------------------
// Commandes
// ---------------------------------------------------------------------------

function help() {
  say(`Shared Blacklist ${APP_VERSION} — application compagnon

Sans rien taper : surveille le jeu et synchronise la liste commune (inscription
automatique la première fois, sans question).

  sbl synchroniser                             une synchronisation, puis s'arrête
  sbl surveiller                               surveille le jeu et synchronise (par défaut)
  sbl voir "Prénom Nom" [--captures]           signalements et preuves d'un joueur
  sbl statut                                   réglages et connexion
  sbl dossier-wow "chemin"                     dossier du jeu (_forever_)
  sbl nouveau-jeton                            remplace ton jeton personnel`);
}

const ALIASES: Record<string, string> = {
  sync: "synchroniser",
  watch: "surveiller",
  show: "voir",
  status: "statut",
  "wow-path": "dossier-wow",
  "rotate-token": "nouveau-jeton",
  help: "aide",
  "--help": "aide",
  "-h": "aide",
};

async function main(argv: string[]) {
  const config = await loadConfig();
  const [rawCommand, ...args] = argv;
  const command = rawCommand ? (ALIASES[rawCommand] ?? rawCommand) : "";

  if (command === "") {
    if (!config.token) {
      const rl = process.stdin.isTTY ? createInterface({ input: process.stdin, output: process.stdout }) : null;
      try {
        await setup(config, rl ? (q) => rl.question(q) : undefined);
      } finally {
        rl?.close();
      }
      say("C'est prêt. Pense à laisser cette fenêtre ouverte quand tu joues.");
      say();
    }
    return watch(config);
  }

  switch (command) {
    case "aide":
      return help();
    case "synchroniser":
      await ensureWow(config);
      await ensureRegistered(config);
      await runSync(config);
      return;
    case "surveiller":
      return watch(config);
    case "voir":
      if (!args[0]) fail('Utilisation : sbl voir "Prénom Nom"');
      return show(config, args.filter((a) => !a.startsWith("--")).join(" "), args.includes("--captures"));
    case "statut":
      return status(config);
    case "dossier-wow": {
      const wow = args[0] ? normalizeWowFolder(args[0]) : null;
      if (!wow) fail("Ce dossier ne contient pas WoW Forever (il faut le dossier « _forever_ »).");
      config.wow = wow;
      await saveConfig(config);
      say(`Dossier du jeu : ${wow}`);
      return;
    }
    case "nouveau-jeton": {
      await ensureRegistered(config);
      const res = await new Api(config).rotateToken();
      config.token = res.token;
      await saveConfig(config);
      say("Nouveau jeton enregistré. L'ancien ne marche plus.");
      return;
    }
    case "serveur":
      // Pour les tests : changer de serveur.
      if (!args[0]) fail("Utilisation : sbl serveur https://...");
      config.server = args[0];
      await saveConfig(config);
      say(`Serveur : ${config.server}`);
      return;
    default:
      say(`Commande inconnue : ${rawCommand}`);
      help();
  }
}

main(process.argv.slice(2)).catch(async (err) => {
  if (err instanceof UserError || err instanceof ServerError) console.error(err.message);
  else console.error(err);
  // Fenêtre ouverte par double-clic : laisser le temps de lire.
  if (process.stdin.isTTY && process.argv.length <= 2) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    await rl.question("Appuie sur Entrée pour fermer.");
    rl.close();
  }
  process.exit(1);
});
