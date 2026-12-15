/** GET /api/v1/me — le membre et ses groupes. PATCH { memberName } — change son nom affiché. */
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { memberGroups, renameMember } from "@/lib/groups";
import { ApiError, handler, json, readJson } from "@/lib/http";
import { memberName, zodMessage } from "@/lib/validation";

export const GET = handler(async (req: Request) => {
  const member = await requireMember(req);
  return json({
    member: { id: member.id, displayName: member.displayName, createdAt: member.createdAt.toISOString() },
    groups: await memberGroups(member.id),
  });
});

export const PATCH = handler(async (req: Request) => {
  const member = await requireMember(req);
  const parsed = z.object({ memberName }).safeParse(await readJson(req));
  if (!parsed.success) throw new ApiError(400, "invalid", zodMessage(parsed.error));
  await renameMember(member.id, parsed.data.memberName);
  return json({ member: { id: member.id, displayName: parsed.data.memberName } });
});
