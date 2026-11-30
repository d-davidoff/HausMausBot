// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { inspectVideo, loadPreviews, parseExercisePreview } from "./previews.ts";
import { videos } from "./videos.ts";

afterEach(() => { delete window.mausbot; });

it("extracts safe metadata and rejects untrusted image URLs", () => {
  const html = '<meta property="og:title" content="Stretch &amp; move"><meta property="og:image:secure_url" content="https://evil.example/p.png"><meta property="og:image" content="https://scontent.fbcdn.net/a.jpg">';
  expect(parseExercisePreview(html)).toEqual({ title: "Stretch & move", thumbnail: "https://scontent.fbcdn.net/a.jpg" });
  expect(parseExercisePreview('<meta property="og:title" content="Instagram"><meta property="og:image" content="https://scontent.fbcdn.net/a.jpg">')).toEqual({});
  expect(parseExercisePreview('<meta property="og:title" content="Stretch"><meta property="og:image" content="https://fbcdn.net.evil.example/a">')).toEqual({ title: "Stretch" });
});

it("batches catalog previews through the generic network capability", async () => {
  const read = vi.fn(async (urls: string[]) => ({ pages: urls.map((url) => ({ url, status: 200, html: '<meta property="og:title" content="Move">' })) }));
  window.mausbot = { network: { read } } as unknown as NonNullable<Window["mausbot"]>;
  expect(Object.keys(await loadPreviews())).toHaveLength(videos.length);
  expect(read.mock.calls.every(([urls]) => urls.length <= 10)).toBe(true);
});

it("resolves supported share links without following an untrusted redirect", async () => {
  const read = vi.fn(async ([url]: string[]) => ({ pages: [{ url, status: url!.startsWith("https://fb.watch/") ? 302 : 200, ...(url === "https://fb.watch/valid/" ? { location: "https://www.facebook.com/reel/12345/?tracking=1" } : url === "https://fb.watch/evil/" ? { location: "http://127.0.0.1/secrets" } : { html: '<meta property="og:title" content="Stretch">' }) }] }));
  window.mausbot = { network: { read } } as unknown as NonNullable<Window["mausbot"]>;
  expect(await inspectVideo("https://fb.watch/valid/")).toEqual({ url: "https://www.facebook.com/reel/12345", title: "Stretch" });
  expect(await inspectVideo("https://fb.watch/evil/")).toBeNull();
  expect(read).toHaveBeenCalledTimes(3);
});
