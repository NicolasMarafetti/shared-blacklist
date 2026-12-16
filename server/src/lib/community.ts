/**
 * La liste commune : tous les joueurs qui ont l'application partagent une
 * seule liste. Plus de cercle ni de code d'invitation.
 *
 * Contrôle minimal contre les faux signalements : un joueur n'apparaît chez
 * les autres que s'il est signalé par MIN_REPORTERS personnes différentes, ou
 * si un signalement est « Détecté par l'add-on » (jets du butin joints). Son
 * auteur voit toujours son propre signalement.
 */
import { and, eq } from "drizzle-orm";
import { newToken, sha256, type Member } from "./auth";
import { getDb } from "./db/client";
import { groups, members, memberships } from "./db/schema";

export const MIN_REPORTERS = Math.max(1, Number(process.env.SBL_MIN_REPORTERS) || 2);

/** Signalements nouveaux qu'un membre peut faire par jour. */
export const DAILY_REPORTS = 30;

let cachedId: string | null = null;

/** Identifiant de la liste commune (créée la première fois). */
export async function communityId(): Promise<string> {
  if (cachedId) return cachedId;
  const db = getDb();
  await db.insert(groups).values({ name: "Liste commune", kind: "public" }).onConflictDoNothing();
  const [group] = await db.select({ id: groups.id }).from(groups).where(eq(groups.kind, "public"));
  cachedId = group.id;
  return cachedId;
}

/** Pour les tests : une nouvelle base n'a pas la même liste. */
export function resetCommunityCache() {
  cachedId = null;
}

/** Le membre fait partie de la liste commune (ajouté s'il n'y était pas). */
export async function joinCommunity(member: Member): Promise<string> {
  const id = await communityId();
  await getDb().insert(memberships).values({ groupId: id, memberId: member.id, role: "member" }).onConflictDoNothing();
  return id;
}

/** Inscription anonyme : un membre, son jeton (montré une seule fois). */
export async function register(displayName: string): Promise<{ member: Member; token: string }> {
  const token = newToken();
  const [member] = await getDb()
    .insert(members)
    .values({ displayName, tokenHash: sha256(token), lastSeenAt: new Date() })
    .returning();
  await joinCommunity(member);
  return { member, token };
}

export async function isCommunityMember(memberId: string): Promise<boolean> {
  const id = await communityId();
  const [row] = await getDb()
    .select({ id: memberships.memberId })
    .from(memberships)
    .where(and(eq(memberships.groupId, id), eq(memberships.memberId, memberId)));
  return Boolean(row);
}

/** Nouveau jeton (l'ancien ne marche plus). */
export async function rotateToken(memberId: string): Promise<string> {
  const token = newToken();
  await getDb().update(members).set({ tokenHash: sha256(token) }).where(eq(members.id, memberId));
  return token;
}
