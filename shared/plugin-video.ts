export type PluginVideo = { title: string; platform: "Instagram" | "Facebook"; url: string; embedUrl: string | null };

export function validatePluginVideo(input: unknown): PluginVideo | null {
  if (!input || typeof input !== "object") return null;
  const item = input as Record<string, unknown>;
  if (typeof item.title !== "string" || !item.title.trim() || item.title.length > 120 || typeof item.url !== "string" || item.url.length > 2048) return null;
  if (item.platform !== "Instagram" && item.platform !== "Facebook") return null;
  const url = URL.parse(item.url);
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return null;
  let expected: string;
  if (item.platform === "Instagram") {
    if (url.hostname !== "www.instagram.com" || url.search || !/^\/(reel|p|tv)\/[A-Za-z0-9_-]{1,32}\/$/.test(url.pathname)) return null;
    expected = `${url.href}embed/`;
  } else {
    if (url.hostname !== "www.facebook.com") return null;
    const reel = /^\/reel\/\d{1,32}$/.test(url.pathname) && !url.search;
    const watch = url.pathname === "/watch/" && /^\d{1,32}$/.test(url.searchParams.get("v") ?? "") && [...url.searchParams.keys()].length === 1;
    if (!reel && !watch) return null;
    expected = `https://www.facebook.com/plugins/video.php?${new URLSearchParams({ href: url.href, show_text: "false", autoplay: "true" })}`;
  }
  if (item.embedUrl !== null && item.embedUrl !== expected) return null;
  return { title: item.title.trim(), platform: item.platform, url: url.href, embedUrl: item.embedUrl as string | null };
}
