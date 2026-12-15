/**
 * Limitation de débit en base (les fonctions Vercel n'ont pas de mémoire
 * partagée). Fenêtres fixes ; les vieilles lignes sont effacées au passage.
 */
import { lt, sql } from "drizzle-orm";
import { sha256 } from "./auth";
import { getDb } from "./db/client";
import { rateLimits } from "./db/schema";
import { ApiError } from "./http";

export async function rateLimit(key: string, limit: number, windowSeconds: number): Promise<void> {
  const db = getDb();
  const now = Math.floor(Date.now() / 1000);
  const windowStart = now - (now % windowSeconds);
  const [row] = await db
    .insert(rateLimits)
    .values({ key, windowStart, count: 1 })
    .onConflictDoUpdate({
      target: [rateLimits.key, rateLimits.windowStart],
      set: { count: sql`${rateLimits.count} + 1` },
    })
    .returning({ count: rateLimits.count });
  if (Math.random() < 0.02) {
    await db.delete(rateLimits).where(lt(rateLimits.windowStart, now - 2 * 24 * 3600));
  }
  if (row.count > limit) {
    throw new ApiError(429, "rate_limited", "Trop de requêtes, réessaie plus tard.");
  }
}

/** Clé pour une adresse IP, sans stocker l'adresse elle-même. */
export function ipKey(scope: string, ip: string): string {
  return `${scope}:ip:${sha256("sbl-ip:" + ip).slice(0, 24)}`;
}
