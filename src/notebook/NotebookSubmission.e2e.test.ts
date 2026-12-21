// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { crc32, deflateSync } from "node:zlib";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { fetch as nativeFetch } from "undici";
import { draftKey } from "./drawing";
import { NotebookSubmission } from "./NotebookSubmission";

vi.mock("@/lib/i18n", async () => {
  const { default: en } = await import("../locales/en.json");
  return { t: (key: keyof typeof en) => en[key] ?? key };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let fixture: { url: string };
let launcher: ChildProcessWithoutNullStreams;
const request = async (method: string, path: string, body?: unknown, cookie?: string) => {
  const response = await nativeFetch(`${fixture.url}${path}`, { method, headers: { "content-type": "application/json", origin: fixture.url, "sec-fetch-site": "same-origin", ...(cookie ? { cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, cookie: response.headers.get("set-cookie")?.split(";")[0] ?? "", body: await response.json() as any };
};
function png() {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4), name = Buffer.from(type), crc = Buffer.alloc(4);
    length.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
    return Buffer.concat([length, name, data, crc]);
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(1, 0); header.writeUInt32BE(1, 4); header[8] = 8; header[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.from([0, 0, 0, 0, 255]))), chunk("IEND", Buffer.alloc(0))]);
}
beforeAll(async () => {
  launcher = spawn(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", 'import { launchVerificationServer } from "./scripts/control-omb.ts"; const fixture = await launchVerificationServer(); console.log(JSON.stringify(fixture.info)); process.on("SIGTERM", () => { void fixture.close().then(() => process.exit(0)); });'], { cwd: process.cwd(), stdio: "pipe" });
  fixture = await new Promise((resolve, reject) => {
    let output = "", errors = "";
    launcher.stdout.on("data", (chunk: Buffer) => { output += chunk.toString(); if (output.includes("\n")) { try { resolve(JSON.parse(output)); } catch (error) { reject(error); } } });
    launcher.stderr.on("data", (chunk: Buffer) => { errors += chunk.toString(); });
    launcher.once("exit", (code) => reject(new Error(`Fixture exited ${code}: ${errors}`)));
  });
}, 60000);
afterAll(async () => {
  vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear();
  if (launcher && launcher.exitCode === null) await new Promise<void>((resolve) => { launcher.once("exit", () => resolve()); launcher.kill("SIGTERM"); });
}, 30000);

it("sends the notebook button's image to the selected exercise in an isolated conversation", async () => {
  const pairing = await request("POST", "/api/auth/pairing", { label: "Fixture tablet", scopes: ["client", "admin"] });
  const paired = await request("POST", "/api/auth/pair", { code: pairing.body.code, label: "Fixture tablet", cookie: true });
  const bot = await request("POST", "/api/bots", { name: "Fixture tutor", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
  const botId = bot.body.bot.id, threadId = bot.body.bot.threadId;
  const messages = await request("GET", `/api/threads/${threadId}/messages?limit=100`);
  const exercise = messages.body.messages.find((message: any) => message.role === "bot" && message.kind === "text");
  const invitation = await request("POST", "/api/notebook/sessions", { botId, threadId, messageId: exercise.id });
  const redeemed = await request("POST", "/api/notebook/sessions/redeem", { invitation: invitation.body.invitation }, paired.cookie);
  expect(redeemed.status).toBe(200);
  const notebook = redeemed.body;
  const exerciseId = JSON.stringify([botId, threadId, exercise.id]);
  localStorage.setItem(draftKey(notebook.memberId, exerciseId), JSON.stringify([[{ x: 10, y: 20 }]]));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect() {}, fillText() {}, measureText: (text: string) => ({ width: text.length * 20 }), beginPath() {}, arc() {}, fill() {} } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => callback(new Blob([png()], { type: "image/png" })));
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => nativeFetch(`${fixture.url}${path}`, { method: init?.method, body: init?.body as Uint8Array, headers: { "content-type": "image/png", origin: fixture.url, "sec-fetch-site": "same-origin", cookie: paired.cookie } }));
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  await act(async () => { root.render(createElement(NotebookSubmission, { notebook })); });
  const send = Array.from(host.querySelectorAll("button")).find((button) => button.textContent === "Check my work")!;
  await act(async () => { send.click(); await new Promise((resolve) => setTimeout(resolve, 100)); });
  await vi.waitFor(async () => {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(host.textContent).toContain("Your work was sent");
  }, { timeout: 15000 });
  const transcript = await request("GET", `/api/threads/${threadId}/messages?limit=100`);
  const attempts = transcript.body.messages.filter((message: any) => message.replyToId === exercise.id && message.text?.includes("handwritten work"));
  expect(attempts).toHaveLength(1);
  await expect.poll(async () => {
    const updated = await request("GET", `/api/threads/${threadId}/messages?limit=100`);
    return updated.body.messages.filter((message: any) => message.role === "bot" && message.kind === "text").length;
  }, { timeout: 15000 }).toBeGreaterThan(1);
  expect(send.disabled).toBe(true);
  await act(async () => { root.unmount(); }); host.remove();
}, 60000);
