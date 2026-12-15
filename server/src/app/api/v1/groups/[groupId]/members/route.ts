/** GET /api/v1/groups/:groupId/members — les membres du cercle. */
import { requireMember, requireMembership } from "@/lib/auth";
import { groupMembers } from "@/lib/groups";
import { handler, json } from "@/lib/http";

export const GET = handler(async (req: Request, ctx: { params: Promise<{ groupId: string }> }) => {
  const { groupId } = await ctx.params;
  const member = await requireMember(req);
  await requireMembership(member.id, groupId);
  const list = await groupMembers(groupId);
  return json({
    members: list.map((m) => ({
      id: m.id,
      displayName: m.displayName,
      role: m.role,
      joinedAt: m.joinedAt.toISOString(),
      lastSeenAt: m.lastSeenAt?.toISOString() ?? null,
      reports: m.reports,
      me: m.id === member.id,
    })),
  });
});
