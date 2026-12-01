import { getMausbotBridge } from "./index.ts";
import { callHostRpc } from "./rpc.ts";

type Video = { title: string; platform: "Instagram" | "Facebook"; url: string; embedUrl: string | null };
type Action = { id: string; label: string };
type Result = { action?: string; dismissed?: boolean } | void;

export function openVideo(video: Video, actions: Action[]): Promise<Result> {
  const player = getMausbotBridge().videoEmbed?.open;
  if (!player) return Promise.reject(new Error("Video player unavailable"));
  if (player.length >= 2 || window.parent === window) return player(video, actions);
  return callHostRpc<Result>("mausbot/video-embed/open", { video, actions });
}
