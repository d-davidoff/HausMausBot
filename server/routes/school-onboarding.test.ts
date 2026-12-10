import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DATA_DIR } from "../config.ts";
import { json, readBody } from "../harness/http.ts";
import { createSchoolOnboardingHost } from "../host/school-onboarding.ts";
import { closeMessageDb } from "../message-db.ts";
import { closeThreadRows } from "../registry-dual.ts";
import { ownerOrAdmin, type RequestAuth } from "../request-auth.ts";
import { Store } from "../store.ts";
import { createSchoolOnboardingRoutes } from "./school-onboarding.ts";
import { dispatchRoutes } from "./table.ts";

const adminAuth: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] };
const memberAuth: RequestAuth = {
  kind: "session",
  via: "cookie",
  scopes: ["client"],
  session: { id: "s1", tokenHash: "h1", label: "Member", scopes: ["client"], createdAt: 0, lastSeenAt: 0, expiresAt: 1e12, email: "member@example.com", membershipAuthority: "team" },
};
const serviceLoopback: RequestAuth = { kind: "loopback", scopes: ["client"], trust: "service" };

const servers: Server[] = [];
const dirs: string[] = [];

beforeEach(() => {
  rmSync(DATA_DIR, { recursive: true, force: true });
});

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
  closeThreadRows();
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function setupRoute(opts: { enabled?: boolean; usableModel?: boolean; auth?: RequestAuth } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "omb-school-route-"));
  dirs.push(dir);
  let enabled = opts.enabled ?? true;
  let usableModel = opts.usableModel ?? true;
  let activeAuth = opts.auth ?? adminAuth;

  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
  const maus = store.createBot({ name: "MausBot", visibility: "everyone" }, { seedMessages: false });
  (maus as { defaultBot?: unknown }).defaultBot = {};

  const host = createSchoolOnboardingHost({
    dataDir: dir,
    store,
    enabled: () => enabled,
    language: () => "en",
    resolveUsableModel: async () => (usableModel ? { instanceId: "claude", model: "claude-sonnet-5" } : null),
    maxBots: 25,
    ownerOrAdmin,
  });
  const handler = createSchoolOnboardingRoutes(host);
  const server = createServer((req, res) => {
    const parsedUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    void dispatchRoutes([handler], {
      method: req.method ?? "GET",
      path: parsedUrl.pathname,
      url: parsedUrl,
      req,
      res,
      auth: activeAuth,
      json,
      readBody,
    }).then((handled) => {
      if (handled === null) json(res, 404, { error: "Unhandled" });
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  const url = (path: string) => `http://127.0.0.1:${port}${path}`;

  return {
    url,
    store,
    maus,
    setEnabled: (v: boolean) => { enabled = v; },
    setUsableModel: (v: boolean) => { usableModel = v; },
    setAuth: (next: RequestAuth) => { activeAuth = next; },
  };
}

describe("school onboarding routes", () => {
  it("answers 404 for all /api/school-onboarding* paths when disabled", async () => {
    const s = await setupRoute({ enabled: false });
    expect((await fetch(s.url("/api/school-onboarding"))).status).toBe(404);
    expect((await fetch(s.url("/api/school-onboarding/start"), { method: "POST", body: "{}" })).status).toBe(404);
    expect((await fetch(s.url("/api/school-onboarding/defer"), { method: "POST", body: "{}" })).status).toBe(404);
    expect((await fetch(s.url("/api/school-onboarding/apply"), { method: "POST", body: JSON.stringify({ country: "DE", schoolType: "gymnasium", subjects: [] }) })).status).toBe(404);
  });

  it("answers 403 for non-admin sessions and service-trust loopback", async () => {
    const s = await setupRoute({ auth: memberAuth });
    expect((await fetch(s.url("/api/school-onboarding"))).status).toBe(403);
    expect((await fetch(s.url("/api/school-onboarding/apply"), { method: "POST", body: JSON.stringify({ country: "DE", schoolType: "gymnasium", subjects: [] }) })).status).toBe(403);

    s.setAuth(serviceLoopback);
    expect((await fetch(s.url("/api/school-onboarding"))).status).toBe(403);
    expect((await fetch(s.url("/api/school-onboarding/start"), { method: "POST", body: "{}" })).status).toBe(403);
  });

  it("reports unavailable AI and validates start requests", async () => {
    const s = await setupRoute({ usableModel: false });
    const status = await fetch(s.url("/api/school-onboarding"));
    expect(await status.json()).toMatchObject({ aiReady: false });
    const start = () => fetch(s.url("/api/school-onboarding/start"), { method: "POST", body: "{}" });
    expect((await start()).status).toBe(409);
    s.setUsableModel(true);
    const invalid = await fetch(s.url("/api/school-onboarding/start"), {
      method: "POST", body: JSON.stringify({ threadId: "x".repeat(121) }),
    });
    expect(invalid.status).toBe(400);
    expect((await start()).status).toBe(200);
  });

  it("creates a server card without exposing a direct save route", async () => {
    const s = await setupRoute();
    const start = await fetch(s.url("/api/school-onboarding/start"), { method: "POST", body: "{}" });
    expect(await start.json()).toMatchObject({ ok: true, message: { serverCard: true } });
    const direct = await fetch(s.url("/api/school-onboarding/apply"), { method: "POST", body: "{}" });
    expect(direct.status).toBe(404);
    expect(s.store.bots).toHaveLength(1);
  });

  it("scopes start and statusView to the caller's own Team Cloud MausBot", async () => {
    const s = await setupRoute({
      auth: {
        kind: "session",
        via: "cookie",
        scopes: ["admin", "client"],
        session: { id: "s-parent", tokenHash: "hp", label: "Parent", scopes: ["admin", "client"], createdAt: 0, lastSeenAt: 0, expiresAt: 1e12, email: "parent@example.com", membershipAuthority: "team" },
      },
    });
    (s.maus as { defaultBot?: unknown }).defaultBot = { person: "parent@example.com" };
    const memberMaus = s.store.createBot({ name: "MausBot", visibility: { people: ["member@example.com"] } }, { seedMessages: false });
    (memberMaus as { defaultBot?: unknown }).defaultBot = { person: "member@example.com" };
    s.store.bots = [memberMaus, s.maus];

    const started = await fetch(s.url("/api/school-onboarding/start"), { method: "POST", body: "{}" });
    expect(started.status).toBe(200);
    expect(await started.json()).toMatchObject({ ok: true, state: { startedThreadId: s.maus.threadId } });
    expect(s.store.messagesFor(memberMaus.threadId)).toHaveLength(0);

    const forbiddenCross = await fetch(s.url("/api/school-onboarding/start"), {
      method: "POST",
      body: JSON.stringify({ threadId: memberMaus.threadId }),
    });
    expect(forbiddenCross.status).toBe(403);

    s.setAuth({
      kind: "session",
      via: "cookie",
      scopes: ["admin", "client"],
      session: { id: "s-other", tokenHash: "ho", label: "OtherAdmin", scopes: ["admin", "client"], createdAt: 0, lastSeenAt: 0, expiresAt: 1e12, email: "other@example.com", membershipAuthority: "team" },
    });
    const otherStatus = await fetch(s.url("/api/school-onboarding"));
    expect(otherStatus.status).toBe(200);
    const otherBody = (await otherStatus.json()) as { state: { startedThreadId?: string; startedWidgetId?: string } };
    expect(otherBody.state.startedThreadId).toBeUndefined();
    expect(otherBody.state.startedWidgetId).toBeUndefined();
  });
});
