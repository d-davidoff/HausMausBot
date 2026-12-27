import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { OwnedFile } from "../atomic.ts";

type Entry = { version: number; value: unknown };
type Change = { key: string; version: number; value: unknown };
const schema = z.object({ version: z.literal(1), plugins: z.record(z.string(), z.record(z.string(), z.object({ version: z.number().int().positive(), value: z.unknown() }))) });
const validKey = (key: string) => /^[a-zA-Z0-9][a-zA-Z0-9:._/-]{0,199}$/.test(key) && key !== "constructor" && key !== "prototype";
const error = (status: number, message: string) => ({ ok: false as const, status, error: message });

export function openSharedPluginState(path = ":memory:") {
  const file = path === ":memory:" ? null : new OwnedFile(path, { mode: 0o600 });
  let plugins: Record<string, Record<string, Entry>> = {};
  if (file) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    if (existsSync(path)) {
      const raw = readFileSync(path, "utf8");
      plugins = schema.parse(JSON.parse(raw)).plugins;
      file.loaded(raw);
    }
  }
  return {
    list(pluginId: string) {
      return { ok: true as const, entries: Object.entries(plugins[pluginId] ?? {}).map(([key, item]) => ({ key, ...item })) };
    },
    get(pluginId: string, key: string) {
      if (!validKey(key)) return error(400, "Invalid shared state key.");
      const item = plugins[pluginId]?.[key];
      return { ok: true as const, version: item?.version ?? 0, value: item?.value };
    },
    compareAndSet(pluginId: string, key: string, version: number, value: unknown) {
      return this.compareAndSetMany(pluginId, [{ key, version, value }]);
    },
    delete(pluginId: string, key: string) {
      if (!validKey(key)) return error(400, "Invalid shared state key.");
      const bucket = { ...plugins[pluginId] };
      delete bucket[key];
      const next = { ...plugins, [pluginId]: bucket };
      file?.write(`${JSON.stringify({ version: 1, plugins: next }, null, 2)}\n`);
      plugins = next;
      return { ok: true as const };
    },
    compareAndSetMany(pluginId: string, changes: Change[]) {
      if (!Array.isArray(changes) || changes.length < 1 || changes.length > 200) return error(400, "Invalid shared state changes.");
      const bucket = { ...plugins[pluginId] };
      const seen = new Set<string>();
      for (const change of changes) {
        if (!change || typeof change.key !== "string" || !validKey(change.key) || seen.has(change.key) || !Number.isSafeInteger(change.version) || change.version < 0 || change.value === undefined) return error(400, "Invalid shared state change.");
        seen.add(change.key);
        if ((bucket[change.key]?.version ?? 0) !== change.version) return error(409, "The value changed. Reload and try again.");
        let encoded: string;
        try { encoded = JSON.stringify(change.value); } catch { return error(400, "State must be JSON."); }
        if (typeof encoded !== "string" || Buffer.byteLength(encoded) > 65_536) return error(400, "State value is too large.");
        bucket[change.key] = { version: change.version + 1, value: JSON.parse(encoded) as unknown };
      }
      if (Object.keys(bucket).length > 200 || Buffer.byteLength(JSON.stringify(bucket)) > 700_000) return error(400, "Shared state limit reached.");
      const next = { ...plugins, [pluginId]: bucket };
      file?.write(`${JSON.stringify({ version: 1, plugins: next }, null, 2)}\n`);
      plugins = next;
      return { ok: true as const };
    },
  };
}
export type SharedPluginState = ReturnType<typeof openSharedPluginState>;
