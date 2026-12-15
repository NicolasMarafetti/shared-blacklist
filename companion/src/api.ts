/** Appels au serveur Shared Blacklist. */
import type { Config } from "./config.js";

export const APP_VERSION = "0.2.0";

export class ServerError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface SyncResponse {
  acked: Record<string, string>;
  rejected: Record<string, string>;
  entries: Record<string, unknown>[];
  uploads: { evidenceId: string; reportId: string; takenAt: number }[];
  syncedAt: number;
}

export interface Group {
  id: string;
  name: string;
  role: "owner" | "moderator" | "member";
  members?: number;
}

export interface Invite {
  code: string;
  expiresAt: string;
  maxUses: number;
}

export class Api {
  constructor(private config: Pick<Config, "server" | "token">) {}

  private async request<T>(method: string, route: string, body?: unknown, raw?: Uint8Array): Promise<T> {
    const headers: Record<string, string> = { "User-Agent": `SharedBlacklist-Companion/${APP_VERSION}` };
    if (this.config.token) headers.Authorization = `Bearer ${this.config.token}`;
    let payload: BodyInit | undefined;
    if (raw) {
      payload = raw as unknown as BodyInit;
      headers["Content-Type"] = "application/octet-stream";
    } else if (body !== undefined) {
      payload = JSON.stringify(body);
      headers["Content-Type"] = "application/json";
    }
    let res: Response;
    try {
      res = await fetch(this.config.server.replace(/\/$/, "") + route, {
        method,
        headers,
        body: payload,
        signal: AbortSignal.timeout(60_000),
      });
    } catch (err) {
      throw new ServerError(0, "network", `Serveur injoignable (${(err as Error).message}).`);
    }
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok) {
      let code = "http_" + res.status;
      let message = `Erreur ${res.status} du serveur.`;
      if (type.includes("json")) {
        const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
        code = data.error ?? code;
        message = data.message ?? message;
      }
      throw new ServerError(res.status, code, message);
    }
    if (type.includes("json")) return (await res.json()) as T;
    return new Uint8Array(await res.arrayBuffer()) as unknown as T;
  }

  health() {
    return this.request<{ ok: boolean; db?: boolean }>("GET", "/api/health");
  }

  createGroup(groupName: string, memberName?: string) {
    return this.request<{ token?: string; member: { id: string; displayName: string }; group: Group; invite: Invite }>(
      "POST",
      "/api/v1/groups",
      { groupName, memberName },
    );
  }

  join(code: string, memberName?: string) {
    return this.request<{ token?: string; member: { id: string; displayName: string }; group: Group }>(
      "POST",
      "/api/v1/join",
      { code, memberName },
    );
  }

  me() {
    return this.request<{ member: { id: string; displayName: string }; groups: Group[] }>("GET", "/api/v1/me");
  }

  rename(memberName: string) {
    return this.request<{ member: { id: string; displayName: string } }>("PATCH", "/api/v1/me", { memberName });
  }

  rotateToken() {
    return this.request<{ token: string }>("POST", "/api/v1/me/token");
  }

  invite(groupId: string, maxUses?: number, days?: number) {
    return this.request<{ invite: Invite }>("POST", `/api/v1/groups/${groupId}/invites`, { maxUses, days });
  }

  members(groupId: string) {
    return this.request<{
      members: { id: string; displayName: string; role: string; joinedAt: string; lastSeenAt: string | null; reports: number; me: boolean }[];
    }>("GET", `/api/v1/groups/${groupId}/members`);
  }

  removeMember(groupId: string, memberId: string) {
    return this.request<{ ok: boolean }>("DELETE", `/api/v1/groups/${groupId}/members/${memberId}`);
  }

  sync(groupId: string, ops: unknown[]) {
    return this.request<SyncResponse>("POST", "/api/v1/sync", { groupId, ops, client: { app: APP_VERSION } });
  }

  report(reportId: string) {
    return this.request<{ report: ReportDetails }>("GET", `/api/v1/reports/${reportId}`);
  }

  uploadScreenshot(evidenceId: string, bytes: Uint8Array) {
    return this.request<{ size: number }>("PUT", `/api/v1/evidence/${evidenceId}/screenshot`, undefined, bytes);
  }

  downloadScreenshot(evidenceId: string) {
    return this.request<Uint8Array>("GET", `/api/v1/evidence/${evidenceId}/screenshot`);
  }
}

export interface ReportDetails {
  id: string;
  player: { name: string; surname: string | null; ruleset: string; region: string; faction: string | null; class: string | null; level: number | null; guild: string | null };
  category: string;
  note: string;
  source: "manual" | "addon_detected";
  status: string;
  author: string;
  mine: boolean;
  createdAt: string;
  updatedAt: string;
  evidence: {
    id: string;
    kind: "roll_log" | "screenshot";
    detected: string | null;
    takenAt: number | null;
    uploaded?: boolean;
    size?: number;
    payload: Record<string, unknown>;
  }[];
}
