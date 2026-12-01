import type { LookupFunction } from "node:net";
import { expect, it } from "vitest";
import { limitPageText, publicOnlyLookup, readPluginPages } from "./network.ts";

it("refuses private and literal IP destinations and undeclared origins", async () => {
  await expect(readPluginPages(["https://127.0.0.1"], ["https://127.0.0.1/secret"])).rejects.toThrow();
  await expect(readPluginPages(["https://[::1]"], ["https://[::1]/secret"])).rejects.toThrow();
  await expect(readPluginPages(["https://example.com"], ["https://other.example/"])).rejects.toThrow();
  await expect(readPluginPages(["https://example.com"], ["http://example.com/"])).rejects.toThrow();
});

it("refuses a public DNS name resolving to a private address", async () => {
  const fake = ((_name, _opts, callback) => callback(null, "127.0.0.1", 4)) as LookupFunction;
  const checked = publicOnlyLookup(fake);
  const result = await new Promise<NodeJS.ErrnoException | null>((resolve) => checked("example.com", {}, (error) => resolve(error)));
  expect(result?.code).toBe("ENOTPUBLIC");
});


it("retains the longest prefix that fits the bounded response", () => {
  const text = "a".repeat(32_000) + "needed metadata" + "x".repeat(18_000);
  const limited = limitPageText(text);
  expect(limited).toContain("needed metadata");
  expect(Buffer.byteLength(JSON.stringify(limited))).toBeLessThanOrEqual(40_000);
  expect(Buffer.byteLength(JSON.stringify(text.slice(0, limited.length + 1)))).toBeGreaterThan(40_000);
});
