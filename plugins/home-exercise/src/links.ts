import { videos, type ExerciseVideo } from "./videos.ts";

export function canonicalVideoUrl(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 2048) return null;
  const url = URL.parse(input.trim());
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (["instagram.com", "www.instagram.com", "m.instagram.com"].includes(host)) {
    const match = /^\/(reel|reels|p|tv)\/([A-Za-z0-9_-]{1,32})\/?$/.exec(url.pathname);
    if (!match) return null;
    const kind = match[1] === "reels" ? "reel" : match[1];
    return `https://www.instagram.com/${kind}/${match[2]}/`;
  }
  if (["facebook.com", "www.facebook.com", "m.facebook.com", "web.facebook.com"].includes(host)) {
    const reel = /^\/reel\/(\d{1,32})\/?$/.exec(url.pathname);
    if (reel) return `https://www.facebook.com/reel/${reel[1]}`;
    const video = /^\/(?:[A-Za-z0-9._-]+\/)?videos\/(\d{1,32})\/?$/.exec(url.pathname);
    if (video) return `https://www.facebook.com/watch/?v=${video[1]}`;
    if (/^\/watch\/?$/.test(url.pathname) && /^\d{1,32}$/.test(url.searchParams.get("v") ?? "")) {
      return `https://www.facebook.com/watch/?v=${url.searchParams.get("v")}`;
    }
  }
  return null;
}

export function shareVideoUrl(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 2048) return null;
  const url = URL.parse(input.trim());
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (host === "fb.watch" && /^\/[A-Za-z0-9_-]{1,64}\/?$/.test(url.pathname)) return url.href;
  if (["facebook.com", "www.facebook.com", "m.facebook.com"].includes(host) && /^\/share\/(?:r|v)\/[A-Za-z0-9_-]{1,64}\/?$/.test(url.pathname)) return url.href;
  if (["instagram.com", "www.instagram.com", "m.instagram.com"].includes(host) && /^\/share\/(?:reel|p)\/[A-Za-z0-9_-]{1,64}\/?$/.test(url.pathname)) return url.href;
  return null;
}

export function sameVideoUrl(first: string, second: string): boolean {
  const left = canonicalVideoUrl(first);
  const right = canonicalVideoUrl(second);
  if (!left || !right) return false;
  if (left === right) return true;
  const instagramId = (url: string) => /^https:\/\/www\.instagram\.com\/(?:reel|p|tv)\/([A-Za-z0-9_-]+)\/$/.exec(url)?.[1];
  const leftId = instagramId(left);
  return leftId !== undefined && leftId === instagramId(right);
}

export function exerciseVideo(input: unknown, title?: string): ExerciseVideo | null {
  const url = canonicalVideoUrl(input);
  if (!url) return null;
  const starter = videos.find((video) => video.url === url);
  if (starter) return starter;
  const instagram = url.startsWith("https://www.instagram.com/");
  return {
    title: title?.trim().slice(0, 120) || (instagram ? "Instagram video" : "Facebook video"),
    platform: instagram ? "Instagram" : "Facebook",
    url,
    embedUrl: instagram ? `${url}embed/` : `https://www.facebook.com/plugins/video.php?${new URLSearchParams({ href: url, show_text: "false", autoplay: "true" })}`,
  };
}
