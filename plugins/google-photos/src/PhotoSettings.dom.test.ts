// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { PhotoSettings } from "./PhotoSettings.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function mount(request: (params: Record<string, unknown>) => Promise<unknown>, open = vi.fn(async () => {})) {
  window.mausbot = {
    theme: "dark",
    room: false,
    send: async () => {},
    open,
    setContext: async () => {},
    state: { get: async () => undefined, set: async () => {}, keys: async () => [] },
    photoFrame: { request },
  };
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(createElement(PhotoSettings));
  });
  return { container, open };
}

afterEach(() => {
  vi.useRealTimers();
  if (root) {
    act(() => {
      root!.unmount();
    });
    root = null;
  }
  container?.remove();
  container = null;
  delete window.mausbot;
});

it("offers reconnect instead of showing Connected and Create album when the token expired, then lists existing albums after reconnecting", async () => {
  vi.useFakeTimers();
  let reconnectRequired = false;
  let connected = true;
  const open = vi.fn(async () => {});
  const request = vi.fn(async (params: Record<string, unknown>) => {
    switch (params.action) {
      case "status":
        return { available: true, connected, reconnectRequired, canConfigure: true, albumId: null };
      case "albums":
        if (reconnectRequired || !connected) {
          throw new Error("Reconnect Google Photos to continue.");
        }
        if (request.mock.calls.filter(([call]) => call.action === "albums").length === 1) {
          reconnectRequired = true;
          throw new Error("Reconnect Google Photos to continue.");
        }
        return { albums: [{ id: "album-hausmaus", title: "HausMaus" }] };
      case "resume":
        return {};
      case "connect":
        return { id: "auth-1", url: "https://accounts.google.com/o/oauth2/v2/auth?state=auth-1" };
      case "finish":
        reconnectRequired = false;
        connected = true;
        return { connected: true };
      default:
        return {};
    }
  });

  const { container: el } = mount(request, open);
  await flush();

  expect(el.textContent).toContain("Reconnect Google Photos to continue.");
  expect(el.textContent).not.toContain("Set up photo frame");
  const reconnectButton = [...el.querySelectorAll("button")].find((button) => button.textContent?.includes("Reconnect Google Photos"));
  expect(reconnectButton).toBeTruthy();

  await act(async () => {
    reconnectButton!.click();
    await Promise.resolve();
  });

  expect(open).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/v2/auth?state=auth-1");
  expect(el.textContent).not.toContain("· Connected");
  expect(el.textContent).not.toContain("Create album");

  await act(async () => {
    await vi.advanceTimersByTimeAsync(2600);
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(el.textContent).toContain("1. Connect Google Photos · Connected");
  const select = el.querySelector("select");
  expect(select).toBeTruthy();
  expect(select!.textContent).toContain("HausMaus");
  expect(el.querySelector("input")).toBeNull();
  expect(el.textContent).toContain("Create new album");
});

it("shows a retry state instead of the create-album form when loading albums fails transiently", async () => {
  let albumCalls = 0;
  const request = vi.fn(async (params: Record<string, unknown>) => {
    switch (params.action) {
      case "status":
        return { available: true, connected: true, reconnectRequired: false, canConfigure: true, albumId: null };
      case "albums":
        albumCalls += 1;
        if (albumCalls === 1) throw new Error("Google Photos is busy. Try again shortly.");
        return { albums: [{ id: "album-hausmaus", title: "HausMaus" }] };
      case "resume":
        return {};
      default:
        return {};
    }
  });

  const { container: el } = mount(request);
  await flush();

  const setupButton = [...el.querySelectorAll("button")].find((button) => button.textContent?.includes("Set up photo frame"));
  expect(setupButton).toBeTruthy();
  await act(async () => {
    setupButton!.click();
    await Promise.resolve();
  });

  expect(el.textContent).toContain("Couldn’t load your existing albums.");
  expect(el.querySelector("input")).toBeNull();

  const retryButton = [...el.querySelectorAll("button")].find((button) => button.textContent?.includes("Try again"));
  expect(retryButton).toBeTruthy();
  await act(async () => {
    retryButton!.click();
    await Promise.resolve();
    await Promise.resolve();
  });

  const select = el.querySelector("select");
  expect(select).toBeTruthy();
  expect(select!.textContent).toContain("HausMaus");
});

it("shows reconnect needed instead of Photo Frame · On when an active frame needs reconnection", async () => {
  const request = vi.fn(async (params: Record<string, unknown>) => {
    switch (params.action) {
      case "status":
        return { available: true, connected: true, reconnectRequired: true, canConfigure: true, albumId: "album-hausmaus" };
      case "resume":
        return {};
      default:
        return {};
    }
  });

  const { container: el } = mount(request);
  await flush();

  expect(el.textContent).toContain("Reconnect Google Photos to continue.");
  expect(el.textContent).toContain("Photo Frame · Reconnect needed");
  expect(el.textContent).not.toContain("Photo Frame · On");
  expect(request.mock.calls.some(([call]) => call.action === "albums")).toBe(false);
});
