// /SharedBlacklist.zip : l'add-on prêt à décompresser dans Interface\AddOns, toujours à la
// dernière version de la branche main du dépôt GitHub (mis en cache une heure par Vercel).
import { ADDON_ARCHIVE_URL, repackAddon } from "@/lib/addon-package";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const res = await fetch(ADDON_ARCHIVE_URL, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`GitHub : HTTP ${res.status}`);
    const pkg = repackAddon(new Uint8Array(await res.arrayBuffer()));
    return new Response(Buffer.from(pkg.zip), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="SharedBlacklist-${pkg.version}.zip"`,
        "Cache-Control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
        "X-Addon-Version": pkg.version,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    console.error("[addon zip]", err);
    return new Response("L'add-on est momentanément indisponible, réessaie dans quelques minutes.", {
      status: 502,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
}
