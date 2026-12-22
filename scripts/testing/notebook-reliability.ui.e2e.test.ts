import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { sessionCookieName } from "../../server/request-auth.ts";
import { SessionRegistry } from "../../server/sessions.ts";
import { removeTempDir } from "../../server/testing/cleanup.ts";
import { FIXTURE_STARTER_BOT_NAME, launchVerificationServer, runControlOmb, type VerificationServer } from "../control-omb.ts";
import { agentBrowser, ensureUiBrowser, sessionEnv } from "./control-omb-ui.ts";
import { mountPreview, REPO_ROOT, type MountedPreview } from "./preview-fixture.ts";

const enabled = process.env.OMB_UI_E2E === "1";
const ownerEmail = "notebook-owner@example.test";
const otherEmail = "notebook-other@example.test";
const mathText = "Math exercise: find f(4) for f(x) = 2x + 3.";
const latinText = "Latin exercise: conjugate amare in the present tense.";
const feedback = "Synthetic tutor feedback for the notebook fixture.";

type Identity = { token: string; id: string };
type Bot = { id: string; threadId: string };
type Message = { id: string; role: string; kind: string; text?: string; replyToId?: string; sendId?: string };

(enabled ? it : it.skip)("keeps notebook attempts in the selected exercise across devices, retries and members", async () => {
  let fixture: VerificationServer | undefined, preview: MountedPreview | undefined;
  let laptop: ((...args: string[]) => Promise<Record<string, unknown>>) | undefined;
  let tablet: ((...args: string[]) => Promise<Record<string, unknown>>) | undefined;
  const sockets = mkdtempSync(join(process.platform === "win32" ? tmpdir() : "/tmp", "omb-notebook-ui-"));
  const identities: Record<string, Identity> = {};
  const fixtureEnv = { ...process.env, FAKE_CLAUDE_TOOL_CALLS: "[]", FAKE_CLAUDE_MARKERS_LATEST: "1" };
  try {
    fixture = await launchVerificationServer(fixtureEnv, undefined, undefined, undefined, undefined, undefined, [], undefined, undefined, (config, dataDir) => {
      config.signIn = { admins: [ownerEmail, otherEmail], members: [] };
      const registry = new SessionRegistry({ file: join(dataDir, "sessions.json"), emailScopes: () => ["client", "admin"] });
      for (const [key, email] of [["laptop", ownerEmail], ["tablet", ownerEmail], ["other", otherEmail]] as const) {
        const issued = registry.issue({ label: `Fixture ${key}`, email, scopes: ["client", "admin"] });
        identities[key] = { token: issued.token, id: issued.session.id };
      }
      registry.close();
      const markers = join(dataDir, "notebook-marker-replies.json");
      writeFileSync(markers, JSON.stringify({ "fixture:math": mathText, "fixture:latin": latinText, "Please check my handwritten work": feedback }));
      Object.assign(fixtureEnv, { FAKE_CLAUDE_MARKER_REPLIES: markers });
    });
    const active = fixture;
    const api = async (method: string, path: string, body?: unknown, identity = identities.laptop!, mime = "application/json") => {
      const response = await fetch(`${active.info.url}${path}`, {
        method, headers: { authorization: `Bearer ${identity.token}`, origin: active.info.url, "content-type": mime },
        ...(body === undefined ? {} : { body: mime === "image/png" ? body as Uint8Array : JSON.stringify(body) }),
      });
      return { status: response.status, body: await response.json() as any };
    };
    const createBot = async (name: string, marker: string) => {
      const made = await api("POST", "/api/bots", { name, modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
      expect(made.status).toBe(201);
      const bot = made.body.bot as Bot;
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: marker, threadId: bot.threadId, sendId: randomUUID() })).status).toBe(202);
      return bot;
    };
    const lines = async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=100`)).body.messages as Message[];
    const starter = (await api("GET", "/api/bots?messages=0")).body.bots.find((bot: { name: string }) => bot.name === FIXTURE_STARTER_BOT_NAME) as Bot;
    expect(starter).toBeTruthy();
    expect((await api("PATCH", `/api/bots/${starter.id}`, { welcomed: true })).status).toBe(200);
    const math = await createBot("Fixture Math", "fixture:math");
    const latin = await createBot("Fixture Latin", "fixture:latin");
    await expect.poll(async () => (await lines(math.threadId)).some((line) => line.text === mathText), { timeout: 30000 }).toBe(true);
    await expect.poll(async () => (await lines(latin.threadId)).some((line) => line.text === latinText), { timeout: 30000 }).toBe(true);
    const exercise = (await lines(math.threadId)).find((line) => line.text === mathText)!;
    const latinBefore = await lines(latin.threadId);
    const descriptor = await (await fetch(`${active.info.url}/.well-known/openmausbot/environment`)).json() as { environmentId: string };
    const cookie = sessionCookieName(Number(new URL(active.info.url).port), descriptor.environmentId);
    preview = await mountPreview(active, { entry: "/scripts/testing/threads-preview.tsx", route: "/__threads.html", title: "Notebook reliability fixture", logLevel: "warn" });
    const origin = new URL(preview.previewUrl).origin;
    const tools = await ensureUiBrowser(process.env);
    const baseEnv = { home: active.info.dataDir, chrome: tools.chrome };
    const makeBrowser = (name: string) => {
      const env = { ...sessionEnv({ ...baseEnv, session: `omb-notebook-${name}-${process.pid}` }), AGENT_BROWSER_SOCKET_DIR: sockets };
      return (...args: string[]) => agentBrowser(tools.binary, env, args, 120000);
    };
    laptop = makeBrowser("laptop"); tablet = makeBrowser("tablet");
    const lap = laptop, tab = tablet;
    const evaluate = async <T>(browser: typeof lap, code: string): Promise<T> => (await browser("eval", code)).result as T;
    const waitFor = async (browser: typeof lap, expression: string, timeout = 30000) => {
      await expect.poll(() => evaluate<boolean>(browser, `Boolean(${expression})`), { timeout, interval: 300 }).toBe(true);
    };
    const signIn = async (browser: typeof lap, identity: Identity) => {
      await browser("cookies", "set", cookie, identity.token, "--url", origin);
    };
    await lap("set", "viewport", "1280", "900");
    await tab("set", "viewport", "768", "1024");
    await lap("open", preview.previewUrl);
    await signIn(lap, identities.laptop!);
    await lap("open", preview.previewUrl);
    await tab("open", `${origin}/pair`);
    await signIn(tab, identities.tablet!);

    await waitFor(lap, `document.querySelector('[data-sidebar-bot-row="${math.id}"]')`);
    await lap("click", `[data-sidebar-bot-row="${math.id}"]`);
    await waitFor(lap, `document.querySelector('[data-mid="${exercise.id}"]')`);
    await lap("hover", `[data-mid="${exercise.id}"] [data-chat-bubble]`);
    await lap("click", `[data-mid="${exercise.id}"] [aria-label="Message actions"]`);
    await waitFor(lap, `[...document.querySelectorAll('[role="menuitem"]')].some(x => x.textContent.trim() === 'Solve on iPad')`);
    await lap("find", "role", "menuitem", "click", "--name", "Solve on iPad");
    await waitFor(lap, `document.querySelector('#notebook-link')?.value.includes('#invite=')`);
    const invitation = await evaluate<string>(lap, `document.querySelector('#notebook-link').value`);
    await tab("open", invitation);
    await waitFor(tab, `document.body.textContent.includes(${JSON.stringify(mathText)}) && document.querySelector('svg[aria-label^="Writing page"]')`);
    const sessionId = await evaluate<string>(tab, `sessionStorage.getItem('omb.notebook.session')`);
    expect(sessionId).toBeTruthy();
    await lap("find", "role", "button", "click", "--name", "Close");
    await waitFor(lap, `document.querySelector('[data-sidebar-bot-row="${latin.id}"]')`);
    await lap("click", `[data-sidebar-bot-row="${latin.id}"]`);
    await waitFor(lap, `document.body.textContent.includes(${JSON.stringify(latinText)})`);

    const draw = async (x: number) => {
      expect(await evaluate(tab, `(() => {
        const svg = document.querySelector('svg[aria-label^="Writing page"]');
        const rect = svg.getBoundingClientRect(); svg.setPointerCapture = () => {};
        const p = { bubbles: true, pointerId: ${x}, pointerType: 'pen', button: 0, clientX: rect.left + ${x}, clientY: rect.top + 100 };
        svg.dispatchEvent(new PointerEvent('pointerdown', p)); svg.dispatchEvent(new PointerEvent('pointerup', p)); return true;
      })()`)).toBe(true);
    };
    await draw(100);
    await waitFor(tab, `document.querySelectorAll('svg circle').length === 1`);
    await evaluate(tab, `(() => {
      const original = window.fetch.bind(window); let dropped = false;
      window.fetch = async (input, init) => {
        const response = await original(input, init);
        if (!dropped && String(input).includes('/attempts/') && init?.method === 'POST') {
          dropped = true; const bytes = new Uint8Array(init.body); let binary = '';
          for (const byte of bytes) binary += String.fromCharCode(byte);
          sessionStorage.setItem('fixture-attempt', JSON.stringify({ url: String(input), png: btoa(binary), status: response.status }));
          throw new TypeError('Fixture dropped acknowledgement');
        }
        return response;
      }; return true;
    })()`);
    await evaluate(tab, `(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Check my work'); b.click(); b.click(); return true; })()`);
    await waitFor(tab, `document.body.textContent.includes('Could not send your work')`, 60000);
    const captured = JSON.parse(await evaluate<string>(tab, `sessionStorage.getItem('fixture-attempt')`)) as { url: string; png: string; status: number };
    expect(captured.status).toBe(202);
    const attemptId = captured.url.split("/").at(-1)!;
    await expect.poll(async () => (await lines(math.threadId)).filter((line) => line.sendId === attemptId).length, { timeout: 30000 }).toBe(1);
    const first = (await lines(math.threadId)).find((line) => line.sendId === attemptId)!;
    expect(first.replyToId).toBe(exercise.id);
    await expect.poll(() => { try { return readFileSync(active.fixtureDumpPath, "utf8"); } catch { return ""; } }, { timeout: 30000 }).toContain(captured.png);
    expect(readFileSync(active.fixtureDumpPath, "utf8")).toContain(mathText);
    expect(await lines(latin.threadId)).toEqual(latinBefore);
    expect(await evaluate<boolean>(lap, `document.body.textContent.includes(${JSON.stringify(latinText)})`)).toBe(true);

    await tab("open", `${origin}/notebook`);
    await waitFor(tab, `document.body.textContent.includes('ready to retry')`);
    await waitFor(tab, `document.querySelectorAll('svg circle').length === 1`);
    await tab("find", "role", "button", "click", "--name", "Retry sending");
    await waitFor(tab, `document.body.textContent.includes('Your work was sent')`, 60000);
    expect((await lines(math.threadId)).filter((line) => line.sendId === attemptId)).toHaveLength(1);
    await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).body.bots.find((bot: Bot) => bot.id === math.id)?.busy, { timeout: 30000 }).toBe(false);
    await expect.poll(async () => (await lines(math.threadId)).some((line) => line.text === feedback), { timeout: 30000 }).toBe(true);
    await draw(200);
    await waitFor(tab, `document.querySelectorAll('svg circle').length === 2`);
    await tab("find", "role", "button", "click", "--name", "Check my work");
    await expect.poll(async () => (await lines(math.threadId)).filter((line) => line.replyToId === exercise.id && line.role === "user").length, { timeout: 30000 }).toBe(2);
    await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).body.bots.find((bot: Bot) => bot.id === math.id)?.busy, { timeout: 30000 }).toBe(false);
    const attempts = (await lines(math.threadId)).filter((line) => line.replyToId === exercise.id && line.role === "user");
    expect(attempts[0]!.sendId).not.toBe(attempts[1]!.sendId);
    expect(await lines(latin.threadId)).toEqual(latinBefore);
    await lap("click", `[data-sidebar-bot-row="${math.id}"]`);
    await waitFor(lap, `document.querySelector('[data-mid="${attempts[0]!.id}"]') && document.querySelector('[data-mid="${attempts[1]!.id}"]')`);
    await waitFor(lap, `[...document.querySelectorAll('[data-mid="${attempts[0]!.id}"] img')].some(image => image.complete && image.naturalWidth > 0)`, 30000);
    await waitFor(lap, `document.body.textContent.includes(${JSON.stringify(feedback)})`);

    expect((await api("GET", `/api/notebook/sessions/${sessionId}`, undefined, identities.other)).status).toBe(404);
    expect((await api("POST", "/api/notebook/sessions/redeem", { invitation: "invalid-fixture-invitation" }, identities.other)).status).toBe(404);
    const ownerInvite = await api("POST", "/api/notebook/sessions", { botId: math.id, threadId: math.threadId, messageId: exercise.id });
    expect(ownerInvite.status).toBe(200);
    expect((await api("POST", "/api/notebook/sessions/redeem", { invitation: ownerInvite.body.invitation }, identities.other)).status).toBe(404);
    const otherInvite = await api("POST", "/api/notebook/sessions", { botId: math.id, threadId: math.threadId, messageId: exercise.id }, identities.other);
    expect(otherInvite.status).toBe(200);
    await signIn(tab, identities.other!);
    await tab("open", `${origin}/notebook#invite=invalid-fixture-invitation`);
    await waitFor(tab, `document.body.textContent.includes('This notebook link has expired')`);
    expect(await evaluate<boolean>(tab, `Boolean(document.querySelector('svg[aria-label^="Writing page"]'))`)).toBe(false);
    await tab("open", `${origin}/notebook#invite=${encodeURIComponent(otherInvite.body.invitation)}`);
    await waitFor(tab, `document.body.textContent.includes(${JSON.stringify(mathText)}) && document.querySelector('svg[aria-label^="Writing page"]')`);
    expect(await evaluate<number>(tab, `document.querySelectorAll('svg circle').length`)).toBe(0);
    await draw(300);
    await waitFor(tab, `document.querySelectorAll('svg circle').length === 1`);
    await signIn(tab, identities.tablet!);
    await tab("open", `${origin}/notebook#invite=${encodeURIComponent(ownerInvite.body.invitation)}`);
    await waitFor(tab, `document.body.textContent.includes(${JSON.stringify(mathText)}) && document.querySelectorAll('svg circle').length === 2`);
    const renewedSession = await evaluate<string>(tab, `sessionStorage.getItem('omb.notebook.session')`);
    expect((await api("DELETE", `/api/notebook/sessions/${renewedSession}`)).status).toBe(200);
    await waitFor(tab, `document.body.textContent.includes('This notebook link has expired')`, 15000);
    expect((await api("GET", `/api/notebook/sessions/${renewedSession}`, undefined, identities.tablet)).status).toBe(404);
    expect((await api("POST", `/api/notebook/sessions/${renewedSession}/attempts/${randomUUID()}`, new Uint8Array(Buffer.from(captured.png, "base64")), identities.tablet, "image/png")).status).toBe(404);
    expect((await lines(math.threadId)).filter((line) => line.replyToId === exercise.id && line.role === "user")).toHaveLength(2);
    expect(await lines(latin.threadId)).toEqual(latinBefore);

    const controlEnv = { ...process.env, OPENMAUSBOT_TOKEN: identities.laptop!.token };
    const waited = await runControlOmb(["wait", "--bot", math.id, "--timeout", "30", "--url", active.info.url], { env: controlEnv });
    const messages = await runControlOmb(["messages", "--bot", math.id, "--limit", "30", "--url", active.info.url], { env: controlEnv });
    const evidenceDir = process.env.OMB_NOTEBOOK_EVIDENCE_DIR || join(REPO_ROOT, ".omb-scratch", "verification-evidence", "notebook-reliability");
    mkdirSync(evidenceDir, { recursive: true });
    await lap("screenshot", join(evidenceDir, "math-conversation.png"));
    const evidencePath = join(evidenceDir, "result.json");
    writeFileSync(evidencePath, JSON.stringify({ fixture: { url: active.info.url, logPath: active.info.logPath }, math: { threadId: math.threadId, exerciseId: exercise.id, attempts: attempts.map(({ id, sendId, replyToId }) => ({ id, sendId, replyToId })) }, latin: { threadId: latin.threadId, unchanged: true }, checks: ["two signed-in members", "selected exercise", "laptop thread switch", "dropped acknowledgement after 202", "duplicate tap", "reload and retry", "corrected attempt", "PNG delivered to fake engine", "wrong member", "invalid invitation", "draft isolation", "session revocation"], waited, messages }, null, 2));
    console.info(JSON.stringify({ notebookEvidence: evidencePath, fixtureLog: active.info.logPath }));
  } finally {
    await laptop?.("close").catch(() => {});
    await tablet?.("close").catch(() => {});
    await preview?.close();
    await fixture?.close();
    await removeTempDir(sockets);
  }
}, 360000);
