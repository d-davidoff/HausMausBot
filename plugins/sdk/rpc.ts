export function callHostRpc<T>(method: string, params: Record<string, unknown>): Promise<T> {
  if (typeof window === "undefined" || window.parent === window) return Promise.resolve(undefined as T);
  const id = `plugin-rpc:${crypto.randomUUID()}`;
  const parent = window.parent;
  return new Promise((resolve, reject) => {
    const receive = (event: MessageEvent) => {
      if (event.source !== parent || !event.data || event.data.jsonrpc !== "2.0" || event.data.id !== id || event.data.method !== undefined) return;
      window.removeEventListener("message", receive);
      if (event.data.error) reject(new Error(String(event.data.error.message || "The host refused this.")));
      else resolve(event.data.result as T);
    };
    window.addEventListener("message", receive);
    try { parent.postMessage({ jsonrpc: "2.0", id, method, params }, "*"); }
    catch (error) { window.removeEventListener("message", receive); reject(error); }
  });
}
