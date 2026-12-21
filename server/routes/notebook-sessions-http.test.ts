import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { json, readBody } from "../harness/http.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createNotebookSessionRoutes, notebookMember } from "./notebook-sessions.ts";
import { dispatchRoutes } from "./table.ts";
import type { NotebookInvitation } from "../../shared/notebook-session.ts";

describe("notebook session HTTP routes", () => {
  it("validates input and protects redemption, inspection and revocation", async () => {
    let visible = true;
    const route = createNotebookSessionRoutes({
      member: (auth) => notebookMember(auth, () => true),
      exercise: (_auth, target) => visible && target.threadId === "math" && target.messageId === "m1" ? { ...target, label: "Math", preview: "2 + 2" } : null,
    });
    const server = createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      const email = String(req.headers["x-test-email"] ?? "alice@example.com");
      const auth = { kind: "session", session: { id: email, email, scopes: ["admin"] } } as RequestAuth;
      try {
        if (!await dispatchRoutes([route], { req, res, url, path: url.pathname, method: req.method ?? "GET", auth, json, readBody })) json(res, 404, {});
      } catch { json(res, 500, { error: "uncaught" }); }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/notebook/sessions`;
      const post = (url: string, value: unknown, email = "alice@example.com") => fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-test-email": email }, body: JSON.stringify(value) });
      expect((await post(base, null)).status).toBe(400);
      expect((await post(`${base}/redeem`, null)).status).toBe(400);
      expect((await post(base, [])).status).toBe(400);
      expect((await post(base, { botId: "bot", threadId: "latin", messageId: "m1" })).status).toBe(404);
      const created = await post(base, { botId: "bot", threadId: "math", messageId: "m1" });
      expect(created.headers.get("cache-control")).toBe("no-store");
      const invite = await created.json() as NotebookInvitation;
      expect((await post(`${base}/redeem`, { invitation: invite.invitation }, "bob@example.com")).status).toBe(404);
      expect((await post(`${base}/redeem`, { invitation: invite.invitation })).status).toBe(200);
      expect((await post(`${base}/redeem`, { invitation: invite.invitation })).status).toBe(404);
      expect((await fetch(`${base}/${invite.sessionId}`, { headers: { "x-test-email": "bob@example.com" } })).status).toBe(404);
      expect((await fetch(`${base}/${invite.sessionId}`)).status).toBe(200);
      visible = false;
      expect((await fetch(`${base}/${invite.sessionId}`)).status).toBe(404);
      visible = true;
      expect((await fetch(`${base}/${invite.sessionId}`, { method: "DELETE" })).status).toBe(200);
      expect((await fetch(`${base}/${invite.sessionId}`)).status).toBe(404);
    } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
  });
});
