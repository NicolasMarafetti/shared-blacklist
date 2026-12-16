import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, utimesSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { luaString, parseSavedVariables, toJs, toLua } from "../src/lua.js";
import { findScreenshot, readAllOutboxes, renderDataLua, screenshotTime, writeDataLua } from "../src/wow.js";

// Ce que le jeu écrit réellement (tabulations, clés entre crochets, commentaires « -- [1] »).
const SAVED = `
SharedBlacklistDB = {
	["seq"] = 3,
	["schema"] = 2,
	["outbox"] = {
		["Agouha Naincroyable:1797294395:1"] = {
			["op"] = "add",
			["seq"] = 1,
			["at"] = 1797294395,
			["author"] = "Agouha Naincroyable",
			["player"] = {
				["name"] = "Harald",
				["surname"] = "Köttgrotta",
				["ruleset"] = "PVP",
				["region"] = "EU",
				["class"] = "PALADIN",
				["faction"] = "Alliance",
			},
			["category"] = "NINJA",
			["note"] = "Besoin sur \\"tissu\\" \\\\ 2 fois\\nok",
			["evidence"] = {
				{
					["kind"] = "roll_log",
					["at"] = 1797294000,
					["itemID"] = 6795,
					["player"] = "Harald Köttgrotta",
					["choice"] = "NEED",
					["detected"] = "CLOTH_NOT_CLASS",
					["rolls"] = {
						{
							["name"] = "Harald",
							["choice"] = "NEED",
							["roll"] = 87,
							["winner"] = true,
						}, -- [1]
					},
				}, -- [1]
				{
					["kind"] = "screenshot",
					["at"] = 1797294010,
				}, -- [2]
			},
		},
		["Agouha Naincroyable:1797294400:2"] = {
			["op"] = "edit",
			["seq"] = 2,
			["id"] = "6f1c0a52-31a4-4f6e-9a3e-0d1f6b2c9e11",
			["category"] = "NINJA",
			["removeScreenshots"] = {
				1797294010, -- [1]
				1797294020, -- [2]
			},
		},
	},
	["settings"] = {
		["alert"] = true,
		["sound"] = false,
	},
	["minimap"] = {
		["angle"] = -12.5,
	},
	["rollLog"] = {
	},
}
SharedBlacklistOther = nil
`;

describe("lecture Lua", () => {
  it("lit les SavedVariables sans les exécuter", () => {
    const vars = parseSavedVariables(SAVED);
    const db = toJs(vars.get("SharedBlacklistDB")!) as Record<string, any>;
    expect(db.seq).toBe(3);
    expect(db.minimap.angle).toBe(-12.5);
    expect(db.settings.sound).toBe(false);
    const op = db.outbox["Agouha Naincroyable:1797294395:1"];
    expect(op.player.surname).toBe("Köttgrotta");
    expect(op.note).toBe('Besoin sur "tissu" \\ 2 fois\nok');
    expect(op.evidence).toHaveLength(2);
    expect(op.evidence[0].rolls[0]).toEqual({ name: "Harald", choice: "NEED", roll: 87, winner: true });
    expect(db.rollLog).toEqual([]);
    expect(vars.get("SharedBlacklistOther")).toBeNull();
  });

  it("refuse ce qui n'est pas un littéral", () => {
    expect(() => parseSavedVariables("X = os.execute('calc')")).toThrow();
    expect(() => parseSavedVariables('X = { a = "non fermé }')).toThrow();
  });

  it("lit les échappements décimaux (UTF-8 octet par octet)", () => {
    const vars = parseSavedVariables('X = "K\\195\\182ttgrotta"');
    expect(vars.get("X")).toBe("Köttgrotta");
  });

  it("écrit des chaînes sûres", () => {
    expect(luaString('a"b\\c\nd\u0001')).toBe('"a\\"b\\\\c\\nd\\001"');
    const lua = toLua({ name: "Köttgrotta", "drôle de clé": 1, end: true, list: [1, "x"] });
    const back = toJs(parseSavedVariables("X = " + lua).get("X")!);
    expect(back).toEqual({ name: "Köttgrotta", "drôle de clé": 1, end: true, list: [1, "x"] });
  });
});

describe("fichiers du jeu", () => {
  function fakeWow() {
    const wow = mkdtempSync(path.join(os.tmpdir(), "sbl-wow-"));
    mkdirSync(path.join(wow, "Interface", "AddOns", "SharedBlacklist"), { recursive: true });
    writeFileSync(path.join(wow, "Interface", "AddOns", "SharedBlacklist", "SharedBlacklist.toc"), "## Interface: 16002\n");
    for (const account of ["COMPTE1", "COMPTE2"]) {
      mkdirSync(path.join(wow, "WTF", "Account", account, "SavedVariables"), { recursive: true });
    }
    writeFileSync(path.join(wow, "WTF", "Account", "COMPTE1", "SavedVariables", "SharedBlacklist.lua"), SAVED);
    writeFileSync(path.join(wow, "WTF", "Account", "COMPTE2", "SavedVariables", "SharedBlacklist.lua"), "SharedBlacklistDB = { outbox = {} }");
    mkdirSync(path.join(wow, "Screenshots"));
    return wow;
  }

  it("rassemble les files d'envoi de tous les comptes", async () => {
    const wow = fakeWow();
    const { ops, files, errors } = await readAllOutboxes(wow);
    expect(files).toHaveLength(2);
    expect(errors).toEqual([]);
    expect(ops).toHaveLength(2);
    const add = ops.find((o) => o.op === "add")!;
    expect(add.ref).toBe("Agouha Naincroyable:1797294395:1");
    // Retrait de captures déjà partagées : une vraie liste pour le serveur.
    const edit = ops.find((o) => o.op === "edit")!;
    expect(edit.removeScreenshots).toEqual([1797294010, 1797294020]);
  });

  it("crée l'add-on de données et écrit Data.lua d'un coup", async () => {
    const wow = fakeWow();
    const data = {
      format: 2,
      syncedAt: 1797300000,
      group: { id: "g", name: "Les copains" },
      acked: { "Agouha Naincroyable:1797294395:1": "id-1" },
      rejected: {},
      entries: [{ id: "id-1", name: "Harald", surname: "Köttgrotta", note: 'a "b"', mine: true }],
    };
    expect(await writeDataLua(wow, data)).toBe(true);
    const dir = path.join(wow, "Interface", "AddOns", "SharedBlacklist_Data");
    expect(readFileSync(path.join(dir, "SharedBlacklist_Data.toc"), "utf8")).toContain("## Interface: 16002");
    const lua = readFileSync(path.join(dir, "Data.lua"), "utf8");
    const back = toJs(parseSavedVariables(lua).get("SharedBlacklist_Data")!) as any;
    expect(back.entries[0].surname).toBe("Köttgrotta");
    expect(back.acked["Agouha Naincroyable:1797294395:1"]).toBe("id-1");
    // Rien de changé (sauf l'heure) : pas de réécriture.
    expect(await writeDataLua(wow, { ...data, syncedAt: 1797300100 })).toBe(false);
    expect(renderDataLua(data)).toMatch(/^-- Shared Blacklist/);
  });

  it("retrouve une capture par son heure", () => {
    const wow = fakeWow();
    const at = Math.floor(new Date(2026, 11, 15, 21, 30, 12).getTime() / 1000);
    writeFileSync(path.join(wow, "Screenshots", "WoWScrnShot_121526_213010.jpg"), "x");
    writeFileSync(path.join(wow, "Screenshots", "WoWScrnShot_121526_200000.jpg"), "x");
    const renamed = path.join(wow, "Screenshots", "renommée.jpg");
    writeFileSync(renamed, "x");
    utimesSync(renamed, new Date((at + 3600) * 1000), new Date((at + 3600) * 1000));
    expect(screenshotTime("WoWScrnShot_121526_213010.jpg")).toBe(at - 2);
    expect(findScreenshot(wow, at)).toBe(path.join(wow, "Screenshots", "WoWScrnShot_121526_213010.jpg"));
    expect(findScreenshot(wow, at + 3600)).toBe(renamed);
    expect(findScreenshot(wow, at - 9000)).toBeNull();
  });
});
