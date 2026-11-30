import type { LookupFunction } from "node:net";
import { expect, it } from "vitest";
import { publicOnlyLookup, readPluginPages } from "./network.ts";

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
