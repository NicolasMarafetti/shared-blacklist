/**
 * Validation de ce qu'envoient l'application compagnon et l'add-on.
 * Seules des données de jeu passent ; le texte libre (note) est court et
 * nettoyé.
 */
import { z } from "zod";

export const RULESETS = ["NORMAL", "PVP", "RP", "RPPVP", "HARDCORE"] as const;
export const CATEGORIES = ["NINJA", "TOXIC", "SCAM", "ABANDON", "OTHER"] as const;
export const DETECTION_RULES = ["CLOTH_NOT_CLASS", "LEATHER_NOT_CLASS", "NEED_TRADE_GOODS"] as const;
export const CHOICES = ["NEED", "GREED", "TRANSMOG", "PASS", "WAITING", "HIDDEN"] as const;
export const NOTE_MAX = 120;

/** Texte affichable en jeu : sans codes couleur (|), retours à la ligne ni contrôles. */
export function cleanText(value: string, max: number): string {
  const text = value
    .replace(/\|/g, "/")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return Array.from(text).slice(0, max).join("");
}

const shortText = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform((s) => cleanText(s, max));

/** Un mot de nom de personnage : lettres seulement (accents compris). */
const nameWord = z
  .string()
  .min(1)
  .max(24)
  .regex(/^\p{L}+$/u, "lettres seulement");

const unixSeconds = z.number().int().min(1_500_000_000).max(4_000_000_000);
const className = z
  .string()
  .regex(/^[A-Z]{2,16}$/)
  .optional();

export const playerSchema = z.object({
  name: nameWord,
  surname: nameWord.nullish(),
  ruleset: z.enum(RULESETS),
  region: z
    .string()
    .regex(/^[A-Za-z]{2,8}$/)
    .transform((s) => s.toUpperCase())
    .nullish(),
  faction: z.enum(["Alliance", "Horde"]).nullish(),
  class: className.nullish(),
  level: z.number().int().min(1).max(100).nullish(),
  guild: shortText(48).nullish(),
});

const rollSchema = z.object({
  name: nameWord,
  surname: nameWord.nullish(),
  class: className.nullish(),
  choice: z.enum(CHOICES),
  roll: z.number().int().min(0).max(1000).nullish(),
  winner: z.boolean().nullish(),
});

export const rollLogEvidence = z.object({
  kind: z.literal("roll_log"),
  instance: shortText(64).nullish(),
  boss: shortText(64).nullish(),
  at: unixSeconds,
  itemID: z.number().int().min(1).max(10_000_000).nullish(),
  itemName: shortText(80).nullish(),
  player: shortText(64),
  class: className.nullish(),
  choice: z.enum(CHOICES),
  roll: z.number().int().min(0).max(1000).nullish(),
  detected: z.enum(DETECTION_RULES).nullish(),
  rolls: z.array(rollSchema).max(40).default([]),
});

export const screenshotEvidence = z.object({
  kind: z.literal("screenshot"),
  at: unixSeconds,
});

export const evidenceSchema = z.discriminatedUnion("kind", [rollLogEvidence, screenshotEvidence]);
export type Evidence = z.infer<typeof evidenceSchema>;

const ref = z.string().min(3).max(160);
const evidenceList = z.array(evidenceSchema).max(20).nullish();

export const addOp = z.object({
  op: z.literal("add"),
  ref,
  seq: z.number().int().optional(),
  at: unixSeconds.optional(),
  author: shortText(64).nullish(),
  player: playerSchema,
  category: z.enum(CATEGORIES),
  note: shortText(NOTE_MAX).nullish(),
  evidence: evidenceList,
});

export const editOp = z.object({
  op: z.literal("edit"),
  ref,
  seq: z.number().int().optional(),
  at: unixSeconds.optional(),
  author: shortText(64).nullish(),
  id: z.uuid(),
  category: z.enum(CATEGORIES),
  note: shortText(NOTE_MAX).nullish(),
  evidence: evidenceList,
  /** Captures déjà partagées que l'auteur retire (heure de la capture). */
  removeScreenshots: z.array(unixSeconds).max(50).nullish(),
});

export const removeOp = z.object({
  op: z.literal("remove"),
  ref,
  seq: z.number().int().optional(),
  at: unixSeconds.optional(),
  author: shortText(64).nullish(),
  id: z.uuid(),
});

export const opSchema = z.discriminatedUnion("op", [addOp, editOp, removeOp]);
export type Op = z.infer<typeof opSchema>;

export const syncBody = z.object({
  groupId: z.uuid(),
  ops: z.array(z.unknown()).max(500).default([]),
  client: z
    .object({ app: z.string().max(40).optional(), addon: z.string().max(40).optional() })
    .optional(),
});

/** Nom affiché d'un membre (choisi à l'inscription, ex. son personnage principal). */
export const memberName = z
  .string()
  .max(200)
  .transform((s) => cleanText(s, 40))
  .refine((s) => s.length >= 2, "2 caractères au moins");

export const groupName = z
  .string()
  .max(200)
  .transform((s) => cleanText(s, 40))
  .refine((s) => s.length >= 2, "2 caractères au moins");

export function evidenceKey(e: Evidence): string {
  if (e.kind === "screenshot") return `screenshot:nil:${e.at}:nil`;
  return `roll_log:${e.itemID ?? "nil"}:${e.at}:${e.player}`;
}

/** Clé d'un joueur : "prénom nom@RÈGLES@RÉGION" en minuscules (sauf règles et région). */
export function playerKey(p: { name: string; surname?: string | null; ruleset: string; region?: string | null }): string {
  return `${p.name.toLowerCase()} ${(p.surname ?? "").toLowerCase()}@${p.ruleset}@${p.region ?? "XX"}`;
}

/** Format zod → message court. */
export function zodMessage(err: z.ZodError): string {
  const issue = err.issues[0];
  return issue ? `${issue.path.join(".") || "corps"} : ${issue.message}` : "invalide";
}
