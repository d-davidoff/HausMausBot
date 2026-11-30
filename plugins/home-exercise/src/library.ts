import { getMausbotBridge } from "../../sdk/index.ts";
import { canonicalVideoUrl, exerciseVideo } from "./links.ts";
import type { ExerciseVideo } from "./videos.ts";

const PREFIX = "video:";
export type SavedVideo = { url: string; title: string; thumbnail?: string };

export function savedVideo(value: unknown): SavedVideo | null {
  if (!value || typeof value !== "object") return null;
  const entry = value as Record<string, unknown>;
  const url = canonicalVideoUrl(entry.url);
  if (!url || typeof entry.title !== "string" || !entry.title.trim() || entry.title.length > 120) return null;
  const image = typeof entry.thumbnail === "string" ? URL.parse(entry.thumbnail) : null;
  const thumbnail = image && image.protocol === "https:" && !image.username && !image.password && !image.port && /(^|\.)(fbcdn\.net|cdninstagram\.com)$/.test(image.hostname) ? image.href : undefined;
  return { url, title: entry.title, ...(thumbnail ? { thumbnail } : {}) };
}

export async function loadVideos(): Promise<SavedVideo[]> {
  const state = getMausbotBridge().pluginState;
  if (!state) throw new Error("Library unavailable");
  const result = await state.list(PREFIX);
  return result.entries.map((entry) => entry.value).map(savedVideo).filter((item): item is SavedVideo => item !== null);
}

export async function saveVideo(video: SavedVideo): Promise<void> {
  await getMausbotBridge().state.set(PREFIX + video.url, video);
}

export async function removeVideo(url: string): Promise<void> {
  await getMausbotBridge().state.set(PREFIX + url);
}

export function asExerciseVideo(video: SavedVideo): ExerciseVideo {
  return exerciseVideo(video.url, video.title)!;
}
