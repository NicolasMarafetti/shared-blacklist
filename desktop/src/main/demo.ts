/** Données fictives pour regarder l'interface en développement (SBL_DEMO=1). Jamais dans l'application livrée. */
import type { Entry, ReportDetails } from "../shared/types";

const now = Math.floor(Date.now() / 1000);
let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

function entry(p: Partial<Entry> & Pick<Entry, "name" | "category">): Entry {
  return {
    id: id(),
    surname: null,
    ruleset: "PVP",
    region: "EU",
    faction: "Alliance",
    class: null,
    level: null,
    guild: null,
    note: "",
    author: "Quelqu'un",
    createdAt: now - 3600,
    updatedAt: now - 3600,
    disputed: false,
    hasEvidence: false,
    detected: false,
    screenshots: 0,
    reporters: 2,
    mine: false,
    ...p,
  };
}

export const demoEntries: Entry[] = [
  entry({ name: "Harald", surname: "Köttgrotta", class: "PALADIN", level: 22, guild: "Les Lames d'Azur", category: "NINJA", note: "Besoin sur du tissu", detected: true, hasEvidence: true, reporters: 3, updatedAt: now - 600 }),
  entry({ name: "Morgrim", surname: "Brisefer", class: "WARRIOR", level: 34, category: "NINJA", note: "Besoin sur le cuir du boss", detected: true, hasEvidence: true, screenshots: 2, reporters: 2, faction: "Horde", updatedAt: now - 5400 }),
  entry({ name: "Sylvanor", surname: "Feuillelune", class: "DRUID", level: 41, guild: "Cercle d'Émeraude", category: "TOXIC", note: "Insultes en groupe", screenshots: 1, hasEvidence: true, reporters: 4, ruleset: "RP", updatedAt: now - 86400 }),
  entry({ name: "Zalix", surname: "Pièced'or", class: "ROGUE", level: 18, category: "SCAM", note: "Échange truqué à Hurlevent", reporters: 2, mine: true, updatedAt: now - 2 * 86400 }),
  entry({ name: "Ombrelune", class: "WARLOCK", level: 27, category: "ABANDON", note: "Parti au dernier boss", reporters: 2, ruleset: "NORMAL", faction: "Horde", updatedAt: now - 3 * 86400 }),
  entry({ name: "Thalia", surname: "Brisevent", class: "MAGE", level: 52, guild: "Arcanes Interdites", category: "TOXIC", reporters: 2, disputed: true, ruleset: "HARDCORE", updatedAt: now - 6 * 86400 }),
  entry({ name: "Grokk", surname: "Mâchefer", class: "SHAMAN", level: 30, category: "OTHER", note: "Vole les nœuds de minerai", reporters: 2, faction: "Horde", ruleset: "RPPVP", updatedAt: now - 9 * 86400 }),
  entry({ name: "Aelys", surname: "Chantelame", class: "HUNTER", level: 25, category: "NINJA", note: "Besoin sur tout", reporters: 5, detected: true, hasEvidence: true, updatedAt: now - 14 * 86400 }),
  entry({ name: "Brann", surname: "Pied-de-Pierre", class: "PRIEST", level: 15, category: "ABANDON", reporters: 2, updatedAt: now - 40 * 86400 }),
];

export function demoReport(entryId: string): ReportDetails {
  const e = demoEntries.find((x) => x.id === entryId) ?? demoEntries[0];
  const player = { name: e.name, surname: e.surname, ruleset: e.ruleset, region: e.region, faction: e.faction, class: e.class, level: e.level, guild: e.guild };
  const evidence: ReportDetails["evidence"] = [];
  if (e.detected) {
    evidence.push({
      id: id(),
      kind: "roll_log",
      detected: e.class === "WARRIOR" ? "LEATHER_NOT_CLASS" : "CLOTH_NOT_CLASS",
      takenAt: null,
      payload: {
        instance: "Les Mortemines",
        boss: "Edwin VanCleef",
        at: e.updatedAt,
        itemName: e.class === "WARRIOR" ? "Gilet de cuir de Smite" : "Robe de l'invocateur",
        player: `${e.name} ${e.surname ?? ""}`.trim(),
        choice: "NEED",
        rolls: [
          { name: e.name, surname: e.surname, class: e.class, choice: "NEED", roll: 87, winner: true },
          { name: "Agouha", surname: "Delaluna", class: "MAGE", choice: "NEED", roll: 42 },
          { name: "Lyra", surname: "Aubeclaire", class: "PRIEST", choice: "GREED", roll: 64 },
          { name: "Durn", surname: "Forgeroc", class: "HUNTER", choice: "PASS" },
        ],
      },
    });
  }
  for (let i = 0; i < e.screenshots; i++) {
    evidence.push({ id: id(), kind: "screenshot", detected: null, takenAt: e.updatedAt - i * 60, uploaded: i === 0, payload: {} });
  }
  return {
    id: e.id,
    player,
    category: e.category,
    note: e.note,
    source: e.detected ? "addon_detected" : "manual",
    status: e.disputed ? "disputed" : "active",
    author: e.mine ? "Agouha Delaluna" : "Lyra Aubeclaire",
    mine: e.mine,
    createdAt: new Date(e.createdAt * 1000).toISOString(),
    updatedAt: new Date(e.updatedAt * 1000).toISOString(),
    evidence,
  };
}
