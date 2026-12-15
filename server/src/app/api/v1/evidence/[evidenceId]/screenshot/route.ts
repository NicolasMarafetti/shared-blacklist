/**
 * PUT /api/v1/evidence/:evidenceId/screenshot — envoie l'image (JPEG ou PNG,
 * 4 Mo au plus) d'une capture annoncée par l'add-on. Corps : l'image brute.
 * GET — télécharge l'image (membres du cercle).
 */
import { isUuid, requireMember } from "@/lib/auth";
import { ApiError, handler, json } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { downloadScreenshot, SCREENSHOT_MAX_BYTES, uploadScreenshot } from "@/lib/reports";

type Ctx = { params: Promise<{ evidenceId: string }> };

async function evidenceId(ctx: Ctx): Promise<string> {
  const { evidenceId } = await ctx.params;
  if (!isUuid(evidenceId)) throw new ApiError(404, "not_found", "Capture introuvable.");
  return evidenceId;
}

export const PUT = handler(async (req: Request, ctx: Ctx) => {
  const id = await evidenceId(ctx);
  const member = await requireMember(req);
  await rateLimit(`upload:${member.id}`, 60, 3600);
  if (Number(req.headers.get("content-length") ?? 0) > SCREENSHOT_MAX_BYTES) {
    throw new ApiError(413, "too_large", "Image trop grosse (4 Mo au plus).");
  }
  const bytes = new Uint8Array(await req.arrayBuffer());
  return json(await uploadScreenshot(id, member.id, bytes));
});

export const GET = handler(async (req: Request, ctx: Ctx) => {
  const id = await evidenceId(ctx);
  const member = await requireMember(req);
  const shot = await downloadScreenshot(id, member.id);
  return new Response(new Uint8Array(shot.data), {
    headers: {
      "Content-Type": shot.mime,
      "Content-Length": String(shot.size),
      "Cache-Control": "private, max-age=86400",
      "Content-Disposition": `inline; filename="capture-${id}.${shot.mime === "image/png" ? "png" : "jpg"}"`,
    },
  });
});
