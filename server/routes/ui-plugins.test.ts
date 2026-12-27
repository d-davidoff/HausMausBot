import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { AppConfig } from "../config.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createPluginConnectorGateway } from "../ui-plugins/connector-gateway.ts";
import { UiPluginRegistry } from "../ui-plugins/registry.ts";
import { openSharedPluginState } from "../ui-plugins/shared-state.ts";
import { openPluginStateStore } from "../ui-plugins/state-store.ts";
import { createUiPluginsRoutes } from "./ui-plugins.ts";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function mcpReply(id: unknown, slug: string, response: Record<string, unknown>) {
  const text = JSON.stringify({
    successful: true,
    data: { results: [{ tool_slug: slug, response }] },
    error: null,
  });
  return {
    status: 200,
    bytes: new TextEncoder().encode(JSON.stringify({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }] } })),
  };
}

const ownerAuth: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] };
const serviceAuth: RequestAuth = { kind: "loopback", trust: "service", scopes: ["admin", "client"] };

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function createHarness(options: {
  plugins?: Array<{
    id: string;
    uses: string[];
    html?: string;
    requires?: { apps?: string[] };
    connectorTools?: Record<string, string[]>;
  }>;
  relayResponse?: Record<string, unknown>;
  accessibleBots?: string[];
} = {}) {
  const sourceRoot = makeTempDir("omb-plugin-src-");
  const installRoot = makeTempDir("omb-plugin-inst-");

  for (const spec of options.plugins ?? [
    {
      id: "notion",
      uses: ["state", "connector:notion"],
      requires: { apps: ["notion"] },
      html: "<!doctype html><html><body><div id='root'>Notion</div></body></html>",
    },
    {
      id: "unbuilt",
      uses: ["state"],
    },
  ]) {
    const dir = join(sourceRoot, spec.id);
    mkdirSync(join(dir, "dist"), { recursive: true });
    writeFileSync(
      join(dir, "manifest.json"),
      JSON.stringify({
        v: 1,
        id: spec.id,
        version: "0.1.0",
        name: spec.id === "notion" ? "Notion" : "Unbuilt",
        description: "Test plugin",
        entry: "dist/index.html",
        ...(spec.requires ? { requires: spec.requires } : {}),
        uses: spec.uses,
        ...(spec.connectorTools ? { connectorTools: spec.connectorTools } : {}),
      }),
    );
    if (spec.html) {
      writeFileSync(join(dir, "dist", "index.html"), spec.html);
    }
  }

  const registry = new UiPluginRegistry({ sourceRoot, installRoot });
  const stateStore = openPluginStateStore(":memory:");
  const connectorCalls: Array<{ account?: string; tool: string; args: Record<string, unknown> }> = [];
  const connector = createPluginConnectorGateway({
    getCfg: () => ({}) as AppConfig,
    configured: () => true,
    inventory: async () => ({
      complete: true,
      services: {
        notion: {
          connected: true,
          pending: false,
          status: "ACTIVE",
          accounts: [{ id: "acc-notion-1", alias: "Family Notion", status: "ACTIVE" }],
        },
        gmail: {
          connected: true,
          pending: false,
          status: "ACTIVE",
          accounts: [{ id: "acc-gmail-1", alias: "Gmail", status: "ACTIVE" }],
        },
      },
    }),
    relay: async (_cfg, payload) => {
      const frame = payload as {
        method: string;
        id: unknown;
        params?: { arguments?: { tools?: Array<{ account?: string; tool_slug: string; arguments: Record<string, unknown> }> } };
      };
      if (frame.method === "initialize") {
        return {
          status: 200,
          bytes: new TextEncoder().encode(JSON.stringify({ jsonrpc: "2.0", id: frame.id, result: {} })),
          transportSessionId: "plug-session-1",
        };
      }
      if (frame.method === "notifications/initialized") {
        return { status: 200, bytes: new Uint8Array() };
      }
      const tool = frame.params!.arguments!.tools![0]!;
      connectorCalls.push({ account: tool.account, tool: tool.tool_slug, args: tool.arguments });
      return mcpReply(
        frame.id,
        tool.tool_slug,
        options.relayResponse ?? { successful: true, data: { results: [{ id: "p1" }] }, error: null },
      );
    },
  });

  const handler = createUiPluginsRoutes({
    registry,
    stateStore,
    sharedState: openSharedPluginState(),
    connector,
    canAccessBot: (_auth, botId) => (options.accessibleBots ?? ["bot-1"]).includes(botId),
  });

  const call = async (method: string, fullPath: string, body?: unknown, auth: RequestAuth = ownerAuth) => {
    let statusCode = 0;
    let payload: unknown;
    const headers: Record<string, string> = {};
    const url = new URL(`http://127.0.0.1${fullPath}`);
    await handler({
      req: {} as never,
      res: { setHeader: (k: string, v: string) => { headers[k] = v; } } as never,
      path: url.pathname,
      method,
      url,
      auth,
      readBody: async () => body ?? {},
      json: (_res: unknown, status: number, data: unknown) => {
        statusCode = status;
        payload = data;
      },
    } as never);
    return { status: statusCode, body: payload as Record<string, unknown>, headers };
  };

  return { call, connectorCalls, registry, sourceRoot };
}

describe("ui plugins routes", () => {
  it("shares versioned state across accounts and bots, scoped to each plugin", async () => {
    const { call } = createHarness({ plugins: [
      { id: "home-exercise", uses: ["state", "shared-state"], html: "exercise" },
      { id: "other", uses: ["shared-state"], html: "other" },
      { id: "denied", uses: ["state"], html: "denied" },
    ], accessibleBots: ["bot-1", "bot-2"] });
    for (const id of ["home-exercise", "other", "denied"]) await call("POST", `/api/ui-plugins/${id}/install`);
    const path = "/api/bots/bot-1/ui-plugins/home-exercise/rpc";
    const request = (params: object) => ({ method: "mausbot/shared-state/request", params });
    expect(await call("POST", path, request({ action: "compare-and-set", key: "challenge:1", version: 0, value: { count: 1 } }))).toMatchObject({ status: 200 });
    const anotherUser = { kind: "session", scopes: ["client"], session: { userId: "someone-else" } } as unknown as RequestAuth;
    expect(await call("POST", "/api/bots/bot-2/ui-plugins/home-exercise/rpc", request({ action: "get", key: "challenge:1" }), anotherUser)).toMatchObject({ status: 200, body: { value: { count: 1 }, version: 1 } });
    expect(await call("POST", path, request({ action: "compare-and-set", key: "challenge:1", version: 0, value: { count: 2 } }))).toMatchObject({ status: 409 });
    expect(await call("POST", path, request({ action: "delete", key: "challenge:1" }))).toMatchObject({ status: 200 });
    expect(await call("POST", path, request({ action: "get", key: "challenge:1" }))).toMatchObject({ status: 200, body: { version: 0 } });
    expect(await call("POST", "/api/bots/bot-1/ui-plugins/other/rpc", request({ action: "list" }))).toMatchObject({ status: 200, body: { entries: [] } });
    expect(await call("POST", "/api/bots/bot-1/ui-plugins/denied/rpc", request({ action: "list" }))).toMatchObject({ status: 403 });
    expect(await call("POST", "/api/bots/bot-3/ui-plugins/home-exercise/rpc", request({ action: "list" }))).toMatchObject({ status: 403 });
    expect(await call("POST", path, request({ action: "list" }), serviceAuth)).toMatchObject({ status: 403 });
  });
  it("keeps saved exercise videos scoped to a user and bot and restricts inspection", async () => {
    const { call } = createHarness({ plugins: [
      { id: "home-exercise", uses: ["state"], html: "exercise" },
      { id: "other", uses: [], html: "other" },
    ] });
    await call("POST", "/api/ui-plugins/home-exercise/install");
    await call("POST", "/api/ui-plugins/other/install");
    const path = "/api/bots/bot-1/ui-plugins/home-exercise/rpc";
    const value = { url: "https://www.instagram.com/reel/custom/", title: "Stretch" };
    expect(await call("POST", path, { method: "mausbot/state/set", params: { key: "video:custom", value } })).toMatchObject({ status: 200 });
    expect(await call("POST", path, { method: "mausbot/state/get", params: { key: "video:custom" } })).toMatchObject({ status: 200, body: { value } });
    const anotherUser = { kind: "session", scopes: ["client"], session: { userId: "someone-else" } } as unknown as RequestAuth;
    expect(await call("POST", path, { method: "mausbot/state/get", params: { key: "video:custom" } }, anotherUser)).toMatchObject({ status: 200, body: {} });
    expect(await call("POST", path, { method: "mausbot/plugin-state/list", params: { prefix: "video:" } })).toMatchObject({ status: 200, body: { entries: [{ key: "video:custom", value }] } });
  });
  it("keeps the installed bundle until the available version is installed", async () => {
    const { call, sourceRoot } = createHarness({ plugins: [{ id: "home-exercise", uses: [], html: "old bundle" }] });
    await call("POST", "/api/ui-plugins/home-exercise/install");
    const dir = join(sourceRoot, "home-exercise");
    writeFileSync(join(dir, "manifest.json"), JSON.stringify({ v: 1, id: "home-exercise", version: "0.2.0", name: "Home Exercise", description: "Test plugin", entry: "dist/index.html", uses: [] }));
    writeFileSync(join(dir, "dist", "index.html"), "new bundle");
    const catalog = await call("GET", "/api/ui-plugins");
    expect(catalog.body.plugins).toMatchObject([{ id: "home-exercise", version: "0.2.0", installedVersion: "0.1.0" }]);
    expect((await call("GET", "/api/ui-plugins/home-exercise/document?botId=bot-1")).body.srcdoc).toContain("old bundle");
    await call("POST", "/api/ui-plugins/home-exercise/install");
    expect((await call("GET", "/api/ui-plugins/home-exercise/document?botId=bot-1")).body.srcdoc).toContain("new bundle");
  });
  it.skipIf(process.platform === "win32")("refuses a plugin entry that links outside its directory", async () => {
    const { call, sourceRoot } = createHarness();
    const entry = join(sourceRoot, "notion", "dist", "index.html");
    const outside = join(sourceRoot, "notion-outside.html");
    writeFileSync(outside, "private");
    rmSync(entry);
    symlinkSync(outside, entry);
    expect(await call("POST", "/api/ui-plugins/notion/install")).toMatchObject({ status: 409, body: { code: "plugin_not_built" } });
  });

  it("lists catalog, lazily installs built plugins, builds sandboxed AppDocument, and uninstalls", async () => {
    const { call } = createHarness();

    const before = await call("GET", "/api/ui-plugins");
    expect(before.status).toBe(200);
    expect(before.body.plugins).toMatchObject([
      { id: "notion", installed: false },
      { id: "unbuilt", installed: false },
    ]);

    expect(await call("GET", "/api/ui-plugins/notion/document?botId=bot-1")).toMatchObject({
      status: 404,
      body: { code: "plugin_not_installed" },
    });

    expect(await call("POST", "/api/ui-plugins/unbuilt/install")).toMatchObject({
      status: 409,
      body: { code: "plugin_not_built" },
    });

    const installed = await call("POST", "/api/ui-plugins/notion/install");
    expect(installed).toMatchObject({
      status: 200,
      body: { plugin: { id: "notion", installed: true, installedVersion: "0.1.0" } },
    });

    const docRes = await call("GET", "/api/ui-plugins/notion/document?botId=bot-1");
    expect(docRes.status).toBe(200);
    expect(docRes.body).toMatchObject({
      v: 1,
      messageId: "plugin:notion",
      can: { state: true, pluginConnectors: ["notion"], openLinks: true, message: false },
    });
    expect(String(docRes.body.srcdoc)).toContain('Object.defineProperty(window, "mausbot"');
    expect(String(docRes.body.srcdoc)).toContain("Notion");

    expect(await call("GET", "/api/ui-plugins/notion/document?botId=bot-2")).toMatchObject({ status: 403 });

    expect(await call("DELETE", "/api/ui-plugins/notion")).toMatchObject({ status: 200, body: { ok: true } });
    expect(await call("GET", "/api/ui-plugins/notion/document?botId=bot-1")).toMatchObject({ status: 404 });
  });

  it("enforces state capability, scopes state per bot/plugin, and enforces connector grants + tool prefixes", async () => {
    const { call, connectorCalls } = createHarness({
      plugins: [
        {
          id: "notion",
          uses: ["state", "connector:notion"],
          html: "<html><body>Notion</body></html>",
        },
        {
          id: "readonly",
          uses: [],
          html: "<html><body>Readonly</body></html>",
        },
      ],
    });

    await call("POST", "/api/ui-plugins/notion/install");
    await call("POST", "/api/ui-plugins/readonly/install");

    expect(await call("POST", "/api/bots/bot-1/ui-plugins/readonly/rpc", {
      method: "mausbot/state/set",
      params: { key: "k", value: "v" },
    })).toMatchObject({ status: 409 });

    expect(await call("POST", "/api/bots/bot-1/ui-plugins/notion/rpc", {
      method: "mausbot/state/set",
      params: { key: "pageId", value: "1234" },
    })).toMatchObject({ status: 200 });
    expect(await call("POST", "/api/bots/bot-1/ui-plugins/notion/rpc", {
      method: "mausbot/state/get",
      params: { key: "pageId" },
    })).toMatchObject({ status: 200, body: { value: "1234" } });
    expect(await call("POST", "/api/bots/bot-1/ui-plugins/notion/rpc", {
      method: "mausbot/state/keys",
    })).toMatchObject({ status: 200, body: { keys: ["pageId"] } });

    expect(await call("POST", "/api/bots/bot-1/ui-plugins/notion/rpc", {
      method: "mausbot/connector/call",
      params: { app: "gmail", tool: "GMAIL_FETCH_EMAILS", arguments: {} },
    })).toMatchObject({ status: 409 });

    expect(await call("POST", "/api/bots/bot-1/ui-plugins/notion/rpc", {
      method: "mausbot/connector/call",
      params: { app: "notion", tool: "GMAIL_FETCH_EMAILS", arguments: {} },
    })).toMatchObject({ status: 403 });

    expect(await call("POST", "/api/bots/bot-1/ui-plugins/notion/rpc", {
      method: "mausbot/connector/call",
      params: { app: "notion", tool: "COMPOSIO_SEARCH_TOOLS", arguments: {} },
    })).toMatchObject({ status: 403 });

    expect(await call("POST", "/api/bots/bot-1/ui-plugins/notion/rpc", {
      method: "mausbot/connector/accounts",
      params: { app: "notion" },
    })).toMatchObject({
      status: 200,
      body: {
        app: "notion",
        connected: true,
        accountId: "acc-notion-1",
        accounts: [{ id: "acc-notion-1", label: "Family Notion", status: "ACTIVE" }],
      },
    });

    expect(await call("POST", "/api/bots/bot-1/ui-plugins/notion/rpc", {
      method: "mausbot/connector/call",
      params: { app: "notion", tool: "NOTION_SEARCH_NOTION_PAGE", arguments: { page_size: 5 } },
    })).toMatchObject({
      status: 200,
      body: { app: "notion", accountId: "acc-notion-1", data: { results: [{ id: "p1" }] } },
    });
    expect(connectorCalls).toEqual([
      { account: "acc-notion-1", tool: "NOTION_SEARCH_NOTION_PAGE", args: { page_size: 5 } },
    ]);

    expect(await call("GET", "/api/ui-plugins", undefined, serviceAuth)).toMatchObject({ status: 403 });
  });

  it("only calls tools declared by a plugin with a tool allowlist", async () => {
    const { call, connectorCalls } = createHarness({ plugins: [{
      id: "notion", uses: ["connector:notion"], html: "<html></html>",
      connectorTools: { notion: ["NOTION_SEARCH_NOTION_PAGE"] },
    }] });
    await call("POST", "/api/ui-plugins/notion/install");
    expect(await call("POST", "/api/bots/bot-1/ui-plugins/notion/rpc", {
      method: "mausbot/connector/call",
      params: { app: "notion", tool: "NOTION_SEARCH_NOTION_PAGE", accountId: "acc-notion-1" },
    })).toMatchObject({ status: 200 });
    expect(await call("POST", "/api/bots/bot-1/ui-plugins/notion/rpc", {
      method: "mausbot/connector/call",
      params: { app: "notion", tool: "NOTION_DELETE_PAGE" },
    })).toMatchObject({ status: 403 });
    expect(connectorCalls).toHaveLength(1);
  });

  it("surfaces response_too_large when Composio returns data_preview", async () => {
    const { call } = createHarness({
      relayResponse: { successful: true, data_preview: "truncated" },
    });
    await call("POST", "/api/ui-plugins/notion/install");

    expect(await call("POST", "/api/bots/bot-1/ui-plugins/notion/rpc", {
      method: "mausbot/connector/call",
      params: { app: "notion", tool: "NOTION_SEARCH_NOTION_PAGE", arguments: { page_size: 25 } },
    })).toMatchObject({
      status: 503,
      body: { error: { data: { code: "response_too_large" } } },
    });
  });
});
