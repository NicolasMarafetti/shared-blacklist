/**
 * Tables de Shared Blacklist.
 *
 * Phase 1 : cercles privés d'amis (groups.kind = "private"). Les colonnes
 * prévues pour la phase 2 (liste publique modérée) sont déjà là : kind
 * "public", rôles moderator, statut "disputed".
 *
 * On ne stocke que des données de jeu : nom de personnage, nom de famille,
 * règles du serveur, région, faction, classe, niveau, guilde, catégorie,
 * note, date. Jamais d'information réelle sur une personne, jamais
 * d'identifiants Battle.net.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

export const groupKind = pgEnum("group_kind", ["private", "public"]);
export const memberRole = pgEnum("member_role", ["owner", "moderator", "member"]);
export const category = pgEnum("report_category", ["NINJA", "TOXIC", "SCAM", "ABANDON", "OTHER"]);
export const reportSource = pgEnum("report_source", ["manual", "addon_detected"]);
export const reportStatus = pgEnum("report_status", ["active", "disputed", "removed"]);
export const evidenceKind = pgEnum("evidence_kind", ["roll_log", "screenshot"]);

/** Une personne (un jeton). Ses personnages partagent le même jeton. */
export const members = pgTable("members", {
  id: uuid("id").primaryKey().defaultRandom(),
  displayName: text("display_name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
});

export const groups = pgTable(
  "groups",
  {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  kind: groupKind("kind").notNull().default("private"),
  createdBy: uuid("created_by").references(() => members.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // Une seule liste commune.
  (t) => [uniqueIndex("groups_one_public").on(t.kind).where(sql`${t.kind} = 'public'`)],
);

export const memberships = pgTable(
  "memberships",
  {
    groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
    memberId: uuid("member_id").notNull().references(() => members.id, { onDelete: "cascade" }),
    role: memberRole("role").notNull().default("member"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.memberId] }), index("memberships_member").on(t.memberId)],
);

export const invites = pgTable("invites", {
  id: uuid("id").primaryKey().defaultRandom(),
  groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
  codeHash: text("code_hash").notNull().unique(),
  createdBy: uuid("created_by").references(() => members.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  maxUses: integer("max_uses").notNull(),
  uses: integer("uses").notNull().default(0),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

/** Un personnage signalé. key = "prénom nom@RÈGLES@RÉGION" en minuscules. */
export const players = pgTable(
  "players",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: text("key").notNull(),
    name: text("name").notNull(),
    surname: text("surname"),
    ruleset: text("ruleset").notNull(),
    region: text("region").notNull(),
    faction: text("faction"),
    class: text("class"),
    level: integer("level"),
    guild: text("guild"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("players_key").on(t.key)],
);

export const reports = pgTable(
  "reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
    playerId: uuid("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").notNull().references(() => members.id, { onDelete: "cascade" }),
    /** Personnage de l'auteur au moment du signalement (« Agouha Naincroyable »). */
    authorCharacter: text("author_character"),
    /** Référence de l'add-on (file d'envoi), pour ne jamais appliquer deux fois. */
    clientRef: text("client_ref").notNull(),
    category: category("category").notNull(),
    note: text("note").notNull().default(""),
    source: reportSource("source").notNull().default("manual"),
    status: reportStatus("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("reports_author_ref").on(t.authorId, t.clientRef),
    // Un seul signalement actif par auteur, joueur et groupe.
    uniqueIndex("reports_one_active")
      .on(t.groupId, t.playerId, t.authorId)
      .where(sql`${t.status} <> 'removed'`),
    index("reports_group").on(t.groupId),
  ],
);

export const evidence = pgTable(
  "evidence",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reportId: uuid("report_id").notNull().references(() => reports.id, { onDelete: "cascade" }),
    kind: evidenceKind("kind").notNull(),
    /** Identifiant de la preuve côté add-on (kind:itemID:at:player), contre les doublons. */
    clientKey: text("client_key").notNull(),
    payload: jsonb("payload").notNull(),
    /** Règle repérée par l'add-on (ex. CLOTH_NOT_CLASS), ou null. */
    detected: text("detected"),
    /** Heure de la capture d'écran (secondes depuis 1970), pour la retrouver sur le disque. */
    takenAt: bigint("taken_at", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("evidence_report_key").on(t.reportId, t.clientKey)],
);

/** Image d'une preuve « screenshot », envoyée à part par l'application. */
export const screenshots = pgTable("screenshots", {
  evidenceId: uuid("evidence_id")
    .primaryKey()
    .references(() => evidence.id, { onDelete: "cascade" }),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Compteurs de limitation de débit (fenêtres fixes). */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: bigint("window_start", { mode: "number" }).notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] })],
);
