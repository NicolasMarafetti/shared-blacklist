// L'application Windows (Electron) est fabriquée sous Windows par GitHub Actions
// (.github/workflows/desktop.yml) et publiée dans les releases du dépôt. Le site ne fait que
// renvoyer vers la dernière version : le joueur clique et le téléchargement démarre.
export const RELEASES = "https://github.com/NicolasMarafetti/shared-blacklist/releases/latest/download";
export const INSTALLER_URL = `${RELEASES}/SharedBlacklist-Setup.exe`;
export const INSTALLER_INFO_URL = `${RELEASES}/SharedBlacklist-Setup.json`;

export type InstallerInfo = { version: string; size: number; sha256: string; builtAt: string };

function isInfo(v: unknown): v is InstallerInfo {
  const o = v as Record<string, unknown>;
  return !!o && typeof o.version === "string" && typeof o.size === "number" && typeof o.sha256 === "string" && typeof o.builtAt === "string";
}

/** Version publiée, ou null s'il n'y en a pas encore (ou si GitHub ne répond pas). */
export async function installerInfo(): Promise<InstallerInfo | null> {
  try {
    const res = await fetch(INSTALLER_INFO_URL, { next: { revalidate: 600 }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const data: unknown = await res.json();
    return isInfo(data) ? data : null;
  } catch {
    return null;
  }
}
