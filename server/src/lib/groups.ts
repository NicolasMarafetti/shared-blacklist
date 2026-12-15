/** Groupes, membres et invitations. */
import { and, count, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { newInviteCode, newToken, normalizeInviteCode, sha256, type Member } from "./auth";
import { getDb } from "./db/client";
import { groups, invites, members, memberships, reports } from "./db/schema";
import { ApiError } from "./http";

export const INVITE_DAYS = 7;
export const INVITE_MAX_USES = 10;

export async function createMember(displayName: string): Promise<{ member: Member; token: string }> {
  const token = newToken();
  const [member] = await getDb()
    .insert(members)
    .values({ displayName, tokenHash: sha256(token), lastSeenAt: new Date() })
    .returning();
  return { member, token };
}

export async function createInvite(groupId: string, createdBy: string, maxUses = INVITE_MAX_USES, days = INVITE_DAYS) {
  const code = newInviteCode();
  const expiresAt = new Date(Date.now() + days * 24 * 3600 * 1000);
  await getDb().insert(invites).values({ groupId, codeHash: sha256(code), createdBy, expiresAt, maxUses });
  return { code, expiresAt: expiresAt.toISOString(), maxUses };
}

export async function createGroup(member: Member, name: string) {
  const db = getDb();
  const [group] = await db.insert(groups).values({ name, createdBy: member.id }).returning();
  await db.insert(memberships).values({ groupId: group.id, memberId: member.id, role: "owner" });
  const invite = await createInvite(group.id, member.id);
  return { group: { id: group.id, name: group.name, role: "owner" as const }, invite };
}

/** Utilise un code d'invitation : le membre rejoint le groupe. */
export async function redeemInvite(rawCode: string, member: Member) {
  const db = getDb();
  const code = normalizeInviteCode(rawCode);
  const now = new Date();
  // Incrément atomique : le code ne sert pas plus de max_uses fois.
  const [invite] = await db
    .update(invites)
    .set({ uses: sql`${invites.uses} + 1` })
    .where(
      and(
        eq(invites.codeHash, sha256(code)),
        isNull(invites.revokedAt),
        gt(invites.expiresAt, now),
        lt(invites.uses, invites.maxUses),
      ),
    )
    .returning();
  if (!invite) throw new ApiError(404, "bad_invite", "Code d'invitation inconnu, expiré ou déjà utilisé.");
  await db
    .insert(memberships)
    .values({ groupId: invite.groupId, memberId: member.id, role: "member" })
    .onConflictDoNothing();
  const [group] = await db.select().from(groups).where(eq(groups.id, invite.groupId));
  const [row] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.groupId, group.id), eq(memberships.memberId, member.id)));
  return { id: group.id, name: group.name, role: row.role };
}

/** Le code existe-t-il encore (avant de créer un membre pour rien) ? */
export async function inviteIsValid(rawCode: string): Promise<boolean> {
  const [invite] = await getDb()
    .select({ id: invites.id })
    .from(invites)
    .where(
      and(
        eq(invites.codeHash, sha256(normalizeInviteCode(rawCode))),
        isNull(invites.revokedAt),
        gt(invites.expiresAt, new Date()),
        lt(invites.uses, invites.maxUses),
      ),
    );
  return Boolean(invite);
}

export async function memberGroups(memberId: string) {
  const db = getDb();
  const rows = await db
    .select({ id: groups.id, name: groups.name, kind: groups.kind, role: memberships.role })
    .from(memberships)
    .innerJoin(groups, eq(groups.id, memberships.groupId))
    .where(eq(memberships.memberId, memberId))
    .orderBy(memberships.joinedAt);
  const result = [];
  for (const g of rows) {
    const [{ n }] = await db.select({ n: count() }).from(memberships).where(eq(memberships.groupId, g.id));
    result.push({ ...g, members: Number(n) });
  }
  return result;
}

export async function groupMembers(groupId: string) {
  const db = getDb();
  const rows = await db
    .select({
      id: members.id,
      displayName: members.displayName,
      role: memberships.role,
      joinedAt: memberships.joinedAt,
      lastSeenAt: members.lastSeenAt,
    })
    .from(memberships)
    .innerJoin(members, eq(members.id, memberships.memberId))
    .where(eq(memberships.groupId, groupId))
    .orderBy(memberships.joinedAt);
  const counts = await db
    .select({ authorId: reports.authorId, n: count() })
    .from(reports)
    .where(and(eq(reports.groupId, groupId), sql`${reports.status} <> 'removed'`))
    .groupBy(reports.authorId);
  const byAuthor = new Map(counts.map((c) => [c.authorId, Number(c.n)]));
  return rows.map((r) => ({ ...r, reports: byAuthor.get(r.id) ?? 0 }));
}

/**
 * Retire un membre d'un groupe (par le propriétaire, ou soi-même). Ses
 * signalements dans ce groupe sont retirés avec lui.
 */
export async function removeMember(groupId: string, memberId: string) {
  const db = getDb();
  const [row] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.groupId, groupId), eq(memberships.memberId, memberId)));
  if (!row) throw new ApiError(404, "not_found", "Ce membre ne fait pas partie du groupe.");
  if (row.role === "owner") {
    throw new ApiError(400, "owner", "Le propriétaire ne peut pas quitter son groupe.");
  }
  await db.delete(memberships).where(and(eq(memberships.groupId, groupId), eq(memberships.memberId, memberId)));
  await db
    .update(reports)
    .set({ status: "removed", removedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(reports.groupId, groupId), eq(reports.authorId, memberId), sql`${reports.status} <> 'removed'`));
}

export async function rotateToken(memberId: string): Promise<string> {
  const token = newToken();
  await getDb().update(members).set({ tokenHash: sha256(token) }).where(eq(members.id, memberId));
  return token;
}

export async function renameMember(memberId: string, displayName: string) {
  await getDb().update(members).set({ displayName }).where(eq(members.id, memberId));
}
