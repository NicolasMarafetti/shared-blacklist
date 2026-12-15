/**
 * Shared Blacklist — application compagnon.
 *
 * Double-clic (sans argument) : la première fois, on crée ou rejoint un
 * cercle ; ensuite, l'application surveille le jeu et synchronise la liste.
 */
import { promises as fs } from "node:fs";
import os from "node:os";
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
// Cercle
// ---------------------------------------------------------------------------

function showInvite(code: string, expiresAt: string, maxUses: number) {
  say();
  say(`  Code d'invitation : ${code}`);
  say(`  (valable jusqu'au ${new Date(expiresAt).toLocaleString("fr-FR")}, ${maxUses} personne(s) au plus)`);
  say();
  say("  Envoie ce code à tes amis. Chacun lance l'application et choisit « Rejoindre un cercle ».");
  say();
}

async function createGroup(config: Config, groupName: string, memberName: string) {
  if (config.groupId) fail(`Tu fais déjà partie du cercle « ${config.groupName} ». (sbl quitter-cercle pour en changer)`);
  const api = new Api(config);
  const res = await api.createGroup(groupName, config.token ? undefined : memberName);
  if (res.token) config.token = res.token;
  config.memberName = res.member.displayName;
  config.groupId = res.group.id;
  config.groupName = res.group.name;
  await saveConfig(config);
  say(`Cercle « ${res.group.name} » créé. Tu en es le propriétaire.`);
  showInvite(res.invite.code, res.invite.expiresAt, res.invite.maxUses);
}

async function joinGroup(config: Config, code: string, memberName: string) {
  if (config.groupId) fail(`Tu fais déjà partie du cercle « ${config.groupName} ». (sbl quitter-cercle pour en changer)`);
  const api = new Api(config);
  const res = await api.join(code, config.token ? undefined : memberName);
  if (res.token) config.token = res.token;
  config.memberName = res.member.displayName;
  config.groupId = res.group.id;
  config.groupName = res.group.name;
  await saveConfig(config);
  say(`Bienvenue dans le cercle « ${res.group.name} ».`);
}

function requireGroup(config: Config) {
  if (!config.token || !config.groupId) {
    fail("Tu ne fais encore partie d'aucun cercle. Lance l'application sans rien taper pour en créer ou en rejoindre un.");
  }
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
  requireGroup(config);
  await ensureWow(config);
  say(`Shared Blacklist ${APP_VERSION} — cercle « ${config.groupName} » — ${config.wow}`);
  say("L'application surveille le jeu : laisse cette fenêtre ouverte (tu peux la réduire).");
  say("En jeu, la liste se met à jour à la connexion ou avec /reload.");
  say();
  const PERIOD = 5 * 60 * 1000; // récupère les signalements des amis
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
        logLine("Ton jeton n'est plus valable (changé ou retiré du cercle). Relance l'application pour te reconnecter.");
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
  requireGroup(config);
  const api = new Api(config);
  const res = await api.sync(config.groupId!, []);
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

async function members(config: Config) {
  requireGroup(config);
  const { members } = await new Api(config).members(config.groupId!);
  say(`Cercle « ${config.groupName} » : ${members.length} membre(s)`);
  for (const m of members) {
    const role = m.role === "owner" ? " (propriétaire)" : "";
    say(`  ${m.displayName}${role}${m.me ? " — toi" : ""} — ${m.reports} signalement(s), arrivé le ${new Date(m.joinedAt).toLocaleDateString("fr-FR")}`);
  }
}

async function removeMember(config: Config, name: string) {
  requireGroup(config);
  const api = new Api(config);
  const { members } = await api.members(config.groupId!);
  const target = members.filter((m) => m.displayName.toLowerCase() === name.toLowerCase());
  if (target.length !== 1) fail(target.length ? `Plusieurs membres s'appellent « ${name} ».` : `Aucun membre ne s'appelle « ${name} ».`);
  await api.removeMember(config.groupId!, target[0].id);
  say(`${target[0].displayName} ne fait plus partie du cercle ; ses signalements sont retirés.`);
}

async function leave(config: Config) {
  requireGroup(config);
  const api = new Api(config);
  const me = await api.me();
  await api.removeMember(config.groupId!, me.member.id);
  delete config.groupId;
  delete config.groupName;
  await saveConfig(config);
  say("Tu as quitté le cercle.");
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
      const me = await new Api(config).me();
      say(`Membre : ${me.member.displayName}`);
      for (const g of me.groups) say(`  Cercle « ${g.name} » (${g.members} membre(s))${g.id === config.groupId ? " — actif" : ""}`);
    } catch (err) {
      say(`Jeton : refusé (${(err as Error).message})`);
    }
  } else {
    say("Pas encore de cercle.");
  }
}

// ---------------------------------------------------------------------------
// Première fois (questions)
// ---------------------------------------------------------------------------

type Asker = (q: string) => Promise<string>;

async function setup(config: Config, ask: Asker) {
  say("Bienvenue dans Shared Blacklist !");
  say("Cette application partage ta liste noire WoW Forever avec tes amis.");
  say("Elle lit seulement les données de l'add-on Shared Blacklist et écrit seulement dans son add-on de données.");
  say("Elle ne demande ni ne lit jamais tes identifiants Battle.net.");
  say();
  await ensureWow(config, ask);
  for (;;) {
    say("  1. Rejoindre le cercle d'un ami (avec un code d'invitation)");
    say("  2. Créer un nouveau cercle");
    const choice = (await ask("Ton choix (1 ou 2) : ")).trim();
    try {
      if (choice === "1") {
        const code = await ask("Code d'invitation : ");
        const name = await ask("Ton nom dans le cercle (ex. ton personnage principal) : ");
        await joinGroup(config, code.trim(), name.trim());
        return;
      }
      if (choice === "2") {
        const group = await ask("Nom du cercle (ex. Les copains) : ");
        const name = await ask("Ton nom dans le cercle (ex. ton personnage principal) : ");
        await createGroup(config, group.trim(), name.trim());
        return;
      }
    } catch (err) {
      say(`Ça n'a pas marché : ${(err as Error).message}`);
      say();
    }
  }
}

// ---------------------------------------------------------------------------
// Commandes
// ---------------------------------------------------------------------------

function help() {
  say(`Shared Blacklist ${APP_VERSION} — application compagnon

Sans rien taper : crée ou rejoint un cercle la première fois, puis surveille le jeu.

  sbl creer-cercle "Nom du cercle" "Ton nom"   crée un cercle et donne un code d'invitation
  sbl rejoindre CODE "Ton nom"                 rejoint le cercle d'un ami
  sbl inviter                                  nouveau code d'invitation
  sbl membres                                  membres du cercle
  sbl retirer "Nom"                            retire un membre (propriétaire)
  sbl quitter-cercle                           quitte le cercle
  sbl synchroniser                             une synchronisation, puis s'arrête
  sbl surveiller                               surveille le jeu et synchronise (par défaut)
  sbl voir "Prénom Nom" [--captures]           signalements et preuves d'un joueur
  sbl statut                                   réglages et connexion
  sbl dossier-wow "chemin"                     dossier du jeu (_forever_)
  sbl renommer "Ton nom"                       change ton nom dans le cercle
  sbl nouveau-jeton                            remplace ton jeton personnel`);
}

const ALIASES: Record<string, string> = {
  "create-group": "creer-cercle",
  "créer-cercle": "creer-cercle",
  join: "rejoindre",
  invite: "inviter",
  members: "membres",
  remove: "retirer",
  leave: "quitter-cercle",
  sync: "synchroniser",
  watch: "surveiller",
  show: "voir",
  status: "statut",
  "wow-path": "dossier-wow",
  rename: "renommer",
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
    if (!config.groupId) {
      if (!process.stdin.isTTY) return help();
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      try {
        await setup(config, (q) => rl.question(q));
      } finally {
        rl.close();
      }
      say("C'est prêt. Pense à laisser cette fenêtre ouverte quand tu joues.");
      say();
    }
    return watch(config);
  }

  switch (command) {
    case "aide":
      return help();
    case "creer-cercle":
      if (args.length < 1) fail('Utilisation : sbl creer-cercle "Nom du cercle" "Ton nom"');
      await ensureWow(config).catch(() => undefined);
      return createGroup(config, args[0], args[1] ?? os.userInfo().username);
    case "rejoindre":
      if (args.length < 2 && !config.token) fail('Utilisation : sbl rejoindre CODE "Ton nom"');
      await ensureWow(config).catch(() => undefined);
      return joinGroup(config, args[0], args[1]);
    case "inviter": {
      requireGroup(config);
      const { invite } = await new Api(config).invite(config.groupId!);
      return showInvite(invite.code, invite.expiresAt, invite.maxUses);
    }
    case "membres":
      return members(config);
    case "retirer":
      if (!args[0]) fail('Utilisation : sbl retirer "Nom"');
      return removeMember(config, args[0]);
    case "quitter-cercle":
      return leave(config);
    case "synchroniser":
      requireGroup(config);
      await ensureWow(config);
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
    case "renommer": {
      if (!args[0]) fail('Utilisation : sbl renommer "Ton nom"');
      requireGroup(config);
      const res = await new Api(config).rename(args[0]);
      config.memberName = res.member.displayName;
      await saveConfig(config);
      say(`Tu t'appelles maintenant « ${res.member.displayName} » dans le cercle.`);
      return;
    }
    case "nouveau-jeton": {
      requireGroup(config);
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
