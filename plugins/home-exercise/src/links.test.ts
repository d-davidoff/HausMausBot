import { describe, expect, it } from "vitest";
import { canonicalVideoUrl, exerciseVideo, sameVideoUrl, shareVideoUrl } from "./links.ts";

describe("exercise links", () => {
  it.each([
    ["https://instagram.com/reel/ABC_123/?igsh=tracking", "https://www.instagram.com/reel/ABC_123/"],
    ["https://www.instagram.com/reels/ABC_123/", "https://www.instagram.com/reel/ABC_123/"],
    ["https://m.facebook.com/reel/12345?mibextid=tracking", "https://www.facebook.com/reel/12345"],
    ["https://www.facebook.com/person/videos/12345/", "https://www.facebook.com/watch/?v=12345"],
  ])("canonicalizes %s", (input, expected) => expect(canonicalVideoUrl(input)).toBe(expected));

  it.each([
    "http://instagram.com/reel/a/", "https://instagram.com.evil.example/reel/a/", "https://instagram.com@evil.example/reel/a/",
    "https://user@instagram.com/reel/a/", "https://instagram.com:8443/reel/a/", "https://www.facebook.com/people/example/",
    "https://www.instagram.com/reel/a/embed/", "https://127.0.0.1/",
  ])("rejects %s", (url) => expect(canonicalVideoUrl(url)).toBeNull());

  it("recognizes bounded share links and constructs embeds from normalized URLs", () => {
    expect(shareVideoUrl("https://fb.watch/abc_123/")).toBeTruthy();
    expect(shareVideoUrl("https://fb.watch.evil.example/abc")).toBeNull();
    expect(exerciseVideo("https://instagram.com/reel/example/?utm_source=x")?.embedUrl).toBe("https://www.instagram.com/reel/example/embed/");
    expect(exerciseVideo("https://www.facebook.com/reel/12345")?.embedUrl).toContain("facebook.com/plugins/video.php");
  });

  it("recognizes Instagram post and reel URLs with the same shortcode as duplicates", () => {
    expect(sameVideoUrl("https://www.instagram.com/reel/DgNotgvIfMu/?utm_source=share", "https://www.instagram.com/p/DgNotgvIfMu/")).toBe(true);
    expect(sameVideoUrl("https://www.instagram.com/reel/DgNotgvIfMu/", "https://www.instagram.com/p/Other/")).toBe(false);
    expect(sameVideoUrl("https://www.instagram.com/reel/DgNotgvIfMu/", "https://evil.example/reel/DgNotgvIfMu/")).toBe(false);
  });
});
