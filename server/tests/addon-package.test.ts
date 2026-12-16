import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { pkgmetaIgnore, repackAddon } from "@/lib/addon-package";

const TOC = "## Interface: 16001\n## Title: Shared Blacklist\n## Version: 0.2.0\n\nCore.lua\nMenu.lua\n";
const PKGMETA = "package-as: SharedBlacklist\n\nignore:\n  - README.md\n  - tests\n  - .github\n\nmanual-changelog:\n  filename: CHANGELOG.md\n";

function githubArchive(files: Record<string, string>) {
  const entries: Record<string, Uint8Array> = {};
  for (const [name, content] of Object.entries(files)) entries[`SharedBlacklist-main/${name}`] = strToU8(content);
  return zipSync(entries);
}

describe("paquet de l'add-on", () => {
  it("garde un seul dossier SharedBlacklist/ avec les fichiers du jeu", () => {
    const pkg = repackAddon(
      githubArchive({
        "SharedBlacklist.toc": TOC,
        "Core.lua": "-- core",
        "Menu.lua": "-- menu",
        "CHANGELOG.md": "# 0.2.0",
        "README.md": "readme",
        ".pkgmeta": PKGMETA,
        ".gitignore": "dist/",
        ".github/workflows/release.yml": "on: push",
        "tests/logic.lua": "-- test",
      }),
    );
    expect(pkg.version).toBe("0.2.0");
    expect(pkg.files).toEqual(["CHANGELOG.md", "Core.lua", "Menu.lua", "SharedBlacklist.toc"]);
    const out = unzipSync(pkg.zip);
    expect(Object.keys(out).sort()).toEqual([
      "SharedBlacklist/CHANGELOG.md",
      "SharedBlacklist/Core.lua",
      "SharedBlacklist/Menu.lua",
      "SharedBlacklist/SharedBlacklist.toc",
    ]);
    expect(strFromU8(out["SharedBlacklist/Core.lua"])).toBe("-- core");
  });

  it("refuse une archive sans .toc ou à laquelle il manque un fichier du .toc", () => {
    expect(() => repackAddon(githubArchive({ "Core.lua": "" }))).toThrow(/toc/);
    expect(() => repackAddon(githubArchive({ "SharedBlacklist.toc": TOC, "Core.lua": "" }))).toThrow(/Menu\.lua/);
  });

  it("lit la liste ignore du .pkgmeta", () => {
    expect(pkgmetaIgnore(PKGMETA)).toEqual(["README.md", "tests", ".github"]);
    expect(pkgmetaIgnore(undefined)).toContain("tests");
  });
});
