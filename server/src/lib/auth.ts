/**
 * Jetons personnels et codes d'invitation.
 *
 * On ne garde que leur empreinte SHA-256 : une fuite de la base ne donne ni
 * les jetons ni les codes.
 */
import { createHash, randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getDb } from "./db/client";
import { members, memberships } from "./db/schema";
import { ApiError } from "./http";

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function newToken(): string {
  return "sbl_" + randomBytes(32).toString("base64url");
}

// Sans 0/O, 1/I/L, U : facile à dicter et à recopier.
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Code d'invitation lisible : XXXX-XXXX-XXXX (environ 59 bits). */
export function newInviteCode(): string {
  const bytes = randomBytes(12);
  let code = "";
  for (let i = 0; i < 12; i++) {
    if (i > 0 && i % 4 === 0) code += "-";
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return code;
}

/** Forme canonique d'un code tapé (minuscules, espaces, sans tirets…). */
export function normalizeInviteCode(code: string): string {
  const clean = code.toUpperCase().replace(/[^0-9A-Z]/g, "");
  return clean.match(/.{1,4}/g)?.join("-") ?? "";
}

export type Member = typeof members.$inferSelect;

/** Membre authentifié par « Authorization: Bearer sbl_… », ou erreur 401. */
export async function requireMember(req: Request): Promise<Member> {
  const member = await optionalMember(req);
  if (!member) throw new ApiError(401, "unauthorized", "Jeton absent ou invalide.");
  return member;
}

export async function optionalMember(req: Request): Promise<Member | null> {
  const header = req.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+(sbl_[A-Za-z0-9_-]{20,})$/);
  if (!match) {
    if (header) throw new ApiError(401, "unauthorized", "Jeton absent ou invalide.");
    return null;
  }
  const db = getDb();
  const [member] = await db.select().from(members).where(eq(members.tokenHash, sha256(match[1])));
  if (!member) throw new ApiError(401, "unauthorized", "Jeton absent ou invalide.");
  const hourAgo = Date.now() - 60 * 60 * 1000;
  if (!member.lastSeenAt || member.lastSeenAt.getTime() < hourAgo) {
    await db.update(members).set({ lastSeenAt: new Date() }).where(eq(members.id, member.id));
  }
  return member;
}

export type Role = "owner" | "moderator" | "member";

/** Rôle du membre dans le groupe, ou erreur 404 s'il n'en fait pas partie. */
export async function requireMembership(memberId: string, groupId: string): Promise<Role> {
  if (!isUuid(groupId)) throw new ApiError(404, "not_found", "Groupe introuvable.");
  const db = getDb();
  const [row] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.groupId, groupId), eq(memberships.memberId, memberId)));
  if (!row) throw new ApiError(404, "not_found", "Groupe introuvable.");
  return row.role;
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
