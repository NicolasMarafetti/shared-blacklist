/** POST /api/v1/me/token — remplace le jeton (l'ancien ne marche plus). */
import { requireMember } from "@/lib/auth";
import { rotateToken } from "@/lib/community";
import { handler, json } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";

export const POST = handler(async (req: Request) => {
  const member = await requireMember(req);
  await rateLimit(`token:${member.id}`, 10, 3600);
  return json({ token: await rotateToken(member.id) });
});
