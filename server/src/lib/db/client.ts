import { drizzle } from "drizzle-orm/postgres-js";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import postgres from "postgres";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const globalForDb = globalThis as unknown as { __db?: Db; __sql?: postgres.Sql };

/** Connexion unique, réutilisée entre les requêtes d'une même instance. */
export function getDb(): Db {
  if (globalForDb.__db) return globalForDb.__db;
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL manquant : copie .env.example en .env.local et renseigne l'URL de ta base.");
  }
  // prepare:false : compatible avec l'URL « pooled » de Neon (PgBouncer).
  const sql = postgres(url, { prepare: false, max: 3, onnotice: () => {} });
  globalForDb.__sql = sql;
  globalForDb.__db = drizzle(sql, { schema }) as unknown as Db;
  return globalForDb.__db;
}

/** Pour les tests : utiliser une autre base (PGlite en mémoire). */
export function setDb(db: Db | undefined): void {
  globalForDb.__db = db;
}

export async function closeDb(): Promise<void> {
  await globalForDb.__sql?.end({ timeout: 5 });
  globalForDb.__sql = undefined;
  globalForDb.__db = undefined;
}
