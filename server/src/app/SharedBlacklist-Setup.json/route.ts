// /SharedBlacklist-Setup.json : version de l'application Windows publiée. L'application s'en
// sert pour proposer une mise à jour ; la page d'accueil pour afficher version et taille.
import { installerInfo } from "@/lib/desktop-release";

export const revalidate = 600;

export async function GET() {
  const info = await installerInfo();
  if (!info) {
    return Response.json({ error: "not_released" }, { status: 404, headers: { "Cache-Control": "public, max-age=60" } });
  }
  return Response.json(info, { headers: { "Cache-Control": "public, max-age=0, s-maxage=600" } });
}
