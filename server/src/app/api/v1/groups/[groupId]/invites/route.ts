/** POST /api/v1/groups/:groupId/invites — nouveau code d'invitation. Corps : { maxUses?, days? } */
import { z } from "zod";
import { requireMember, requireMembership } from "@/lib/auth";
import { createInvite } from "@/lib/groups";
import { ApiError, handler, json, readJson } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { zodMessage } from "@/lib/validation";

const body = z.object({
  maxUses: z.number().int().min(1).max(50).default(10),
  days: z.number().int().min(1).max(30).default(7),
});

export const POST = handler(async (req: Request, ctx: { params: Promise<{ groupId: string }> }) => {
  const { groupId } = await ctx.params;
  const member = await requireMember(req);
  await requireMembership(member.id, groupId);
  await rateLimit(`invite:${member.id}`, 20, 3600);
  const parsed = body.safeParse(await readJson(req));
  if (!parsed.success) throw new ApiError(400, "invalid", zodMessage(parsed.error));
  return json({ invite: await createInvite(groupId, member.id, parsed.data.maxUses, parsed.data.days) }, 201);
});
