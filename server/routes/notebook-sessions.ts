import { randomBytes } from "node:crypto";
import type { NotebookExercise, NotebookInvitation, NotebookSession } from "../../shared/notebook-session.ts";
import type { RequestAuth } from "../request-auth.ts";
import { lendingPersonKey, OWN_SERVER_LENDER, personKey, type OwnServer } from "../person-key.ts";
import { PASS, type RouteHandler } from "./table.ts";
import { IMAGE_MAX_BYTES, validateAttachmentUploadId } from "../attachments.ts";
import type { IncomingMessage } from "node:http";
import { validateNotebookPng } from "../notebook-image.ts";

const INVITATION_TTL = 5 * 60_000;
const SESSION_TTL = 8 * 60 * 60_000;
const MAX_SESSIONS = 1000;
type Target = Pick<NotebookExercise, "botId" | "threadId" | "messageId">;
type RecordEntry = { member: string; exercise: Target; invitation: string | null; invitationExpires: number; expiresAt: number };
type Dependencies = {
  member(auth: RequestAuth): string | null;
  exercise(auth: RequestAuth, target: Target): NotebookExercise | null;
  now?: () => number;
  submit?: (auth: RequestAuth, session: NotebookSession, attemptId: string, image: Buffer, current: () => NotebookSession | null) => Promise<unknown>;
};

function readNotebookImage(req: IncomingMessage): Promise<Buffer> {
  const declared = req.headers["content-length"];
  if (declared !== undefined) {
    const length = Number(declared);
    if (!Number.isSafeInteger(length) || length < 0 || length > IMAGE_MAX_BYTES) {
      req.resume();
      return Promise.reject(Object.assign(new Error(length > IMAGE_MAX_BYTES ? "Notebook image is too large" : "Invalid content length"), { status: length > IMAGE_MAX_BYTES ? 413 : 400 }));
    }
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let received = 0, finished = false;
    const fail = (status: number, message: string) => { if (!finished) { finished = true; reject(Object.assign(new Error(message), { status })); } };
    req.on("data", (value: Buffer | string) => {
      if (finished) return;
      const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
      received += chunk.length;
      if (received > IMAGE_MAX_BYTES) return fail(413, "Notebook image is too large");
      chunks.push(chunk);
    });
    req.on("end", () => { if (!finished) { finished = true; resolve(Buffer.concat(chunks, received)); } });
    req.on("error", () => fail(400, "Could not read the notebook image"));
    req.on("aborted", () => fail(400, "Could not read the notebook image"));
  });
}

export function notebookMember(auth: RequestAuth, isLive: (id: string) => boolean, own: OwnServer = null): string | null {
  if (auth.kind === "loopback") return own && auth.desktopViewer && auth.trust !== "service" && auth.scopes.includes("admin") ? OWN_SERVER_LENDER : null;
  if (!isLive(auth.session.id)) return null;
  const person = lendingPersonKey(auth.session, own);
  if (own && auth.scopes.includes("admin") && person === OWN_SERVER_LENDER) return person;
  return auth.session.email?.trim() ? personKey(auth.session) : null;
}

export function createNotebookSessions(deps: Dependencies) {
  const entries = new Map<string, RecordEntry>();
  const now = deps.now ?? Date.now;
  const token = () => randomBytes(24).toString("base64url");
  function prune() {
    for (const [id, entry] of entries) if (entry.expiresAt <= now() || (entry.invitation !== null && entry.invitationExpires <= now())) entries.delete(id);
  }
  function view(auth: RequestAuth, id: string, entry: RecordEntry): NotebookSession | null {
    if (entry.expiresAt <= now() || deps.member(auth) !== entry.member) return null;
    const exercise = deps.exercise(auth, entry.exercise);
    return exercise ? { id, memberId: entry.member, exercise, expiresAt: entry.expiresAt } : null;
  }
  function create(auth: RequestAuth, target: Target): NotebookInvitation | null {
    prune();
    const member = deps.member(auth);
    if (!member || !deps.exercise(auth, target) || entries.size >= MAX_SESSIONS) return null;
    const sessionId = token(), invitation = token(), expiresAt = now() + INVITATION_TTL;
    entries.set(sessionId, { member, exercise: target, invitation, invitationExpires: expiresAt, expiresAt: now() + SESSION_TTL });
    return { sessionId, invitation, expiresAt };
  }
  function redeem(auth: RequestAuth, invitation: string): NotebookSession | null {
    prune();
    for (const [id, entry] of entries) {
      if (entry.invitation !== invitation || entry.invitationExpires <= now()) continue;
      const session = view(auth, id, entry);
      if (!session) return null;
      entry.invitation = null;
      return session;
    }
    return null;
  }
  function inspect(auth: RequestAuth, id: string): NotebookSession | null {
    const entry = entries.get(id);
    return entry && entry.invitation === null ? view(auth, id, entry) : null;
  }
  function end(auth: RequestAuth, id: string): boolean {
    const entry = entries.get(id);
    if (!entry || !view(auth, id, entry)) return false;
    return entries.delete(id);
  }
  return { create, redeem, inspect, end };
}

export function createNotebookSessionRoutes(deps: Dependencies): RouteHandler {
  const sessions = createNotebookSessions(deps);
  return async ({ req, res, path, method, auth, json, readBody }) => {
    const attempt = /^\/api\/notebook\/sessions\/([\w-]+)\/attempts\/([\w-]+)$/.exec(path);
    const item = /^\/api\/notebook\/sessions\/([\w-]+)$/.exec(path);
    if (path !== "/api/notebook/sessions" && path !== "/api/notebook/sessions/redeem" && !item && !attempt) return PASS;
    res.setHeader("cache-control", "no-store");
    if (attempt) {
      if (method !== "POST" || !deps.submit) return PASS;
      const current = () => sessions.inspect(auth, attempt[1]!);
      const session = current();
      if (!session) { req.resume(); return json(res, 404, { error: "Notebook session unavailable" }); }
      if (String(req.headers["content-type"] ?? "").split(";", 1)[0]?.trim().toLowerCase() !== "image/png") { req.resume(); return json(res, 415, { error: "Send a PNG image" }); }
      let attemptId: string;
      try { attemptId = validateAttachmentUploadId(attempt[2])!; } catch (error) { req.resume(); throw error; }
      const image = await readNotebookImage(req);
      validateNotebookPng(image);
      if (!current()) return json(res, 404, { error: "Notebook session unavailable" });
      return json(res, 202, await deps.submit(auth, session, attemptId, image, current));
    }
    if (method === "GET" && item) {
      const result = sessions.inspect(auth, item[1]!);
      return json(res, result ? 200 : 404, result ?? { error: "Notebook session unavailable" });
    }
    if (method === "DELETE" && item) return json(res, sessions.end(auth, item[1]!) ? 200 : 404, { ok: true });
    if (method !== "POST" || item && path !== "/api/notebook/sessions/redeem") return PASS;
    if (String(req.headers["content-type"] ?? "").split(";", 1)[0]?.trim().toLowerCase() !== "application/json") return json(res, 415, { error: "content-type must be application/json" });
    const parsed: unknown = await readBody(req, 4096);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json(res, 400, { error: "Expected a JSON object" });
    const body = parsed as Record<string, unknown>;
    if (path.endsWith("/redeem")) {
      const result = typeof body.invitation === "string" && body.invitation.length <= 128 ? sessions.redeem(auth, body.invitation) : null;
      return json(res, result ? 200 : 404, result ?? { error: "Notebook invitation unavailable" });
    }
    const { botId, threadId, messageId } = body;
    if (![botId, threadId, messageId].every((v) => typeof v === "string" && /^[\w-]{1,128}$/.test(v))) return json(res, 400, { error: "Invalid exercise target" });
    const result = sessions.create(auth, { botId: botId as string, threadId: threadId as string, messageId: messageId as string });
    return json(res, result ? 200 : 404, result ?? { error: "Exercise unavailable" });
  };
}
