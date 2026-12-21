import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { launchVerificationServer, type VerificationServer } from "../scripts/control-omb.ts";

function png(red: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4), name = Buffer.from(type), crc = Buffer.alloc(4);
    length.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
    return Buffer.concat([length, name, data, crc]);
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(1, 0); header.writeUInt32BE(1, 4); header[8] = 8; header[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.from([0, red, 30, 60, 255]))), chunk("IEND", Buffer.alloc(0))]);
}

describe("notebook handoff through an isolated server", () => {
  let fixture: VerificationServer;
  const request = async (method: string, path: string, body?: unknown, cookie?: string) => {
    const response = await fetch(`${fixture.info.url}${path}`, {
      method,
      headers: { "content-type": "application/json", origin: fixture.info.url, "sec-fetch-site": "same-origin", ...(cookie ? { cookie } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, cookie: response.headers.get("set-cookie")?.split(";")[0] ?? "", body: await response.json() as any };
  };
  beforeAll(async () => { fixture = await launchVerificationServer(); }, 60000);
  afterAll(async () => { if (fixture) await fixture.close(); }, 30000);

  it("keeps an exercise attached to a paired owner device across thread changes and revocation", async () => {
    const pairing = await request("POST", "/api/auth/pairing", { label: "Fixture tablet", scopes: ["client", "admin"] });
    expect(pairing.status).toBe(200);
    const paired = await request("POST", "/api/auth/pair", { code: pairing.body.code, label: "Fixture tablet", cookie: true });
    expect(paired.status).toBe(200);
    expect(paired.cookie).toBeTruthy();
    const bot = await request("POST", "/api/bots", { name: "Notebook fixture", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
    expect(bot.status).toBe(201);
    const botId = bot.body.bot.id, math = bot.body.bot.threadId;
    const messages = await request("GET", `/api/threads/${math}/messages?limit=100`);
    const exercise = messages.body.messages.find((message: any) => message.role === "bot" && message.kind === "text");
    expect(exercise).toBeTruthy();
    const invite = await request("POST", "/api/notebook/sessions", { botId, threadId: math, messageId: exercise.id });
    expect(invite.status).toBe(200);
    const latin = await request("POST", `/api/bots/${botId}/tasks`, { title: "Latin" });
    expect(latin.status).toBe(201);
    expect(latin.body.task.threadId).not.toBe(math);
    const opened = await request("POST", "/api/notebook/sessions/redeem", { invitation: invite.body.invitation }, paired.cookie);
    expect(opened.status).toBe(200);
    expect(opened.body.exercise).toMatchObject({ botId, threadId: math, messageId: exercise.id });
    expect(opened.body.memberId).toBeTruthy();
    expect((await request("POST", "/api/notebook/sessions/redeem", { invitation: invite.body.invitation }, paired.cookie)).status).toBe(404);
    const inspected = await request("GET", `/api/notebook/sessions/${invite.body.sessionId}`, undefined, paired.cookie);
    expect(inspected.status).toBe(200);
    expect(inspected.body.exercise.threadId).toBe(math);
    expect((await request("DELETE", `/api/notebook/sessions/${invite.body.sessionId}`, undefined, paired.cookie)).status).toBe(200);
    expect((await request("GET", `/api/notebook/sessions/${invite.body.sessionId}`, undefined, paired.cookie)).status).toBe(404);
  }, 60000);

  it("delivers a single handwritten image reply on retries and rejects altered attempts", async () => {
    const pairing = await request("POST", "/api/auth/pairing", { label: "Fixture writer", scopes: ["client", "admin"] });
    const paired = await request("POST", "/api/auth/pair", { code: pairing.body.code, label: "Fixture writer", cookie: true });
    const bot = await request("POST", "/api/bots", { name: "Notebook tutor", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
    const botId = bot.body.bot.id, threadId = bot.body.bot.threadId;
    const messages = await request("GET", `/api/threads/${threadId}/messages?limit=100`);
    const exercise = messages.body.messages.find((message: any) => message.role === "bot" && message.kind === "text");
    const invite = await request("POST", "/api/notebook/sessions", { botId, threadId, messageId: exercise.id });
    expect((await request("POST", "/api/notebook/sessions/redeem", { invitation: invite.body.invitation }, paired.cookie)).status).toBe(200);
    const attemptId = randomUUID(), attemptPath = `/api/notebook/sessions/${invite.body.sessionId}/attempts/${attemptId}`;
    const send = async (image: Buffer, cookie = paired.cookie, mime = "image/png") => {
      const response = await fetch(`${fixture.info.url}${attemptPath}`, { method: "POST", headers: { origin: fixture.info.url, "sec-fetch-site": "same-origin", cookie, "content-type": mime }, body: new Uint8Array(image) });
      return { status: response.status, body: await response.json() as any };
    };
    expect((await send(Buffer.from("invalid"))).status).toBe(400);
    expect((await send(png(2).subarray(0, 40))).status).toBe(400);
    const corrupt = Buffer.from(png(2)); corrupt[corrupt.length - 1] = corrupt[corrupt.length - 1]! ^ 1;
    expect((await send(corrupt)).status).toBe(400);
    expect((await send(png(2), paired.cookie, "text/plain")).status).toBe(415);
    expect((await send(Buffer.alloc(10 * 1024 * 1024 + 1))).status).toBe(413);
    const limitedCode = await request("POST", "/api/auth/pairing", { label: "Limited", scopes: ["client"] });
    const limited = await request("POST", "/api/auth/pair", { code: limitedCode.body.code, label: "Limited", cookie: true });
    expect((await send(png(2), limited.cookie)).status).toBe(404);
    const [first, repeated] = await Promise.all([send(png(2)), send(png(2))]);
    expect(first.status).toBe(202); expect(repeated.status).toBe(202);
    expect(first.body.message.id).toBe(repeated.body.message.id);
    expect(first.body.message.replyToId).toBe(exercise.id);
    expect((await send(png(2))).body.message.id).toBe(first.body.message.id);
    expect((await send(png(3))).status).toBe(409);
    const transcript = await request("GET", `/api/threads/${threadId}/messages?limit=100`);
    expect(transcript.body.messages.filter((message: any) => message.sendId === attemptId)).toHaveLength(1);
    await expect.poll(() => { try { return JSON.stringify(JSON.parse(readFileSync(join(fixture.info.dataDir, "fake-claude-dump.json"), "utf8")).prompt); } catch { return ""; } }, { timeout: 15000 }).toContain("handwritten work");
    const dump = JSON.stringify(JSON.parse(readFileSync(join(fixture.info.dataDir, "fake-claude-dump.json"), "utf8")).prompt);
    expect(dump).toContain(exercise.text);
    expect(dump).toContain("image/png");
    expect(dump).toContain(png(2).toString("base64"));
    await expect.poll(async () => (await request("GET", "/api/bots?messages=30")).body.bots.find((item: any) => item.id === botId)?.busy, { timeout: 15000 }).toBe(false);
    const correctionId = randomUUID();
    const correction = await fetch(`${fixture.info.url}/api/notebook/sessions/${invite.body.sessionId}/attempts/${correctionId}`, { method: "POST", headers: { origin: fixture.info.url, "sec-fetch-site": "same-origin", cookie: paired.cookie, "content-type": "image/png" }, body: new Uint8Array(png(3)) });
    expect(correction.status).toBe(202);
    const corrected = await correction.json() as { message: { id: string; replyToId: string } };
    expect(corrected.message.id).not.toBe(first.body.message.id);
    expect(corrected.message.replyToId).toBe(exercise.id);
    expect((await request("DELETE", `/api/notebook/sessions/${invite.body.sessionId}`, undefined, paired.cookie)).status).toBe(200);
    expect((await send(png(2))).status).toBe(404);
  }, 60000);
});
