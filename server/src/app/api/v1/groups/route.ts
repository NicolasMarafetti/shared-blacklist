/**
 * POST /api/v1/groups — crée un cercle privé.
 * Sans jeton : crée aussi le membre et renvoie son jeton (une seule fois).
 * Corps : { groupName, memberName }
 */
import { z } from "zod";
import { optionalMember } from "@/lib/auth";
import { createGroup, createMember } from "@/lib/groups";
import { ApiError, clientIp, handler, json, readJson } from "@/lib/http";
import { ipKey, rateLimit } from "@/lib/rate-limit";
import { groupName, memberName, zodMessage } from "@/lib/validation";

const body = z.object({ groupName, memberName: memberName.optional() });

export const POST = handler(async (req: Request) => {
  await rateLimit(ipKey("create-group", clientIp(req)), 5, 3600);
  const parsed = body.safeParse(await readJson(req));
  if (!parsed.success) throw new ApiError(400, "invalid", zodMessage(parsed.error));
  let member = await optionalMember(req);
  let token: string | undefined;
  if (!member) {
    if (!parsed.data.memberName) throw new ApiError(400, "invalid", "memberName : obligatoire");
    ({ member, token } = await createMember(parsed.data.memberName));
  }
  const { group, invite } = await createGroup(member, parsed.data.groupName);
  return json({ token, member: { id: member.id, displayName: member.displayName }, group, invite }, 201);
});
