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

function imageUrl(value: string | undefined): string | undefined {
  const image = value ? URL.parse(decode(value)) : null;
  return image && image.protocol === "https:" && !image.username && !image.password && !image.port &&
    /(^|\.)(fbcdn\.net|cdninstagram\.com)$/.test(image.hostname) ? image.href : undefined;
}

export function parseInstagramEmbedThumbnail(html: string): string | undefined {
  for (const [tag] of html.matchAll(/<img\s+[^<]*/gi)) {
    const attrs = new Map(Array.from(tag.matchAll(/\s([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g),
      ([, name, doubleQuoted, singleQuoted]) => [name!.toLowerCase(), doubleQuoted ?? singleQuoted!]));
    if (attrs.get("class")?.split(/\s+/).includes("EmbeddedMediaImage")) {
      const url = imageUrl(attrs.get("src"));
      if (url) return url;
    }
  }
  return undefined;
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
  const thumbnail = [metadata.get("og:image:secure_url"), metadata.get("og:image")].map(imageUrl).find(Boolean);
  const label = (generic ? metadata.get("og:description") : title)?.slice(0, 120);
  return { ...(label ? { title: label } : {}), ...(thumbnail ? { thumbnail } : {}) };
}

async function read(urls: string[]) {
  const network = getMausbotBridge().network;
  if (!network) throw new Error("Remote page access unavailable");
  return (await network.read(urls)).pages;
}

export async function loadVideoPreviews(urls: string[]): Promise<Record<string, VideoPreview>> {
  const result: Record<string, VideoPreview> = {};
  const seen = new Set<string>();
  const queue: string[] = [];
  for (const input of urls) {
    const url = canonicalVideoUrl(input);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    queue.push(url);
    if (url.startsWith("https://www.instagram.com/")) queue.push(`${url}embed/`);
  }
  const batches: string[][] = [];
  for (let offset = 0; offset < queue.length; offset += 10) batches.push(queue.slice(offset, offset + 10));
  const pages = (await Promise.all(batches.map((batch) => read(batch).catch(() => [])))).flat();
  for (const page of pages) {
    if (!page.html) continue;
    if (page.url.endsWith("/embed/")) {
      const thumbnail = parseInstagramEmbedThumbnail(page.html);
      if (thumbnail) {
        const url = page.url.replace(/embed\/$/, "");
        result[url] = { ...result[url], thumbnail };
      }
    } else {
      const parsed = parseExercisePreview(page.html);
      result[page.url] = { ...parsed, ...(result[page.url]?.thumbnail ? { thumbnail: result[page.url]!.thumbnail } : {}) };
    }
  }
  return result;
}

export async function loadPreviews(savedUrls: string[] = []): Promise<Record<string, VideoPreview>> {
  return loadVideoPreviews([...videos.map((video) => video.url), ...savedUrls]);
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
  try {
    const preview = (await loadVideoPreviews([url]))[url];
    return { url, ...preview };
  }
  catch { return { url }; }
}
