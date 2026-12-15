/**
 * Crée ou met à jour les tables. Lancé à chaque déploiement Vercel (npm run
 * build) et à la main avec `npm run db:migrate`.
 */
import { config } from "dotenv";
config({ path: [".env.local", ".env"], quiet: true });

import { migrate } from "drizzle-orm/postgres-js/migrator";
import { closeDb, getDb } from "../src/lib/db/client";

// Les migrations passent par la connexion directe de Neon quand elle existe.
if (process.env.DATABASE_URL_UNPOOLED) process.env.DATABASE_URL = process.env.DATABASE_URL_UNPOOLED;

async function main() {
  if (!process.env.DATABASE_URL) {
    console.log("DATABASE_URL absent : migration sautée.");
    return;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  console.log("Base de données à jour.");
  await closeDb();
}

main().catch(async (err) => {
  console.error(err);
  await closeDb();
  process.exit(1);
});
