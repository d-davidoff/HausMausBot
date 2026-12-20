import { describe, expect, it } from "vitest";
import type { RequestAuth } from "../request-auth.ts";
import { createNotebookSessions } from "./notebook-sessions.ts";

const auth = (name: string) => ({ kind: "session", session: { id: name } } as RequestAuth);
const target = { botId: "bot", threadId: "math", messageId: "exercise" };

describe("notebook sessions", () => {
  it("binds a single-use invitation and session to one member and exercise", () => {
    let clock = 0;
    let visible = true;
    const host = createNotebookSessions({ now: () => clock, member: (a) => a.kind === "session" ? a.session.id : null,
      exercise: (_a, t) => visible && t.threadId === "math" && t.messageId === "exercise" ? { ...t, label: "Math", preview: "2 + 2" } : null });
    const invite = host.create(auth("alice"), target)!;
    expect(host.inspect(auth("alice"), invite.sessionId)).toBeNull();
    expect(host.redeem(auth("bob"), invite.invitation)).toBeNull();
    expect(host.redeem(auth("alice"), invite.invitation)?.exercise.threadId).toBe("math");
    expect(host.redeem(auth("alice"), invite.invitation)).toBeNull();
    expect(host.inspect(auth("bob"), invite.sessionId)).toBeNull();
    expect(host.inspect(auth("alice"), invite.sessionId)?.exercise.messageId).toBe("exercise");
    visible = false;
    expect(host.inspect(auth("alice"), invite.sessionId)).toBeNull();
    visible = true;
    expect(host.end(auth("bob"), invite.sessionId)).toBe(false);
    expect(host.end(auth("alice"), invite.sessionId)).toBe(true);
    expect(host.inspect(auth("alice"), invite.sessionId)).toBeNull();
    const expired = host.create(auth("alice"), target)!;
    clock = expired.expiresAt;
    expect(host.redeem(auth("alice"), expired.invitation)).toBeNull();
    expect(host.create(auth("alice"), { ...target, threadId: "latin" })).toBeNull();
    const later = host.create(auth("alice"), target)!;
    const active = host.redeem(auth("alice"), later.invitation)!;
    clock = active.expiresAt;
    expect(host.inspect(auth("alice"), active.id)).toBeNull();
  });
});

it("uses the signed-in email to distinguish administrators and matches a member across devices", async () => {
  const { notebookMember } = await import("./notebook-sessions.ts");
  const member = (id: string, email?: string) => ({ kind: "session", session: { id, email, scopes: ["admin"] } } as RequestAuth);
  expect(notebookMember(member("a", "one@example.com"), () => true)).toBe(notebookMember(member("b", " ONE@example.com "), () => true));
  expect(notebookMember(member("a", "one@example.com"), () => true)).not.toBe(notebookMember(member("b", "two@example.com"), () => true));
  expect(notebookMember(member("a"), () => true)).toBeNull();
  expect(notebookMember(member("a", "one@example.com"), () => false)).toBeNull();
});
