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
    if (params.action === "delete") { saved.delete(key); return {}; }
    if ((saved.get(key)?.version ?? 0) !== params.version) throw new Error("Conflict");
    const value = params.value as Record<string, unknown>;
    const version = Number(params.version) + 1;
    saved.set(key, { version, value }); return {};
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
  const duration = container.querySelector('select[aria-label="Session duration"]') as HTMLSelectElement;
  await act(async () => { duration.value = "2"; duration.dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label^="Start session timer"]')!.click());
  expect(container.querySelector('select[aria-label="Session duration"]')).toBeNull();
  expect(container.querySelector('[role="timer"]')?.textContent).toBe("02:00");
  await act(async () => button("Reset").click());
  expect((container.querySelector('select[aria-label="Session duration"]') as HTMLSelectElement).value).toBe("2");
  expect(container.querySelector('[role="timer"]')).toBeNull();
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label^="Start session timer"]')!.click());
  await act(async () => {
    vi.setSystemTime(Date.now() + 121_000);
    window.dispatchEvent(new Event("focus"));
  });
  expect(container.querySelector('[role="timer"]')?.textContent).toBe("00:00");
  expect(container.textContent).toContain("Session complete");
  await act(async () => container.querySelector<HTMLButtonElement>(`button[aria-label^="${videos[0]!.title}"]`)!.click());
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
  expect(container.querySelector('button[aria-label^="Morning stretch"]')).not.toBeNull();
  const image = container.querySelector("img")!;
  expect(image.referrerPolicy).toBe("no-referrer");
  await act(async () => image.dispatchEvent(new Event("error")));
  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelector('button[aria-label^="Morning stretch"]')).not.toBeNull();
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
  const tile = container.querySelector<HTMLButtonElement>(`button[aria-label^="${video.title}"]`)!;
  await act(async () => tile.click());
  expect(play).toHaveBeenCalledWith(video, [{ id: "challenge", label: "Create challenge" }]);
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
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Add video"]')!.click());
  const input = container.querySelector('input[type="url"]') as HTMLInputElement;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, url + "?tracking=1"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(container.textContent).toContain("Save video");
  await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(saved.size).toBe(1);
  expect(container.querySelector('button[aria-label^="Stretch"]')).not.toBeNull();
  await act(async () => root.unmount());
  root = createRoot(container);
  await act(async () => root.render(createElement(App)));
  expect(container.querySelector('button[aria-label^="Stretch"]')).not.toBeNull();
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label^="Stretch"]')!.click());
  expect(play).toHaveBeenCalledWith(expect.objectContaining({ url }), expect.arrayContaining([{ id: "remove", label: "Remove video" }]));
  play.mockResolvedValueOnce({ action: "remove" });
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label^="Stretch"]')!.click());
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
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Add video"]')!.click());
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
  window.mausbot = { videoEmbed: { open: async () => ({ action: "challenge" }) }, sharedState: shared, pluginState: { list: async () => ({ entries: [] }) } } as unknown as NonNullable<Window["mausbot"]>;
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(App)));
  await act(async () => container.querySelector<HTMLButtonElement>(`button[aria-label^="${videos[0]!.title}"]`)!.click());
  expect(container.querySelector('[role="dialog"][aria-modal="true"]')?.textContent).toContain("Create challenge");
  await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  expect(container.querySelector('ol[aria-label^="Day-by-day progress"]')?.children).toHaveLength(7);
  expect(saved.size).toBe(1);
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Add video"]')!.click());
  const form = container.querySelector("form")!;
  const session = container.querySelector('section[aria-label="Session timer"]')!;
  const challenges = container.querySelector('section[aria-label="Challenges"]')!;
  expect(session.nextElementSibling).toBe(form);
  expect(form.compareDocumentPosition(challenges) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await act(async () => [...form.querySelectorAll("button")].find((button) => button.textContent === "Cancel")!.click());
  const day = () => container.querySelector<HTMLButtonElement>('ol[aria-label^="Day-by-day progress"] button')!;
  expect(day().getAttribute("aria-pressed")).toBe("false");
  await act(async () => day().click());
  expect(day().getAttribute("aria-pressed")).toBe("true");
  await act(async () => day().click());
  expect(day().getAttribute("aria-pressed")).toBe("false");
  const nextDay = container.querySelectorAll<HTMLButtonElement>('ol[aria-label^="Day-by-day progress"] button')[1]!;
  expect(nextDay.disabled).toBe(true);
  await act(async () => nextDay.click());
  expect(nextDay.getAttribute("aria-label")).toContain("Upcoming");
  await act(async () => root.unmount()); delete window.mausbot;
});

it("updates challenge days when the device resumes after midnight", async () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-03-28T22:59:00Z"));
  const challenge = { id: "9c40db0e-06e8-4547-a269-b5276b4cbe16", videoUrl: "https://www.instagram.com/reel/example/", videoTitle: "Exercise", startDate: "2026-03-28", days: 3, sessionMinutes: 10, timeZone: "Europe/Berlin", completedDates: [] };
  window.mausbot = { sharedState: sharedFixture([challenge]), pluginState: { list: async () => ({ entries: [] }) } } as unknown as NonNullable<Window["mausbot"]>;
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(App)));
  expect(container.querySelector('[aria-label="Day 1 · 2026-03-28 · Today · Incomplete"]')).not.toBeNull();
  expect(container.querySelector<HTMLButtonElement>('[aria-label="Day 2 · 2026-03-29 · Upcoming"]')?.disabled).toBe(true);
  await act(async () => { vi.setSystemTime(new Date("2026-03-28T23:01:00Z")); window.dispatchEvent(new Event("focus")); });
  expect(container.querySelector('[aria-label="Day 1 · 2026-03-28 · Incomplete"]')).not.toBeNull();
  expect(container.querySelector('[aria-label="Day 2 · 2026-03-29 · Today · Incomplete"]')).not.toBeNull();
  expect(container.querySelector<HTMLButtonElement>('[aria-label="Day 2 · 2026-03-29 · Today · Incomplete"]')?.disabled).toBe(false);
  await act(async () => root.unmount()); delete window.mausbot;
});

it("offers challenge creation for videos opened from a challenge", async () => {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const challenge = { id: "9c40db0e-06e8-4547-a269-b5276b4cbe16", videoUrl: videos[0]!.url, videoTitle: "Exercise", startDate: date, days: 3, sessionMinutes: 10, timeZone: "UTC", completedDates: [] };
  const open = vi.fn().mockResolvedValue({ action: "challenge" });
  window.mausbot = { sharedState: sharedFixture([challenge]), pluginState: { list: async () => ({ entries: [] }) }, videoEmbed: { open } } as unknown as NonNullable<Window["mausbot"]>;
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(App)));
  await act(async () => container.querySelector<HTMLButtonElement>('section[aria-label="Challenges"] button[aria-label^="Start session"]')!.click());
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ url: videos[0]!.url }), [{ id: "challenge", label: "Create challenge" }]);
  expect(container.querySelector("form")?.textContent).toContain("Create challenge");
  await act(async () => root.unmount()); delete window.mausbot;
});

it("offers Remove video when opening a saved video from a challenge row", async () => {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const savedUrl = "https://www.instagram.com/reel/SavedOne123/";
  const challenge = { id: "9c40db0e-06e8-4547-a269-b5276b4cbe17", videoUrl: savedUrl, videoTitle: "Saved stretch", startDate: date, days: 3, sessionMinutes: 10, timeZone: "UTC", completedDates: [] };
  const open = vi.fn().mockResolvedValue({ dismissed: true });
  window.mausbot = {
    sharedState: sharedFixture([challenge]),
    pluginState: { list: async () => ({ entries: [{ key: `video:${savedUrl}`, value: { url: savedUrl, title: "Saved stretch" } }] }) },
    videoEmbed: { open },
  } as unknown as NonNullable<Window["mausbot"]>;
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(App)));
  const startButton = container.querySelector<HTMLButtonElement>('section[aria-label="Challenges"] button[aria-label^="Start session"]')!;
  expect(startButton.textContent).toBe("");
  await act(async () => startButton.click());
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ url: savedUrl }), [{ id: "challenge", label: "Create challenge" }, { id: "remove", label: "Remove video" }]);
  await act(async () => root.unmount()); delete window.mausbot;
});

it("offers challenge creation when an older player ignores actions", async () => {
  window.mausbot = { pluginState: { list: async () => ({ entries: [] }) }, videoEmbed: { open: async () => ({}) } } as unknown as NonNullable<Window["mausbot"]>;
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(App)));
  await act(async () => container.querySelector<HTMLButtonElement>(`button[aria-label^="${videos[0]!.title}"]`)!.click());
  expect(container.textContent).toContain("Update HausMaus to show video actions in the player.");
  await act(async () => [...container.querySelectorAll("button")].find((item) => item.textContent === "Create challenge")!.click());
  expect(container.querySelector("form")?.textContent).toContain("Create challenge");
  await act(async () => root.unmount()); delete window.mausbot;
});

it("removes a shared challenge and restores its progress with undo", async () => {
  vi.useFakeTimers();
  const challenge = { id: "remove-test", videoUrl: "https://www.instagram.com/reel/example/", videoTitle: "Exercise", startDate: "2026-03-28", days: 3, sessionMinutes: 10, timeZone: "Europe/Berlin", completedDates: ["2026-03-28"] };
  const shared = sharedFixture([challenge]);
  window.mausbot = { sharedState: shared, pluginState: { list: async () => ({ entries: [] }) } } as unknown as NonNullable<Window["mausbot"]>;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(App)));
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Remove challenge: Exercise"]')!.click());
  expect(shared.saved.has("challenge:remove-test")).toBe(false);
  expect(container.querySelector('button[aria-label="Remove challenge: Exercise"]')).toBeNull();
  await act(async () => [...container.querySelectorAll("button")].find((button) => button.textContent === "Undo")!.click());
  expect(shared.saved.get("challenge:remove-test")?.value).toEqual(challenge);
  expect(container.querySelector('button[aria-label="Remove challenge: Exercise"]')).not.toBeNull();
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Remove challenge: Exercise"]')!.click());
  await act(async () => vi.advanceTimersByTime(7_999));
  expect(container.textContent).toContain("Challenge removed.");
  await act(async () => vi.advanceTimersByTime(1));
  expect(container.textContent).not.toContain("Challenge removed.");
  expect(shared.saved.has("challenge:remove-test")).toBe(false);
  expect(container.querySelector('section[aria-label="Challenges"]')).toBeNull();
  expect(container.querySelector('section[aria-label="Session timer"]')!.nextElementSibling).toBe(container.querySelector('section[aria-label="Exercise videos"]'));
  await act(async () => root.unmount());
  delete window.mausbot;
});
