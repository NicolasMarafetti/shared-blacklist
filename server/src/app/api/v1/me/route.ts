/** GET /api/v1/me — le membre (vérifie le jeton). */
import { requireMember } from "@/lib/auth";
import { handler, json } from "@/lib/http";

export const GET = handler(async (req: Request) => {
  const member = await requireMember(req);
  return json({ member: { id: member.id, createdAt: member.createdAt.toISOString() } });
});
