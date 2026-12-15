/** GET /api/v1/reports/:reportId — le signalement et ses preuves. */
import { isUuid, requireMember } from "@/lib/auth";
import { ApiError, handler, json } from "@/lib/http";
import { reportDetails } from "@/lib/reports";

export const GET = handler(async (req: Request, ctx: { params: Promise<{ reportId: string }> }) => {
  const { reportId } = await ctx.params;
  const member = await requireMember(req);
  if (!isUuid(reportId)) throw new ApiError(404, "not_found", "Signalement introuvable.");
  return json({ report: await reportDetails(reportId, member.id) });
});
