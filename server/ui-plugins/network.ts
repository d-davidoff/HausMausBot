import { lookup as dnsLookup } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";
import type { Agent } from "undici";
import { addressClass } from "../browser/egress/policy.ts";

const noneOwn = new BlockList();
export const publicOnlyLookup = (resolve: LookupFunction = dnsLookup as LookupFunction): LookupFunction => (hostname, options, callback) => resolve(hostname, options, (error, address, family) => {
  const addresses = typeof address === "string" ? [address] : (address ?? []).map((entry) => entry.address);
  if (!error && addresses.some((entry) => !isIP(entry) || addressClass(entry, noneOwn) !== "public")) return callback(Object.assign(new Error("Private network address refused"), { code: "ENOTPUBLIC" }), "", 0);
  return (callback as (...args: unknown[]) => void)(error, address, family);
});
let agent: Agent | undefined;
const MAX_BYTES = 50_000;

export function limitPageText(input: string): string {
  if (Buffer.byteLength(JSON.stringify(input)) <= 40_000) return input;
  let low = 0, high = input.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (Buffer.byteLength(JSON.stringify(input.slice(0, middle))) <= 40_000) low = middle;
    else high = middle - 1;
  }
  return input.slice(0, low);
}

export async function readPluginPages(domains: string[], input: unknown): Promise<Array<{ url: string; status: number; location?: string; html?: string }>> {
  if (!Array.isArray(input) || input.length < 1 || input.length > 10) throw new Error("Request one to ten URLs.");
  const urls = input.map((item) => {
    if (typeof item !== "string" || item.length > 2048) throw new Error("Invalid URL.");
    const url = URL.parse(item);
    if (!url || url.protocol !== "https:" || url.port || url.username || url.password || (isIP(url.hostname) !== 0 || url.hostname.startsWith("[")) || !domains.includes(url.origin)) throw new Error("Domain is not allowed for this plugin.");
    return url.href;
  });
  const { Agent, fetch } = (await import("undici")).default;
  agent ??= new Agent({ connect: { lookup: publicOnlyLookup() }, headersTimeout: 5000, bodyTimeout: 5000 });
  return Promise.all(urls.map(async (url) => {
    try {
      const response = await fetch(url, { dispatcher: agent, redirect: "manual", headers: { accept: "text/html" }, signal: AbortSignal.timeout(6000) });
      const status = response.status;
      if (status >= 300 && status < 400) { const location = response.headers.get("location"); await response.body?.cancel(); return { url, status, ...(location && location.length <= 2048 ? { location } : {}) }; }
      if (!response.ok || !response.headers.get("content-type")?.includes("text/html") || !response.body) { await response.body?.cancel(); return { url, status }; }
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (size < MAX_BYTES) {
          const part = await reader.read();
          if (part.done) break;
          const chunk = part.value.subarray(0, MAX_BYTES - size); chunks.push(chunk); size += chunk.length;
        }
        if (size >= MAX_BYTES) await reader.cancel();
      } finally { reader.releaseLock(); }
      const html = limitPageText(Buffer.concat(chunks).toString("utf8"));
      return { url, status, html };
    } catch { return { url, status: 0 }; }
  }));
}
