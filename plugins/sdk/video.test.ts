import { afterEach, expect, it, vi } from "vitest";
import { openVideo } from "./video.ts";

const video = { title: "Exercise", platform: "Instagram" as const, url: "https://www.instagram.com/reel/example/", embedUrl: "https://www.instagram.com/reel/example/embed/" };
const actions = [{ id: "challenge", label: "Create challenge" }];
afterEach(() => vi.unstubAllGlobals());

it("passes player actions through an older injected helper", async () => {
  let listener: ((event: { source: unknown; data: unknown }) => void) | undefined;
  const parent = { postMessage: vi.fn() };
  const oldPlayer = vi.fn(function (_video: unknown) { return Promise.resolve(); });
  const fakeWindow = { parent, mausbot: { videoEmbed: { open: oldPlayer } }, addEventListener: (_type: string, callback: typeof listener) => { listener = callback; }, removeEventListener: vi.fn() };
  vi.stubGlobal("window", fakeWindow);
  const pending = openVideo(video, actions);
  const request = parent.postMessage.mock.calls[0]![0] as { id: string; method: string; params: unknown };
  expect(request).toMatchObject({ method: "mausbot/video-embed/open", params: { video, actions } });
  expect(oldPlayer).not.toHaveBeenCalled();
  listener!({ source: {}, data: { jsonrpc: "2.0", id: request.id, result: { action: "wrong" } } });
  expect(fakeWindow.removeEventListener).not.toHaveBeenCalled();
  listener!({ source: parent, data: { jsonrpc: "2.0", id: request.id, result: { action: "challenge" } } });
  await expect(pending).resolves.toEqual({ action: "challenge" });
  expect(fakeWindow.removeEventListener).toHaveBeenCalledOnce();
});
