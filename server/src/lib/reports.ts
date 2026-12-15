/** Détail d'un signalement et captures d'écran. */
import { and, eq } from "drizzle-orm";
import { requireMembership } from "./auth";
import { getDb } from "./db/client";
import { evidence, members, players, reports, screenshots } from "./db/schema";
import { ApiError } from "./http";

export const SCREENSHOT_MAX_BYTES = 4 * 1024 * 1024;
const MIME_BY_MAGIC: [number[], string][] = [
  [[0xff, 0xd8, 0xff], "image/jpeg"],
  [[0x89, 0x50, 0x4e, 0x47], "image/png"],
];

export function sniffImage(bytes: Uint8Array): string | null {
  for (const [magic, mime] of MIME_BY_MAGIC) {
    if (magic.every((b, i) => bytes[i] === b)) return mime;
  }
  return null;
}

/** Le signalement, si le membre fait partie de son groupe. */
async function reportForMember(reportId: string, memberId: string) {
  const [report] = await getDb().select().from(reports).where(eq(reports.id, reportId));
  if (!report || report.status === "removed") throw new ApiError(404, "not_found", "Signalement introuvable.");
  await requireMembership(memberId, report.groupId);
  return report;
}

export async function reportDetails(reportId: string, memberId: string) {
  const report = await reportForMember(reportId, memberId);
  const db = getDb();
  const [player] = await db.select().from(players).where(eq(players.id, report.playerId));
  const [author] = await db
    .select({ displayName: members.displayName })
    .from(members)
    .where(eq(members.id, report.authorId));
  const items = await db
    .select({
      id: evidence.id,
      kind: evidence.kind,
      payload: evidence.payload,
      detected: evidence.detected,
      takenAt: evidence.takenAt,
      uploaded: screenshots.evidenceId,
      size: screenshots.size,
    })
    .from(evidence)
    .leftJoin(screenshots, eq(screenshots.evidenceId, evidence.id))
    .where(eq(evidence.reportId, report.id))
    .orderBy(evidence.createdAt);
  return {
    id: report.id,
    groupId: report.groupId,
    player: {
      name: player.name,
      surname: player.surname,
      ruleset: player.ruleset,
      region: player.region,
      faction: player.faction,
      class: player.class,
      level: player.level,
      guild: player.guild,
    },
    category: report.category,
    note: report.note,
    source: report.source,
    status: report.status,
    author: report.authorCharacter ?? author?.displayName ?? "?",
    mine: report.authorId === memberId,
    createdAt: report.createdAt.toISOString(),
    updatedAt: report.updatedAt.toISOString(),
    evidence: items.map((e) => ({
      id: e.id,
      kind: e.kind,
      detected: e.detected,
      takenAt: e.takenAt,
      uploaded: e.kind === "screenshot" ? Boolean(e.uploaded) : undefined,
      size: e.size ?? undefined,
      payload: e.payload,
    })),
  };
}

async function screenshotEvidence(evidenceId: string, memberId: string) {
  const [row] = await getDb()
    .select({ id: evidence.id, kind: evidence.kind, reportId: evidence.reportId })
    .from(evidence)
    .where(eq(evidence.id, evidenceId));
  if (!row || row.kind !== "screenshot") throw new ApiError(404, "not_found", "Capture introuvable.");
  const report = await reportForMember(row.reportId, memberId);
  return { row, report };
}

export async function uploadScreenshot(evidenceId: string, memberId: string, bytes: Uint8Array) {
  const { report } = await screenshotEvidence(evidenceId, memberId);
  if (report.authorId !== memberId) {
    throw new ApiError(403, "not_author", "Seul l'auteur du signalement peut envoyer cette capture.");
  }
  if (bytes.length === 0) throw new ApiError(400, "empty", "Image vide.");
  if (bytes.length > SCREENSHOT_MAX_BYTES) throw new ApiError(413, "too_large", "Image trop grosse (4 Mo au plus).");
  const mime = sniffImage(bytes);
  if (!mime) throw new ApiError(415, "bad_image", "Seules les images JPEG et PNG sont acceptées.");
  const data = Buffer.from(bytes);
  await getDb()
    .insert(screenshots)
    .values({ evidenceId, mime, size: data.length, data })
    .onConflictDoUpdate({ target: screenshots.evidenceId, set: { mime, size: data.length, data, uploadedAt: new Date() } });
  return { evidenceId, size: data.length, mime };
}

export async function downloadScreenshot(evidenceId: string, memberId: string) {
  await screenshotEvidence(evidenceId, memberId);
  const [shot] = await getDb()
    .select()
    .from(screenshots)
    .where(and(eq(screenshots.evidenceId, evidenceId)));
  if (!shot) throw new ApiError(404, "not_uploaded", "Cette capture n'a pas encore été envoyée.");
  return shot;
}
