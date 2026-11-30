import { getMausbotBridge } from "../../sdk/index.ts";
import { canonicalVideoUrl, shareVideoUrl } from "./links.ts";
import { videos, type VideoPreview } from "./videos.ts";

function decode(value: string): string {
  const entities: Record<string, string> = { amp: "&", apos: "'", gt: ">", lt: "<", quot: '"' };
  return value.replace(/&(#x[\da-f]+|#\d+|amp|apos|gt|lt|quot);/gi, (entity, code: string) => {
    if (!code.startsWith("#")) return entities[code.toLowerCase()] ?? entity;
    const point = code.toLowerCase().startsWith("#x") ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : entity;
  }).trim();
}

export function parseExercisePreview(html: string): VideoPreview {
  const metadata = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\s+(?:"[^"]*"|'[^']*'|[^'">])*>/gi)) {
    const attrs = new Map(Array.from(tag.matchAll(/\s([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g),
      ([, name, doubleQuoted, singleQuoted]) => [name!.toLowerCase(), doubleQuoted ?? singleQuoted!]));
    const property = (attrs.get("property") ?? attrs.get("name"))?.toLowerCase();
    const content = attrs.get("content");
    if (property?.startsWith("og:") && content && !metadata.has(property)) metadata.set(property, decode(content));
  }
  const title = metadata.get("og:title");
  const generic = !title || /^(facebook|instagram|log\s?in\b|log into\b|sign up\b)/i.test(title);
  if (generic && !metadata.has("og:video") && !metadata.has("og:video:url")) return {};
  const thumbnail = [metadata.get("og:image:secure_url"), metadata.get("og:image")].map((candidate) => {
    const image = candidate ? URL.parse(candidate) : null;
    return image && image.protocol === "https:" && !image.username && !image.password && !image.port &&
      /(^|\.)(fbcdn\.net|cdninstagram\.com)$/.test(image.hostname) ? image.href : undefined;
  }).find(Boolean);
  const label = (generic ? metadata.get("og:description") : title)?.slice(0, 120);
  return { ...(label ? { title: label } : {}), ...(thumbnail ? { thumbnail } : {}) };
}


async function read(urls: string[]) {
  const network = getMausbotBridge().network;
  if (!network) throw new Error("Remote page access unavailable");
  return (await network.read(urls)).pages;
}

export async function loadPreviews(): Promise<Record<string, VideoPreview>> {
  const result: Record<string, VideoPreview> = {};
  for (let offset = 0; offset < videos.length; offset += 10) {
    const pages = await read(videos.slice(offset, offset + 10).map((video) => video.url));
    for (const page of pages) if (page.html) result[page.url] = parseExercisePreview(page.html);
  }
  return result;
}

export async function inspectVideo(input: string): Promise<{ url: string; title?: string; thumbnail?: string } | null> {
  let url = canonicalVideoUrl(input);
  let share = shareVideoUrl(input);
  for (let i = 0; !url && share && i < 4; i++) {
    const page = (await read([share]))[0];
    if (!page?.location || page.status < 300 || page.status >= 400) return null;
    const next = URL.parse(page.location, share)?.href;
    url = canonicalVideoUrl(next);
    share = url ? null : shareVideoUrl(next);
  }
  if (!url) return null;
  try { const page = (await read([url]))[0]; return { url, ...(page?.html ? parseExercisePreview(page.html) : {}) }; }
  catch { return { url }; }
}
