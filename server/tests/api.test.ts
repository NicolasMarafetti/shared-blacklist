/**
 * Cycle complet de l'API sur une base Postgres en mémoire (PGlite) :
 * deux amis, un cercle, des signalements, des preuves et une capture.
 */
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { setDb, type Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { POST as createGroup } from "@/app/api/v1/groups/route";
import { POST as join } from "@/app/api/v1/join/route";
import { GET as me, PATCH as renameMe } from "@/app/api/v1/me/route";
import { POST as rotate } from "@/app/api/v1/me/token/route";
import { POST as invite } from "@/app/api/v1/groups/[groupId]/invites/route";
import { GET as listMembers } from "@/app/api/v1/groups/[groupId]/members/route";
import { DELETE as removeMember } from "@/app/api/v1/groups/[groupId]/members/[memberId]/route";
import { POST as sync } from "@/app/api/v1/sync/route";
import { GET as report } from "@/app/api/v1/reports/[reportId]/route";
import { GET as getShot, PUT as putShot } from "@/app/api/v1/evidence/[evidenceId]/screenshot/route";

let ipCounter = 0;
function req(method: string, body?: unknown, token?: string, headers: Record<string, string> = {}): Request {
  const h: Record<string, string> = { "x-forwarded-for": `10.0.0.${++ipCounter % 250}`, ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  let payload: BodyInit | undefined;
  if (body instanceof Uint8Array) payload = body as unknown as BodyInit;
  else if (body !== undefined) {
    payload = JSON.stringify(body);
    h["content-type"] = "application/json";
  }
  return new Request("http://test/api", { method, body: payload, headers: h });
}
const params = <T>(p: T) => ({ params: Promise.resolve(p) });

const now = Math.floor(Date.now() / 1000);
const harald = {
  name: "Harald",
  surname: "Köttgrotta",
  ruleset: "PVP",
  region: "EU",
  faction: "Alliance",
  class: "PALADIN",
  level: 22,
};
const rollEvidence = {
  kind: "roll_log",
  instance: "Les Mortemines",
  boss: "Edwin VanCleef",
  at: now - 600,
  itemID: 6795,
  itemName: "Robe de l'Arcaniste",
  player: "Harald Köttgrotta",
  class: "PALADIN",
  choice: "NEED",
  roll: 87,
  detected: "CLOTH_NOT_CLASS",
  rolls: [
    { name: "Harald", surname: "Köttgrotta", class: "PALADIN", choice: "NEED", roll: 87, winner: true },
    { name: "Mira", surname: "Lune", class: "MAGE", choice: "NEED", roll: 40 },
  ],
};

let alice: string; // jeton de Nicolas
let bob: string; // jeton d'un ami
let groupId: string;
let code: string;

beforeAll(async () => {
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: "./drizzle" });
  setDb(db as unknown as Db);
});

describe("cercle privé", () => {
  it("crée un cercle sans compte", async () => {
    const res = await createGroup(req("POST", { groupName: "Les copains", memberName: "Agouha" }));
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.token).toMatch(/^sbl_/);
    expect(data.group.role).toBe("owner");
    expect(data.invite.code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    alice = data.token;
    groupId = data.group.id;
    code = data.invite.code;
  });

  it("refuse un mauvais code sans créer de membre", async () => {
    const res = await join(req("POST", { code: "AAAA-BBBB-CCCC", memberName: "Bob" }));
    expect(res.status).toBe(404);
  });

  it("rejoint avec le code (minuscules et sans tirets acceptés)", async () => {
    const res = await join(req("POST", { code: code.toLowerCase().replace(/-/g, " "), memberName: "Bob" }));
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.group.id).toBe(groupId);
    bob = data.token;
  });

  it("liste les membres et les groupes", async () => {
    const res = await listMembers(req("GET", undefined, bob), params({ groupId }));
    const data = await res.json();
    expect(data.members.map((m: { displayName: string }) => m.displayName)).toEqual(["Agouha", "Bob"]);
    const meRes = await me(req("GET", undefined, alice));
    const meData = await meRes.json();
    expect(meData.groups[0]).toMatchObject({ id: groupId, role: "owner", members: 2 });
  });

  it("refuse un jeton invalide", async () => {
    const res = await me(req("GET", undefined, "sbl_" + "x".repeat(43)));
    expect(res.status).toBe(401);
  });

  it("crée une nouvelle invitation", async () => {
    const res = await invite(req("POST", { maxUses: 1 }, bob), params({ groupId }));
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.invite.maxUses).toBe(1);
  });
});

describe("synchronisation", () => {
  let reportId: string;
  let shotId: string;
  const addRef = "Agouha Naincroyable:1797294395:1";

  it("ajoute Harald avec la preuve détectée par l'add-on et une capture", async () => {
    const ops = [
      {
        op: "add",
        ref: addRef,
        seq: 1,
        at: now,
        author: "Agouha Naincroyable",
        player: harald,
        category: "NINJA",
        note: "Besoin sur 2 objets en tissu |cffff0000alors qu'il est paladin tank",
        evidence: [rollEvidence, { kind: "screenshot", at: now - 590 }],
      },
      { op: "add", ref: "bad:1", seq: 2, player: { name: "B0b", ruleset: "PVP" }, category: "NINJA" },
    ];
    const res = await sync(req("POST", { groupId, ops }, alice));
    expect(res.status).toBe(200);
    const data = await res.json();
    reportId = data.acked[addRef];
    expect(reportId).toBeTruthy();
    expect(data.rejected["bad:1"]).toMatch(/^invalid/);
    expect(data.entries).toHaveLength(1);
    const e = data.entries[0];
    expect(e).toMatchObject({
      name: "Harald",
      surname: "Köttgrotta",
      ruleset: "PVP",
      faction: "Alliance",
      category: "NINJA",
      author: "Agouha Naincroyable",
      detected: true,
      hasEvidence: true,
      screenshots: 1,
      mine: true,
    });
    expect(e.note).not.toContain("|");
    expect(data.uploads).toHaveLength(1);
    shotId = data.uploads[0].evidenceId;
  });

  it("renvoyer la même opération ne l'applique pas deux fois", async () => {
    const ops = [{ op: "add", ref: addRef, seq: 1, player: harald, category: "NINJA", evidence: [rollEvidence] }];
    const data = await (await sync(req("POST", { groupId, ops }, alice))).json();
    expect(data.acked[addRef]).toBe(reportId);
    expect(data.entries).toHaveLength(1);
  });

  it("l'ami voit le signalement, pas comme le sien", async () => {
    const data = await (await sync(req("POST", { groupId, ops: [] }, bob))).json();
    expect(data.entries).toHaveLength(1);
    expect(data.entries[0].mine).toBe(false);
    expect(data.uploads).toHaveLength(0);
  });

  it("l'ami ne peut ni modifier ni retirer le signalement d'un autre", async () => {
    const ops = [
      { op: "edit", ref: "b:1", seq: 1, id: reportId, category: "OTHER", note: "" },
      { op: "remove", ref: "b:2", seq: 2, id: reportId },
    ];
    const data = await (await sync(req("POST", { groupId, ops }, bob))).json();
    expect(data.rejected).toEqual({ "b:1": "not_author", "b:2": "not_author" });
  });

  it("le même joueur signalé par l'ami : deux signalements", async () => {
    const ops = [{ op: "add", ref: "b:3", seq: 3, author: "Bob Ami", player: { ...harald, surname: "KÖTTGROTTA" }, category: "TOXIC" }];
    const data = await (await sync(req("POST", { groupId, ops }, bob))).json();
    expect(data.entries).toHaveLength(2);
    expect(new Set(data.entries.map((e: { name: string }) => e.name))).toEqual(new Set(["Harald"]));
  });

  it("re-signaler le même joueur depuis un autre personnage modifie le signalement", async () => {
    const ops = [{ op: "add", ref: "Agouha Matata:1:9", seq: 9, author: "Agouha Matata", player: harald, category: "SCAM", note: "arnaque" }];
    const data = await (await sync(req("POST", { groupId, ops }, alice))).json();
    expect(data.acked["Agouha Matata:1:9"]).toBe(reportId);
    const mine = data.entries.find((e: { mine: boolean }) => e.mine);
    expect(mine.category).toBe("SCAM");
    expect(mine.detected).toBe(true);
  });

  it("envoie et relit la capture", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
    const bad = await putShot(req("PUT", jpeg, bob), params({ evidenceId: shotId }));
    expect(bad.status).toBe(403);
    const notImage = await putShot(req("PUT", new Uint8Array([1, 2, 3]), alice), params({ evidenceId: shotId }));
    expect(notImage.status).toBe(415);
    const ok = await putShot(req("PUT", jpeg, alice), params({ evidenceId: shotId }));
    expect(ok.status).toBe(200);
    const got = await getShot(req("GET", undefined, bob), params({ evidenceId: shotId }));
    expect(got.headers.get("content-type")).toBe("image/jpeg");
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(jpeg);
    const data = await (await sync(req("POST", { groupId, ops: [] }, alice))).json();
    expect(data.uploads).toHaveLength(0);
  });

  it("détail du signalement avec ses preuves", async () => {
    const data = await (await report(req("GET", undefined, bob), params({ reportId }))).json();
    expect(data.report.source).toBe("addon_detected");
    expect(data.report.evidence).toHaveLength(2);
    const roll = data.report.evidence.find((e: { kind: string }) => e.kind === "roll_log");
    expect(roll.detected).toBe("CLOTH_NOT_CLASS");
    expect(roll.payload.rolls).toHaveLength(2);
  });

  it("l'auteur retire une capture déjà partagée (l'image part avec)", async () => {
    let data = await (await sync(req("POST", { groupId, ops: [] }, alice))).json();
    const mine = data.entries.find((e: { mine: boolean }) => e.mine);
    expect(mine.shots).toEqual([now - 590]);
    expect(data.entries.find((e: { mine: boolean }) => !e.mine).shots).toBeUndefined();

    // Une capture ajoutée et l'ancienne retirée, dans la même modification.
    const edit = {
      op: "edit",
      ref: "a:shots",
      seq: 13,
      id: reportId,
      category: "SCAM",
      note: "arnaque",
      evidence: [{ kind: "screenshot", at: now - 300 }],
      removeScreenshots: [now - 590],
    };
    data = await (await sync(req("POST", { groupId, ops: [edit] }, alice))).json();
    expect(data.acked["a:shots"]).toBe(reportId);
    const after = data.entries.find((e: { mine: boolean }) => e.mine);
    expect(after.screenshots).toBe(1);
    expect(after.shots).toEqual([now - 300]);
    expect(after.detected).toBe(true);
    const gone = await getShot(req("GET", undefined, alice), params({ evidenceId: shotId }));
    expect(gone.status).toBe(404);

    // L'ami ne peut pas retirer les captures des autres.
    const bobEdit = { op: "edit", ref: "b:shots", seq: 14, id: reportId, category: "SCAM", removeScreenshots: [now - 300] };
    data = await (await sync(req("POST", { groupId, ops: [bobEdit] }, bob))).json();
    expect(data.rejected["b:shots"]).toBe("not_author");
  });

  it("modifie puis retire son signalement", async () => {
    let data = await (
      await sync(req("POST", { groupId, ops: [{ op: "edit", ref: "a:e", seq: 10, id: reportId, category: "NINJA", note: "ok" }] }, alice))
    ).json();
    expect(data.entries.find((e: { mine: boolean }) => e.mine).note).toBe("ok");
    data = await (await sync(req("POST", { groupId, ops: [{ op: "remove", ref: "a:r", seq: 11, id: reportId }] }, alice))).json();
    expect(data.acked["a:r"]).toBe(reportId);
    expect(data.entries.some((e: { mine: boolean }) => e.mine)).toBe(false);
    // Retirer à nouveau : déjà fait, accepté.
    data = await (await sync(req("POST", { groupId, ops: [{ op: "remove", ref: "a:r2", seq: 12, id: reportId }] }, alice))).json();
    expect(data.acked["a:r2"]).toBe(reportId);
  });

  it("un non-membre ne voit rien", async () => {
    const res = await createGroup(req("POST", { groupName: "Autre", memberName: "Intrus" }));
    const intruder = (await res.json()).token;
    const out = await sync(req("POST", { groupId, ops: [] }, intruder));
    expect(out.status).toBe(404);
  });
});

describe("membres", () => {
  it("renomme et change de jeton", async () => {
    const res = await renameMe(req("PATCH", { memberName: "Bobby" }, bob));
    expect(res.status).toBe(200);
    const rotated = await (await rotate(req("POST", undefined, bob))).json();
    expect((await me(req("GET", undefined, bob))).status).toBe(401);
    bob = rotated.token;
    expect((await me(req("GET", undefined, bob))).status).toBe(200);
  });

  it("seul le propriétaire retire un membre ; ses signalements partent avec lui", async () => {
    const members = (await (await listMembers(req("GET", undefined, alice), params({ groupId }))).json()).members;
    const bobId = members.find((m: { displayName: string }) => m.displayName === "Bobby").id;
    const aliceId = members.find((m: { displayName: string }) => m.displayName === "Agouha").id;
    const denied = await removeMember(req("DELETE", undefined, bob), params({ groupId, memberId: aliceId }));
    expect(denied.status).toBe(403);
    const ok = await removeMember(req("DELETE", undefined, alice), params({ groupId, memberId: bobId }));
    expect(ok.status).toBe(200);
    const data = await (await sync(req("POST", { groupId, ops: [] }, alice))).json();
    expect(data.entries).toHaveLength(0);
  });
});

describe("limites", () => {
  it("limite la création de cercles par adresse", async () => {
    let last = 0;
    for (let i = 0; i < 7; i++) {
      const res = await createGroup(
        new Request("http://test/api", {
          method: "POST",
          headers: { "x-forwarded-for": "192.168.1.1", "content-type": "application/json" },
          body: JSON.stringify({ groupName: "Spam", memberName: "Spam" }),
        }),
      );
      last = res.status;
    }
    expect(last).toBe(429);
  });
});
