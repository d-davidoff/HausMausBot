// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "./App.tsx";
import { videos } from "./videos.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function sharedFixture(initial: Array<Record<string, unknown>> = []) {
  const saved = new Map(initial.map((value) => [`challenge:${value.id}`, { version: 1, value }]));
  return { saved, request: async (params: Record<string, unknown>) => {
    if (params.action === "list") return { entries: [...saved].map(([key, item]) => ({ key, ...item })) };
    const key = params.key as string;
    if (params.action === "get") return saved.get(key) ?? { version: 0 };
    const value = params.value as Record<string, unknown>;
    saved.set(key, { version: Number(params.version) + 1, value }); return {};
  } };
}

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

it("catches up the timer after the device sleeps and opens the selected catalog URL", async () => {
  vi.useFakeTimers();
  const open = vi.fn().mockResolvedValue(undefined);
  window.mausbot = { open } as unknown as NonNullable<Window["mausbot"]>;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(App)));
  const button = (name: string) => [...container.querySelectorAll("button")].find((item) => item.textContent?.includes(name))!;
  await act(async () => button("2 min").click());
  await act(async () => button("Start").click());
  await act(async () => {
    vi.setSystemTime(Date.now() + 121_000);
    window.dispatchEvent(new Event("focus"));
  });
  expect(container.querySelector('[role="timer"]')?.textContent).toBe("00:00");
  expect(container.textContent).toContain("Session complete");
  await act(async () => button(videos[0]!.title).click());
  expect(open).toHaveBeenCalledWith(videos[0]!.url);
  await act(async () => root.unmount());
  delete window.mausbot;
});

it("shows previews and falls back when a thumbnail fails", async () => {
  const video = videos[0]!;
  window.mausbot = { network: { read: async (urls: string[]) => ({ pages: urls.map((url) => ({ url, status: 200, html: url === video.url ? '<meta property="og:title" content="Morning stretch"><meta property="og:image" content="https://scontent.fbcdn.net/image.jpg">' : "" })) }) } } as unknown as NonNullable<Window["mausbot"]>;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(App)));
  expect(container.textContent).toContain("Morning stretch");
  const image = container.querySelector("img")!;
  expect(image.referrerPolicy).toBe("no-referrer");
  await act(async () => image.dispatchEvent(new Event("error")));
  expect(container.querySelector("img")).toBeNull();
  expect(container.textContent).toContain("Morning stretch");
  await act(async () => root.unmount());
  delete window.mausbot;
});

it("requests inline playback and offers the platform link if the host cannot open it", async () => {
  const video = videos[0]!;
  const play = vi.fn().mockRejectedValue(new Error("unavailable"));
  const open = vi.fn().mockResolvedValue(undefined);
  window.mausbot = { videoEmbed: { open: play }, open } as unknown as NonNullable<Window["mausbot"]>;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(App)));
  const tile = [...container.querySelectorAll("button")].find((item) => item.textContent?.includes(video.title))!;
  await act(async () => tile.click());
  expect(play).toHaveBeenCalledWith(video);
  const fallback = [...container.querySelectorAll("button")].find((item) => item.textContent?.includes("Open video on its platform"))!;
  await act(async () => fallback.click());
  expect(open).toHaveBeenCalledWith(video.url);
  await act(async () => root.unmount());
  delete window.mausbot;
});

it("saves a custom link, reloads it, removes it and supports undo", async () => {
  const saved = new Map<string, unknown>();
  const url = "https://www.instagram.com/reel/Custom123/";
  const state = {
    keys: async () => [...saved.keys()],
    get: async (key: string) => saved.get(key),
    set: async (key: string, value?: unknown) => { if (value === undefined) saved.delete(key); else saved.set(key, value); },
  };
  const play = vi.fn().mockResolvedValue(undefined);
  window.mausbot = { state, videoEmbed: { open: play }, pluginState: { list: async () => ({ entries: [...saved].map(([key, value]) => ({ key, value })) }) }, network: { read: async (urls: string[]) => ({ pages: urls.map((item) => ({ url: item, status: 200, html: '<meta property="og:title" content="Stretch">' })) }) } } as unknown as NonNullable<Window["mausbot"]>;
  const container = document.createElement("div");
  document.body.append(container);
  let root = createRoot(container);
  const button = (name: string) => [...container.querySelectorAll("button")].find((item) => item.textContent === name)!;
  await act(async () => root.render(createElement(App)));
  await act(async () => button("Add video").click());
  const input = container.querySelector('input[type="url"]') as HTMLInputElement;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, url + "?tracking=1"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(container.textContent).toContain("Save video");
  await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(saved.size).toBe(1);
  expect(container.textContent).toContain("Stretch");
  await act(async () => root.unmount());
  root = createRoot(container);
  await act(async () => root.render(createElement(App)));
  expect(container.textContent).toContain("Stretch");
  await act(async () => button("StretchInstagram").click());
  expect(play).toHaveBeenCalledWith(expect.objectContaining({ url }));
  await act(async () => button("Remove").click());
  expect(saved.size).toBe(0);
  await act(async () => button("Undo").click());
  expect(saved.size).toBe(1);
  await act(async () => root.unmount());
  delete window.mausbot;
});

it("does not add the same Instagram post again through its other URL form", async () => {
  const url = "https://www.instagram.com/reel/DgNotgvIfMu/";
  const existing = { url, title: "Exercise" };
  const save = vi.fn();
  window.mausbot = { state: { set: save }, pluginState: { list: async () => ({ entries: [{ key: "video:" + url, value: existing }] }) } } as unknown as NonNullable<Window["mausbot"]>;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(App)));
  await act(async () => [...container.querySelectorAll("button")].find((item) => item.textContent === "Add video")!.click());
  const input = container.querySelector('input[type="url"]') as HTMLInputElement;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "https://www.instagram.com/p/DgNotgvIfMu/"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(container.textContent).toContain("This video is already in your library or starter videos.");
  expect(save).not.toHaveBeenCalled();
  await act(async () => root.unmount());
  delete window.mausbot;
});

it("creates a challenge and completes and undoes today's session", async () => {
  const shared = sharedFixture();
  const saved = shared.saved;
  window.mausbot = { sharedState: shared, pluginState: { list: async () => ({ entries: [] }) } } as unknown as NonNullable<Window["mausbot"]>;
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container);
  const button = (name: string) => [...container.querySelectorAll("button")].find((item) => item.textContent === name)!;
  await act(async () => root.render(createElement(App)));
  await act(async () => button("Create challenge").click());
  await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(saved.size).toBe(1);
  expect(container.textContent).toContain("0 of 7 days complete");
  await act(async () => button("Mark today complete").click());
  expect(container.textContent).toContain("1 of 7 days complete");
  await act(async () => button("Undo completion").click());
  expect(container.textContent).toContain("0 of 7 days complete");
  await act(async () => root.unmount()); delete window.mausbot;
});

it("updates challenge days when the device resumes after midnight", async () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-03-28T22:59:00Z"));
  const challenge = { id: "9c40db0e-06e8-4547-a269-b5276b4cbe16", videoUrl: "https://www.instagram.com/reel/example/", videoTitle: "Exercise", startDate: "2026-03-28", days: 3, sessionMinutes: 10, timeZone: "Europe/Berlin", completedDates: [] };
  window.mausbot = { sharedState: sharedFixture([challenge]), pluginState: { list: async () => ({ entries: [] }) } } as unknown as NonNullable<Window["mausbot"]>;
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(App)));
  expect(container.textContent).toContain("Day 1 · 2026-03-28Today");
  await act(async () => { vi.setSystemTime(new Date("2026-03-28T23:01:00Z")); window.dispatchEvent(new Event("focus")); });
  expect(container.textContent).toContain("Day 1 · 2026-03-28Missed");
  expect(container.textContent).toContain("Day 2 · 2026-03-29Today");
  await act(async () => root.unmount()); delete window.mausbot;
});
