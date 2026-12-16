/** Textes affichés (français, comme le site et l'application en ligne de commande). */

export const CATEGORY: Record<string, string> = {
  NINJA: "Ninja loot",
  TOXIC: "Toxique",
  SCAM: "Arnaque",
  ABANDON: "Abandon",
  OTHER: "Autre",
};

export const RULESET: Record<string, string> = {
  NORMAL: "Normal",
  PVP: "JcJ",
  RP: "Jeu de rôle",
  RPPVP: "JdR JcJ",
  HARDCORE: "Hardcore",
};

export const CLASS: Record<string, string> = {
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

export const CHOICE: Record<string, string> = {
  NEED: "Besoin",
  GREED: "Cupidité",
  TRANSMOG: "Transmo",
  PASS: "Passer",
  WAITING: "Pas choisi",
  HIDDEN: "Caché",
};

export const RULE: Record<string, string> = {
  CLOTH_NOT_CLASS: "Besoin sur du tissu par une classe qui n'en porte pas",
  LEATHER_NOT_CLASS: "Besoin sur du cuir par un guerrier ou un paladin",
  NEED_TRADE_GOODS: "Besoin sur un composant d'artisanat",
};

export const FACTION: Record<string, string> = {
  Alliance: "Alliance",
  Horde: "Horde",
};
