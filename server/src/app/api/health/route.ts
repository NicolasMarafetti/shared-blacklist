/** GET /api/health — le serveur et la base répondent-ils ? */
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";

export const dynamic = "force-dynamic";

export async function GET() {
  let db = false;
  try {
    await getDb().execute(sql`select 1`);
    db = true;
  } catch {
    db = false;
  }
  return Response.json({ ok: db, api: "v1", db }, { status: db ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
