// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { inspectVideo, loadPreviews, parseExercisePreview, parseInstagramEmbedThumbnail } from "./previews.ts";
import { videos } from "./videos.ts";

afterEach(() => { delete window.mausbot; });

it("extracts safe metadata and rejects untrusted image URLs", () => {
  const html = '<meta property="og:title" content="Stretch &amp; move"><meta property="og:image:secure_url" content="https://evil.example/p.png"><meta property="og:image" content="https://scontent.fbcdn.net/a.jpg">';
  expect(parseExercisePreview(html)).toEqual({ title: "Stretch & move", thumbnail: "https://scontent.fbcdn.net/a.jpg" });
  expect(parseExercisePreview('<meta property="og:title" content="Instagram"><meta property="og:image" content="https://scontent.fbcdn.net/a.jpg">')).toEqual({});
  expect(parseExercisePreview('<meta property="og:title" content="Stretch"><meta property="og:image" content="https://fbcdn.net.evil.example/a">')).toEqual({ title: "Stretch" });
});


it("selects the clean embed image and rejects untrusted or unrelated images", () => {
  expect(parseInstagramEmbedThumbnail(`<img class="other EmbeddedMediaImage" src="https://scontent.cdninstagram.com/clean.jpg?a=1&amp;b=2" srcset="truncated`)).toBe("https://scontent.cdninstagram.com/clean.jpg?a=1&b=2");
  expect(parseInstagramEmbedThumbnail(`<img class="EmbeddedMediaImage" src="https://cdninstagram.com.evil.example/a.jpg">`)).toBeUndefined();
  expect(parseInstagramEmbedThumbnail(`<img class="avatar" src="https://scontent.cdninstagram.com/a.jpg">`)).toBeUndefined();
});

it("uses the embed image in preference to the social preview image", async () => {
  const read = vi.fn(async (urls: string[]) => ({ pages: urls.map((url) => ({ url, status: 200, html: url.endsWith("/embed/") ? '<img class="EmbeddedMediaImage" src="https://scontent.cdninstagram.com/clean.jpg">' : '<meta property="og:title" content="Move"><meta property="og:image" content="https://scontent.cdninstagram.com/overlay.jpg">' })) }));
  window.mausbot = { network: { read } } as unknown as NonNullable<Window["mausbot"]>;
  expect((await loadPreviews())[videos[0]!.url]?.thumbnail).toBe("https://scontent.cdninstagram.com/clean.jpg");
  expect((await inspectVideo(videos[0]!.url))?.thumbnail).toBe("https://scontent.cdninstagram.com/clean.jpg");
});

it("batches catalog previews through the generic network capability", async () => {
  const read = vi.fn(async (urls: string[]) => ({ pages: urls.map((url) => ({ url, status: 200, html: '<meta property="og:title" content="Move">' })) }));
  window.mausbot = { network: { read } } as unknown as NonNullable<Window["mausbot"]>;
  expect(Object.keys(await loadPreviews())).toHaveLength(videos.length);
  expect(read.mock.calls.every(([urls]) => urls.length <= 10)).toBe(true);
});

it("refreshes saved Facebook and Instagram links without duplicating starter videos", async () => {
  const read = vi.fn(async (urls: string[]) => ({ pages: urls.map((url) => ({ url, status: 200, html: '<meta property="og:title" content="Saved"><meta property="og:image" content="https://scontent.fbcdn.net/saved.jpg">' })) }));
  window.mausbot = { network: { read } } as unknown as NonNullable<Window["mausbot"]>;
  const fb = "https://www.facebook.com/reel/999888777";
  const result = await loadPreviews([`${fb}/?tracking=1`, videos[0]!.url]);
  expect(result[fb]?.thumbnail).toBe("https://scontent.fbcdn.net/saved.jpg");
});

it("resolves supported share links without following an untrusted redirect", async () => {
  const read = vi.fn(async ([url]: string[]) => ({ pages: [{ url, status: url!.startsWith("https://fb.watch/") ? 302 : 200, ...(url === "https://fb.watch/valid/" ? { location: "https://www.facebook.com/reel/12345/?tracking=1" } : url === "https://fb.watch/evil/" ? { location: "http://127.0.0.1/secrets" } : { html: '<meta property="og:title" content="Stretch">' }) }] }));
  window.mausbot = { network: { read } } as unknown as NonNullable<Window["mausbot"]>;
  expect(await inspectVideo("https://fb.watch/valid/")).toEqual({ url: "https://www.facebook.com/reel/12345", title: "Stretch" });
  expect(await inspectVideo("https://fb.watch/evil/")).toBeNull();
  expect(read).toHaveBeenCalledTimes(3);
});
