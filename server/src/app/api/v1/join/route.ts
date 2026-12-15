/**
 * POST /api/v1/join — rejoint un cercle avec un code d'invitation.
 * Sans jeton : crée le membre et renvoie son jeton (une seule fois).
 * Corps : { code, memberName }
 */
import { z } from "zod";
import { optionalMember } from "@/lib/auth";
import { createMember, inviteIsValid, redeemInvite } from "@/lib/groups";
import { ApiError, clientIp, handler, json, readJson } from "@/lib/http";
import { ipKey, rateLimit } from "@/lib/rate-limit";
import { memberName, zodMessage } from "@/lib/validation";

const body = z.object({ code: z.string().min(4).max(40), memberName: memberName.optional() });

export const POST = handler(async (req: Request) => {
  await rateLimit(ipKey("join", clientIp(req)), 20, 3600);
  const parsed = body.safeParse(await readJson(req));
  if (!parsed.success) throw new ApiError(400, "invalid", zodMessage(parsed.error));
  let member = await optionalMember(req);
  let token: string | undefined;
  if (!member) {
    if (!parsed.data.memberName) throw new ApiError(400, "invalid", "memberName : obligatoire");
    if (!(await inviteIsValid(parsed.data.code))) {
      throw new ApiError(404, "bad_invite", "Code d'invitation inconnu, expiré ou déjà utilisé.");
    }
    ({ member, token } = await createMember(parsed.data.memberName));
  }
  const group = await redeemInvite(parsed.data.code, member);
  return json({ token, member: { id: member.id, displayName: member.displayName }, group }, token ? 201 : 200);
});
