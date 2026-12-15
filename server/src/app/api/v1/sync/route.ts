/**
 * POST /api/v1/sync — envoie la file d'envoi de l'add-on et reçoit la liste
 * du cercle. Corps : { groupId, ops: [...], client?: { app, addon } }
 */
import { requireMember, requireMembership } from "@/lib/auth";
import { ApiError, handler, json, readJson } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { sync } from "@/lib/sync";
import { syncBody, zodMessage } from "@/lib/validation";

export const POST = handler(async (req: Request) => {
  const member = await requireMember(req);
  await rateLimit(`sync:${member.id}`, 240, 3600);
  const parsed = syncBody.safeParse(await readJson(req, 1024 * 1024));
  if (!parsed.success) throw new ApiError(400, "invalid", zodMessage(parsed.error));
  await requireMembership(member.id, parsed.data.groupId);
  return json(await sync(member, parsed.data.groupId, parsed.data.ops));
});
