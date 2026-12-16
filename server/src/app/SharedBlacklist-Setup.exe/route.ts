// /SharedBlacklist-Setup.exe : renvoie le navigateur vers l'installeur de la dernière release.
// Le téléchargement démarre directement, sans page GitHub.
import { INSTALLER_URL } from "@/lib/desktop-release";

export const dynamic = "force-static";

export function GET() {
  return new Response(null, {
    status: 302,
    headers: { Location: INSTALLER_URL, "Cache-Control": "public, max-age=300" },
  });
}
