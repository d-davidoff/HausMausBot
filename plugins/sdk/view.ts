import { callHostRpc } from "./rpc.ts";

type ViewBridge = { pluginView?: { set(mode: "modal" | "inline", returnToPlayer?: boolean): Promise<{ action?: string; dismissed?: boolean } | void> } };

export function setModalView(open: boolean, returnToPlayer = false): Promise<{ action?: string; dismissed?: boolean } | void> {
  if (typeof window === "undefined") return Promise.resolve();
  const bridge = (window as { mausbot?: ViewBridge }).mausbot?.pluginView?.set;
  if (bridge && (bridge.length >= 2 || window.parent === window)) return bridge(open ? "modal" : "inline", returnToPlayer);
  return callHostRpc("mausbot/plugin-view/set", { mode: open ? "modal" : "inline", returnToPlayer });
}
