/**
 * Synchronisation : applique la file d'envoi de l'add-on (ajouts,
 * modifications, retraits), puis renvoie la liste complète du groupe pour
 * Data.lua.
 *
 * Chaque opération porte une référence unique (ref) : la renvoyer deux fois
 * (coupure réseau, Data.lua pas encore réécrit) ne l'applique qu'une fois.
 */
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Member } from "./auth";
import { DAILY_REPORTS, MIN_REPORTERS } from "./community";
import { getDb } from "./db/client";
import { ApiError } from "./http";
import { rateLimit } from "./rate-limit";
import { evidence, members, players, reports, screenshots } from "./db/schema";
import {
  evidenceKey,
  opSchema,
  playerKey,
  zodMessage,
  type Evidence,
  type Op,
} from "./validation";

type AddOp = Extract<Op, { op: "add" }>;
type EditOp = Extract<Op, { op: "edit" }>;
type RemoveOp = Extract<Op, { op: "remove" }>;

export interface SyncResult {
  acked: Record<string, string>;
  rejected: Record<string, string>;
  entries: Entry[];
  uploads: { evidenceId: string; reportId: string; takenAt: number }[];
  syncedAt: number;
}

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
  /** Nombre de joueurs différents qui ont signalé ce joueur. */
  reporters: number;
  /** Heures des captures partagées, pour les entrées de ce membre (pour pouvoir les retirer). */
  shots?: number[];
  mine: boolean;
}

const seconds = (d: Date) => Math.floor(d.getTime() / 1000);

class Rejected extends Error {}

async function upsertPlayer(p: AddOp["player"]): Promise<string> {
  const db = getDb();
  const key = playerKey(p);
  const details = {
    faction: p.faction ?? undefined,
    class: p.class ?? undefined,
    level: p.level ?? undefined,
    guild: p.guild ?? undefined,
  };
  const [row] = await db
    .insert(players)
    .values({
      key,
      name: p.name,
      surname: p.surname ?? null,
      ruleset: p.ruleset,
      region: p.region ?? "XX",
      ...details,
    })
    .onConflictDoUpdate({
      target: players.key,
      // Les détails connus remplacent les anciens ; un champ absent ne les efface pas.
      set: {
        faction: sql`coalesce(excluded.faction, ${players.faction})`,
        class: sql`coalesce(excluded.class, ${players.class})`,
        level: sql`coalesce(excluded.level, ${players.level})`,
        guild: sql`coalesce(excluded.guild, ${players.guild})`,
        updatedAt: new Date(),
      },
    })
    .returning({ id: players.id });
  return row.id;
}

async function addEvidence(reportId: string, list: Evidence[] | null | undefined): Promise<boolean> {
  if (!list || list.length === 0) return false;
  const db = getDb();
  let detected = false;
  for (const e of list) {
    if (e.kind === "roll_log" && e.detected) detected = true;
    await db
      .insert(evidence)
      .values({
        reportId,
        kind: e.kind,
        clientKey: evidenceKey(e),
        payload: e,
        detected: e.kind === "roll_log" ? (e.detected ?? null) : null,
        takenAt: e.kind === "screenshot" ? e.at : null,
      })
      .onConflictDoNothing();
  }
  return detected;
}

async function applyAdd(op: AddOp, member: Member, groupId: string): Promise<string> {
  const db = getDb();
  const [done] = await db
    .select({ id: reports.id })
    .from(reports)
    .where(and(eq(reports.authorId, member.id), eq(reports.clientRef, op.ref)));
  if (done) return done.id;

  // Contre le spam : un nombre limité de nouveaux signalements par jour
  // (au-delà, l'opération reste dans la file et repart plus tard).
  await rateLimit(`reports:${member.id}`, DAILY_REPORTS, 24 * 3600);
  const playerId = await upsertPlayer(op.player);
  const [existing] = await db
    .select({ id: reports.id })
    .from(reports)
    .where(
      and(
        eq(reports.groupId, groupId),
        eq(reports.playerId, playerId),
        eq(reports.authorId, member.id),
        sql`${reports.status} <> 'removed'`,
      ),
    );
  if (existing) {
    // Déjà signalé par ce membre (depuis un autre personnage) : on met à jour.
    await applyEdit({ ...op, op: "edit", id: existing.id }, member, groupId);
    return existing.id;
  }

  const [report] = await db
    .insert(reports)
    .values({
      groupId,
      playerId,
      authorId: member.id,
      authorCharacter: op.author ?? null,
      clientRef: op.ref,
      category: op.category,
      note: op.note ?? "",
    })
    .returning({ id: reports.id });
  if (await addEvidence(report.id, op.evidence)) {
    await db.update(reports).set({ source: "addon_detected" }).where(eq(reports.id, report.id));
  }
  return report.id;
}

async function applyEdit(op: EditOp, member: Member, groupId: string): Promise<string> {
  const db = getDb();
  const [report] = await db
    .select()
    .from(reports)
    .where(and(eq(reports.id, op.id), eq(reports.groupId, groupId)));
  if (!report || report.status === "removed") throw new Rejected("not_found");
  if (report.authorId !== member.id) throw new Rejected("not_author");
  if (op.removeScreenshots && op.removeScreenshots.length > 0) {
    // L'image part avec la preuve (suppression en cascade).
    const keys = op.removeScreenshots.map((at) => evidenceKey({ kind: "screenshot", at }));
    await db
      .delete(evidence)
      .where(and(eq(evidence.reportId, report.id), eq(evidence.kind, "screenshot"), inArray(evidence.clientKey, keys)));
  }
  const detected = await addEvidence(report.id, op.evidence);
  await db
    .update(reports)
    .set({
      category: op.category,
      note: op.note ?? "",
      updatedAt: new Date(),
      ...(detected ? { source: "addon_detected" as const } : {}),
    })
    .where(eq(reports.id, report.id));
  return report.id;
}

async function applyRemove(op: RemoveOp, member: Member, groupId: string): Promise<string> {
  const db = getDb();
  const [report] = await db
    .select()
    .from(reports)
    .where(and(eq(reports.id, op.id), eq(reports.groupId, groupId)));
  if (!report) throw new Rejected("not_found");
  if (report.authorId !== member.id) throw new Rejected("not_author");
  if (report.status !== "removed") {
    await db
      .update(reports)
      .set({ status: "removed", removedAt: new Date(), updatedAt: new Date() })
      .where(eq(reports.id, report.id));
  }
  return report.id;
}

function refOf(raw: unknown): string | null {
  if (raw && typeof raw === "object" && "ref" in raw) {
    const ref = (raw as { ref: unknown }).ref;
    if (typeof ref === "string" && ref.length > 0 && ref.length <= 160) return ref;
  }
  return null;
}

export async function applyOps(rawOps: unknown[], member: Member, groupId: string) {
  const acked: Record<string, string> = {};
  const rejected: Record<string, string> = {};
  const parsed: Op[] = [];
  for (const raw of rawOps) {
    const result = opSchema.safeParse(raw);
    if (result.success) {
      parsed.push(result.data);
    } else {
      const ref = refOf(raw);
      if (ref) rejected[ref] = "invalid: " + zodMessage(result.error);
    }
  }
  parsed.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  for (const op of parsed) {
    try {
      if (op.op === "add") acked[op.ref] = await applyAdd(op, member, groupId);
      else if (op.op === "edit") acked[op.ref] = await applyEdit(op, member, groupId);
      else acked[op.ref] = await applyRemove(op, member, groupId);
    } catch (err) {
      if (err instanceof Rejected) rejected[op.ref] = err.message;
      else if (err instanceof ApiError && err.status === 429) continue;
      else throw err;
    }
  }
  return { acked, rejected };
}

/** Liste du groupe telle que l'add-on l'affiche. */
export async function groupEntries(groupId: string, memberId: string): Promise<Entry[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: reports.id,
      playerId: reports.playerId,
      name: players.name,
      surname: players.surname,
      ruleset: players.ruleset,
      region: players.region,
      faction: players.faction,
      class: players.class,
      level: players.level,
      guild: players.guild,
      category: reports.category,
      note: reports.note,
      authorCharacter: reports.authorCharacter,
      authorName: members.displayName,
      authorId: reports.authorId,
      createdAt: reports.createdAt,
      updatedAt: reports.updatedAt,
      status: reports.status,
      source: reports.source,
    })
    .from(reports)
    .innerJoin(players, eq(players.id, reports.playerId))
    .innerJoin(members, eq(members.id, reports.authorId))
    .where(and(eq(reports.groupId, groupId), sql`${reports.status} <> 'removed'`))
    .orderBy(reports.createdAt)
    .limit(5000);
  if (rows.length === 0) return [];

  // Liste commune : un joueur n'apparaît chez les autres que s'il est signalé
  // par MIN_REPORTERS personnes, ou si l'add-on a détecté un jet anormal.
  const reportersOf = new Map<string, Set<string>>();
  const detectedPlayers = new Set<string>();
  for (const r of rows) {
    if (!reportersOf.has(r.playerId)) reportersOf.set(r.playerId, new Set());
    reportersOf.get(r.playerId)!.add(r.authorId);
    if (r.source === "addon_detected") detectedPlayers.add(r.playerId);
  }
  const visible = rows.filter(
    (r) =>
      r.authorId === memberId ||
      detectedPlayers.has(r.playerId) ||
      (reportersOf.get(r.playerId)?.size ?? 0) >= MIN_REPORTERS,
  );
  if (visible.length === 0) return [];

  const ids = visible.map((r) => r.id);
  const counts = await db
    .select({
      reportId: evidence.reportId,
      total: sql<number>`count(*)::int`,
      shots: sql<number>`count(*) filter (where ${evidence.kind} = 'screenshot')::int`,
      shotTimes: sql<number[] | null>`array_agg(${evidence.takenAt} order by ${evidence.takenAt}) filter (where ${evidence.kind} = 'screenshot')`,
    })
    .from(evidence)
    .where(inArray(evidence.reportId, ids))
    .groupBy(evidence.reportId);
  const byReport = new Map(counts.map((c) => [c.reportId, c]));

  return visible.map((r) => {
    const c = byReport.get(r.id);
    return {
      id: r.id,
      name: r.name,
      surname: r.surname,
      ruleset: r.ruleset,
      region: r.region,
      faction: r.faction,
      class: r.class,
      level: r.level,
      guild: r.guild,
      category: r.category,
      note: r.note,
      author: r.authorCharacter ?? r.authorName,
      createdAt: seconds(r.createdAt),
      updatedAt: seconds(r.updatedAt),
      disputed: r.status === "disputed",
      hasEvidence: (c?.total ?? 0) > 0,
      detected: r.source === "addon_detected",
      screenshots: c?.shots ?? 0,
      reporters: reportersOf.get(r.playerId)?.size ?? 1,
      ...(r.authorId === memberId && c?.shotTimes?.length ? { shots: c.shotTimes.map(Number) } : {}),
      mine: r.authorId === memberId,
    };
  });
}

/** Captures annoncées par ce membre et pas encore envoyées. */
export async function pendingUploads(groupId: string, memberId: string) {
  const rows = await getDb()
    .select({ evidenceId: evidence.id, reportId: evidence.reportId, takenAt: evidence.takenAt })
    .from(evidence)
    .innerJoin(reports, eq(reports.id, evidence.reportId))
    .leftJoin(screenshots, eq(screenshots.evidenceId, evidence.id))
    .where(
      and(
        eq(reports.groupId, groupId),
        eq(reports.authorId, memberId),
        eq(evidence.kind, "screenshot"),
        sql`${reports.status} <> 'removed'`,
        isNull(screenshots.evidenceId),
      ),
    );
  return rows.map((r) => ({ evidenceId: r.evidenceId, reportId: r.reportId, takenAt: r.takenAt ?? 0 }));
}

export async function sync(member: Member, groupId: string, ops: unknown[]): Promise<SyncResult> {
  const { acked, rejected } = await applyOps(ops, member, groupId);
  const entries = await groupEntries(groupId, member.id);
  const uploads = await pendingUploads(groupId, member.id);
  return { acked, rejected, entries, uploads, syncedAt: Math.floor(Date.now() / 1000) };
}
