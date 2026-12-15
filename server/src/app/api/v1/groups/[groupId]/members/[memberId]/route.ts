/**
 * DELETE /api/v1/groups/:groupId/members/:memberId — retire un membre
 * (propriétaire), ou quitte le cercle (soi-même). Ses signalements du cercle
 * sont retirés.
 */
import { isUuid, requireMember, requireMembership } from "@/lib/auth";
import { removeMember } from "@/lib/groups";
import { ApiError, handler, json } from "@/lib/http";

export const DELETE = handler(
  async (req: Request, ctx: { params: Promise<{ groupId: string; memberId: string }> }) => {
    const { groupId, memberId } = await ctx.params;
    const member = await requireMember(req);
    const role = await requireMembership(member.id, groupId);
    if (!isUuid(memberId)) throw new ApiError(404, "not_found", "Membre introuvable.");
    if (memberId !== member.id && role !== "owner") {
      throw new ApiError(403, "forbidden", "Seul le propriétaire du cercle peut retirer un membre.");
    }
    await removeMember(groupId, memberId);
    return json({ ok: true });
  },
);
