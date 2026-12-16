/**
 * POST /api/v1/register — inscription de l'application, sans compte ni
 * question : renvoie un jeton personnel (une seule fois). Corps facultatif :
 * { name } (nom du personnage, seulement pour s'y retrouver).
 */
import { z } from "zod";
import { register } from "@/lib/community";
import { ApiError, clientIp, handler, json, readJson } from "@/lib/http";
import { ipKey, rateLimit } from "@/lib/rate-limit";
import { memberName, zodMessage } from "@/lib/validation";

const body = z.object({ name: memberName.optional() });

export const POST = handler(async (req: Request) => {
  await rateLimit(ipKey("register", clientIp(req)), 10, 3600);
  const parsed = body.safeParse(await readJson(req));
  if (!parsed.success) throw new ApiError(400, "invalid", zodMessage(parsed.error));
  const { member, token } = await register(parsed.data.name ?? "Joueur");
  return json({ token, member: { id: member.id } }, 201);
});
