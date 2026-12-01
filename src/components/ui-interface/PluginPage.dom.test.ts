// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  connected: true,
  mountedFrames: [] as Array<{ doc: unknown; fill?: boolean; callRpc?: (m: string, p: Record<string, unknown>) => Promise<unknown> }>,
}));

vi.mock("@/lib/connected-apps", () => ({
  connectorStatusMemory: () => ({
    authoritative: true,
    services: {
      notion: {
        connected: fixture.connected,
        accounts: [],
      },
    },
  }),
  preloadConnectedApps: async () => ({
    authoritative: true,
    refused: false,
    services: {
      notion: {
        connected: fixture.connected,
        accounts: [],
      },
    },
  }),
}));

vi.mock("@/lib/connector-status", () => ({
  hasActiveConnection: (service?: { connected?: boolean }) => service?.connected === true,
  accountToReconnect: () => undefined,
}));

vi.mock("@/lib/app-catalog-cache", () => ({
  appCatalogMemory: () => null,
}));

vi.mock("@/state/store-select", () => ({
  useStoreSelector: (select: (state: unknown) => unknown) => select({ pluginsOpen: false }),
  useStoreDispatch: () => vi.fn(),
}));

vi.mock("../AppTile", () => ({
  AppTileView: ({ card }: { card: { label: string } }) =>
    createElement("div", { "data-mock-plugin-connect": card.label }, `Connect ${card.label}`),
}));

vi.mock("../app/AppFrame", () => ({
  AppFrame: (props: {
    doc: unknown;
    fill?: boolean;
    callRpc?: (method: string, params: Record<string, unknown>) => Promise<unknown>;
  }) => {
    fixture.mountedFrames.push(props);
    return createElement("div", { "data-mock-app-frame": "mounted" });
  },
}));

import { setRelayLink } from "@/lib/relay-server";
import { PluginPage } from "./PluginPage";
import { videos } from "../../../plugins/home-exercise/src/videos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function flush() {
  await act(async () => {
    for (let i = 0; i < 6; i++) {
      await Promise.resolve();
    }
  });
}

afterEach(() => {
  fixture.connected = true;
  fixture.mountedFrames.length = 0;
  setRelayLink(null);
  document.body.innerHTML = "";
});

it("opens supported videos in a host-owned player and supports the platform-only fallback", async () => {
  setRelayLink({ close: () => undefined, fetch: async (path) => {
    if (path === "/api/ui-plugins/home-exercise/document?botId=bot-1") return jsonResponse({ v: 1, messageId: "plugin:home-exercise", rev: 1, srcdoc: "", csp: "", network: { connect: [], resources: [] }, can: { pluginVideoEmbed: true } });
    return jsonResponse({ plugins: [] });
  } });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(createElement(PluginPage, { botId: "bot-1", pluginId: "home-exercise" })));
  await flush();
  const rpc = fixture.mountedFrames.at(-1)!.callRpc!;
  let rejected: unknown;
  await act(async () => { rejected = await rpc("mausbot/video-embed/open", { video: { url: "https://example.com/" } }); });
  expect(rejected).toMatchObject({ ok: false });
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  await act(async () => { await rpc("mausbot/video-embed/open", { video: videos[0] }); });
  const frame = document.querySelector('div[role="dialog"] iframe') as HTMLIFrameElement;
  expect(frame.src).toBe(videos[0]!.embedUrl);
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin allow-presentation");
  await act(async () => { (document.querySelector('[aria-label="Close video"]') as HTMLButtonElement).click(); });
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  await act(async () => { await rpc("mausbot/video-embed/open", { video: { title: "Custom", platform: "Instagram", url: "https://www.instagram.com/reel/Custom123/", embedUrl: "https://www.instagram.com/reel/Custom123/embed/" } }); });
  expect((document.querySelector('div[role="dialog"] iframe') as HTMLIFrameElement).src).toBe("https://www.instagram.com/reel/Custom123/embed/");
  await act(async () => { (document.querySelector('[aria-label="Close video"]') as HTMLButtonElement).click(); });
  const externalOnly = { title: "Facebook video", platform: "Facebook", url: "https://www.facebook.com/reel/12345", embedUrl: null };
  await act(async () => { await rpc("mausbot/video-embed/open", { video: externalOnly }); });
  expect(document.querySelector('div[role="dialog"] iframe')).toBeNull();
  expect(document.body.textContent).toContain("Watch this video on Facebook.");
  expect(document.body.textContent).toContain("Open in Facebook");
  await act(async () => root.unmount());
});

it("returns a selected player action to the plugin", async () => {
  setRelayLink({ close: () => undefined, fetch: async (path) => path.includes("/document?")
    ? jsonResponse({ v: 1, messageId: "plugin:home-exercise", rev: 1, srcdoc: "", csp: "", network: { connect: [], resources: [] }, can: { pluginVideoEmbed: true } })
    : jsonResponse({ plugins: [] }) });
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(createElement(PluginPage, { botId: "bot-1", pluginId: "home-exercise" })));
  await flush();
  let pending!: Promise<unknown>;
  await act(async () => { pending = fixture.mountedFrames.at(-1)!.callRpc!("mausbot/video-embed/open", { video: videos[0], actions: [{ id: "challenge", label: "Create challenge" }] }); });
  const action = [...document.querySelectorAll("button")].find((item) => item.textContent === "Create challenge")!;
  await act(async () => action.click());
  expect(await pending).toMatchObject({ ok: true, result: { action: "challenge" } });
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  await act(async () => root.unmount());
});

it("keeps the plugin frame mounted while entering and leaving modal view", async () => {
  setRelayLink({ close: () => undefined, fetch: async (path) => path.includes("/document?")
    ? jsonResponse({ v: 1, messageId: "plugin:home-exercise", rev: 1, srcdoc: "", csp: "", network: { connect: [], resources: [] }, can: { pluginModalView: true } })
    : jsonResponse({ plugins: [] }) });
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(createElement(PluginPage, { botId: "bot-1", pluginId: "home-exercise" })));
  await flush();
  const frame = document.querySelector("[data-mock-app-frame]");
  const rpc = fixture.mountedFrames.at(-1)!.callRpc!;
  await act(async () => { await rpc("mausbot/plugin-view/set", { mode: "modal" }); });
  expect(document.querySelectorAll("[data-mock-app-frame]")).toHaveLength(1);
  expect(document.querySelector('[data-plugin-modal-view] [role="dialog"]')).not.toBeNull();
  expect(document.querySelector('[role="dialog"] [data-mock-app-frame]')).toBe(frame);
  await act(async () => { await rpc("mausbot/plugin-view/set", { mode: "inline" }); });
  expect(document.querySelector("[data-plugin-modal-view]")).toBeNull();
  expect(document.querySelectorAll("[data-mock-app-frame]")).toHaveLength(1);
  expect(document.querySelector("[data-mock-app-frame]")).toBe(frame);
  await act(async () => root.unmount());
});

it("returns from a plugin form to the same player and handles another action", async () => {
  setRelayLink({ close: () => undefined, fetch: async (path) => path.includes("/document?")
    ? jsonResponse({ v: 1, messageId: "plugin:home-exercise", rev: 1, srcdoc: "", csp: "", network: { connect: [], resources: [] }, can: { pluginModalView: true, pluginVideoEmbed: true } })
    : jsonResponse({ plugins: [] }) });
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(createElement(PluginPage, { botId: "bot-1", pluginId: "home-exercise" })));
  await flush();
  const rpc = (method: string, params: Record<string, unknown>) => fixture.mountedFrames.at(-1)!.callRpc!(method, params);
  let first!: Promise<unknown>;
  await act(async () => { first = rpc("mausbot/video-embed/open", { video: videos[0], actions: [{ id: "challenge", label: "Create challenge" }] }); });
  expect(document.querySelectorAll("[data-mock-app-frame]")).toHaveLength(1);
  const player = document.querySelector('iframe[title^="Video player"]') ?? document.querySelector('div[role="dialog"] iframe');
  await act(async () => { [...document.querySelectorAll("button")].find((item) => item.textContent === "Create challenge")!.click(); });
  expect(await first).toMatchObject({ ok: true, result: { action: "challenge" } });
  expect((document.querySelector('[role="dialog"]')?.parentElement as HTMLElement | null)?.hidden).toBe(true);
  await act(async () => { await rpc("mausbot/plugin-view/set", { mode: "modal" }); });
  let back!: Promise<unknown>;
  await act(async () => { back = rpc("mausbot/plugin-view/set", { mode: "inline", returnToPlayer: true }); });
  expect(document.querySelector('div[role="dialog"] iframe')).toBe(player);
  await act(async () => { [...document.querySelectorAll("button")].find((item) => item.textContent === "Create challenge")!.click(); });
  expect(await back).toMatchObject({ ok: true, result: { action: "challenge" } });
  await act(async () => root.unmount());
});

it("offers to install a newer plugin bundle and reloads its document", async () => {
  let installed = false;
  let documents = 0;
  setRelayLink({ close: () => undefined, fetch: async (path, request) => {
    if (path === "/api/ui-plugins") return jsonResponse({ plugins: [{ id: "home-exercise", version: "0.2.0", installed: true, installedVersion: installed ? "0.2.0" : "0.1.0" }] });
    if (path === "/api/ui-plugins/home-exercise/install" && request?.method === "POST") { installed = true; return jsonResponse({ plugin: {} }); }
    if (path === "/api/ui-plugins/home-exercise/document?botId=bot-1") {
      documents++;
      return jsonResponse({ v: 1, messageId: "plugin:home-exercise", rev: 1, srcdoc: installed ? "new" : "old", csp: "", network: { connect: [], resources: [] }, can: {} });
    }
    return jsonResponse({}, 404);
  } });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(createElement(PluginPage, { botId: "bot-1", pluginId: "home-exercise" })));
  await flush();
  expect(host.textContent).toContain("Version 0.2.0 is available.");
  const update = [...host.querySelectorAll("button")].find((button) => button.textContent === "Install available version")!;
  await act(async () => update.click());
  await flush();
  expect(installed).toBe(true);
  expect(documents).toBe(2);
  expect(host.textContent).not.toContain("Version 0.2.0 is available.");
  expect(fixture.mountedFrames.at(-1)?.doc).toMatchObject({ srcdoc: "new" });
  await act(async () => root.unmount());
});

it("loads plugin document, prompts to connect missing connector, and mounts AppFrame with plugin RPC when connected", async () => {
  const rpcRequests: unknown[] = [];
  setRelayLink({
    close: () => undefined,
    fetch: async (path, request) => {
      const method = request?.method ?? "GET";
      if (path === "/api/ui-plugins/notion/document?botId=bot-1" && method === "GET") {
        return jsonResponse({
          v: 1,
          messageId: "plugin:notion",
          rev: 1,
          srcdoc: "<!doctype html><html><body>Notion</body></html>",
          csp: "default-src 'none'",
          network: { connect: [], resources: [] },
          can: { serverTools: false, serverResources: false, message: false, openLinks: true, modelContext: false, state: true, pluginConnectors: ["notion"] },
        });
      }
      if (path === "/api/bots/bot-1/ui-plugins/notion/rpc" && method === "POST") {
        const body = JSON.parse(new TextDecoder().decode(request!.body!));
        rpcRequests.push(body);
        return jsonResponse({ value: "pinned-page" });
      }
      return jsonResponse({}, 404);
    },
  });

  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);

  fixture.connected = false;
  await act(async () => {
    root.render(createElement(PluginPage, { botId: "bot-1", pluginId: "notion" }));
  });
  await flush();

  expect(host.textContent).toContain("Connect Notion");
  expect(fixture.mountedFrames).toHaveLength(0);

  fixture.connected = true;
  await act(async () => {
    root.render(createElement(PluginPage, { botId: "bot-1", pluginId: "other" }));
  });
  await act(async () => {
    root.render(createElement(PluginPage, { botId: "bot-1", pluginId: "notion" }));
  });
  await flush();

  expect(host.querySelector('[data-mock-app-frame="mounted"]')).toBeTruthy();
  expect(fixture.mountedFrames[0]!.fill).toBe(true);

  const outcome = await fixture.mountedFrames[0]!.callRpc!("mausbot/state/get", { key: "pageId" });
  expect(outcome).toEqual({ ok: true, result: { value: "pinned-page" } });
  expect(rpcRequests).toEqual([{ method: "mausbot/state/get", params: { key: "pageId" } }]);
});

it("offers inline install when plugin is not yet installed on this server", async () => {
  let installed = false;
  setRelayLink({
    close: () => undefined,
    fetch: async (path, request) => {
      const method = request?.method ?? "GET";
      if (path === "/api/ui-plugins/notion/document?botId=bot-1" && method === "GET") {
        if (!installed) {
          return jsonResponse({ error: "Plugin is not installed.", code: "plugin_not_installed" }, 404);
        }
        return jsonResponse({
          v: 1,
          messageId: "plugin:notion",
          rev: 1,
          srcdoc: "<!doctype html><html><body>Notion</body></html>",
          csp: "default-src 'none'",
          network: { connect: [], resources: [] },
          can: { serverTools: false, serverResources: false, message: false, openLinks: true, modelContext: false, state: true },
        });
      }
      if (path === "/api/ui-plugins/notion/install" && method === "POST") {
        installed = true;
        return jsonResponse({
          plugin: { id: "notion", version: "0.1.0", name: "Notion", description: "Notion", uses: ["state"], installed: true },
        });
      }
      return jsonResponse({}, 404);
    },
  });

  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);

  await act(async () => {
    root.render(createElement(PluginPage, { botId: "bot-1", pluginId: "notion" }));
  });
  await flush();

  const installBtn = Array.from(host.querySelectorAll("button")).find((btn) => btn.textContent === "Install");
  expect(installBtn).toBeTruthy();

  await act(async () => {
    installBtn!.click();
  });
  await flush();

  expect(installed).toBe(true);
  expect(host.querySelector('[data-mock-app-frame="mounted"]')).toBeTruthy();
});
