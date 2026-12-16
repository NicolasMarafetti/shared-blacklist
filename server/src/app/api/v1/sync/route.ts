/**
 * POST /api/v1/sync — envoie la file d'envoi de l'add-on et reçoit la liste
 * commune. Corps : { ops: [...], client?: { app, addon } }
 * (un ancien champ groupId est accepté et ignoré).
 */
import { requireMember } from "@/lib/auth";
import { joinCommunity } from "@/lib/community";
import { ApiError, handler, json, readJson } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { sync } from "@/lib/sync";
import { syncBody, zodMessage } from "@/lib/validation";

export const POST = handler(async (req: Request) => {
  const member = await requireMember(req);
  await rateLimit(`sync:${member.id}`, 240, 3600);
  const parsed = syncBody.safeParse(await readJson(req, 1024 * 1024));
  if (!parsed.success) throw new ApiError(400, "invalid", zodMessage(parsed.error));
  const listId = await joinCommunity(member);
  return json(await sync(member, listId, parsed.data.ops));
});
