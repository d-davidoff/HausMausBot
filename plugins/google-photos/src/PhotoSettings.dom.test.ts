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

  const setupButton = [...el.querySelectorAll("button")].find((button) => button.textContent?.includes("Manage connection"));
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

it("shows connection progress, then enables the photo controls", async () => {
  let resolveAlbums!: (value: unknown) => void;
  const albums = new Promise((resolve) => { resolveAlbums = resolve; });
  const request = vi.fn(async (params: Record<string, unknown>) => {
    switch (params.action) {
      case "status": return { available: true, connected: true, canConfigure: true, albumId: "album-1" };
      case "albums": return albums;
      case "resume": return {};
      default: return {};
    }
  });
  const { container: el } = mount(request);
  await flush();
  expect(el.textContent).toContain("Connecting to Google Photos…");
  expect([...el.querySelectorAll("button")].find((button) => button.textContent === "Add photos")?.disabled).toBe(true);
  await act(async () => { resolveAlbums({ albums: [{ id: "album-1", title: "HausMaus" }] }); await Promise.resolve(); });
  await flush();
  expect(el.textContent).not.toContain("Connecting to Google Photos…");
  expect([...el.querySelectorAll("button")].find((button) => button.textContent === "Add photos")?.disabled).toBe(false);
  expect([...el.querySelectorAll("button")].find((button) => button.textContent === "Manage connection")?.disabled).toBe(false);
});

it("offers a retry when loading an active frame fails", async () => {
  let fails = true;
  const request = vi.fn(async (params: Record<string, unknown>) => {
    switch (params.action) {
      case "status": return { available: true, connected: true, canConfigure: true, albumId: "album-1" };
      case "albums": if (fails) throw new Error("Google Photos is unavailable."); return { albums: [{ id: "album-1", title: "HausMaus" }] };
      case "resume": return {};
      default: return {};
    }
  });
  const { container: el } = mount(request);
  await flush();
  expect(el.textContent).toContain("Couldn’t load Google Photos. Check your connection and try again.");
  expect(el.textContent).not.toContain("Add photos");
  fails = false;
  await act(async () => { [...el.querySelectorAll("button")].find((button) => button.textContent === "Try again")!.click(); await Promise.resolve(); });
  await flush();
  expect(el.textContent).not.toContain("Couldn’t load Google Photos");
  expect([...el.querySelectorAll("button")].find((button) => button.textContent === "Add photos")?.disabled).toBe(false);
});

it("automatically adds a resumed selection and reports completion", async () => {
  vi.useFakeTimers();
  const photo = { id: "photo-1", name: "photo.jpg", status: "pending" };
  const ready = { id: "picker-1", stage: "ready", photos: [photo] };
  let importing = false;
  const request = vi.fn(async (params: Record<string, unknown>) => {
    switch (params.action) {
      case "status": return { available: true, connected: true, canConfigure: true, albumId: "album-1" };
      case "albums": return { albums: [{ id: "album-1", title: "HausMaus" }] };
      case "resume": return { picker: { id: "picker-1", url: "https://example.com", pollMs: 10 }, albumId: "album-1", selection: ready };
      case "selection": return importing ? { ...ready, stage: "complete", photos: [{ ...photo, status: "added" }] } : ready;
      case "thumbnails": return { photos: [{ id: "photo-1", url: "data:image/png;base64,cGhvdG8=" }] };
      case "import": importing = true; return { ...ready, stage: "importing" };
      case "preview": return { photos: ["photo-1"] };
      default: return {};
    }
  });
  const { container: el } = mount(request);
  await flush();
  expect(el.textContent).toContain("Adding photos to the album");
  expect(el.querySelector('img[alt="photo.jpg"]')?.getAttribute("src")).toBe("data:image/png;base64,cGhvdG8=");
  expect([...el.querySelectorAll("button")].find((button) => button.textContent === "Close setup")?.disabled).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(20); });
  expect(request.mock.calls.filter(([call]) => call.action === "import")).toHaveLength(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
  expect(el.textContent).toContain("1 photo added to this album.");
  expect(el.textContent).not.toContain("photo.jpg");
  expect([...el.querySelectorAll("button")].find((button) => button.textContent === "Done")?.className).toContain("photo-primary");
});

it("offers a manual retry if automatic import fails to start", async () => {
  vi.useFakeTimers();
  const ready = { id: "picker-1", stage: "ready", photos: [{ id: "photo-1", name: "photo.jpg", status: "pending" }] };
  const request = vi.fn(async (params: Record<string, unknown>) => {
    switch (params.action) {
      case "status": return { available: true, connected: true, canConfigure: true, albumId: "album-1" };
      case "albums": return { albums: [{ id: "album-1", title: "HausMaus" }] };
      case "resume": return { picker: { id: "picker-1", url: "https://example.com", pollMs: 10 }, albumId: "album-1", selection: ready };
      case "selection": return ready;
      case "import": throw new Error("Couldn’t start adding photos.");
      default: return {};
    }
  });
  const { container: el } = mount(request);
  await flush();
  await act(async () => { await vi.advanceTimersByTimeAsync(20); });
  expect(el.textContent).toContain("Couldn’t start adding photos.");
  expect(el.textContent).toContain("They haven’t been added to the album yet.");
  expect(el.textContent).toContain("Add photos to album");
});
