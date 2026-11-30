import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { openSharedPluginState } from "./shared-state.ts";

it("persists isolated plugin state and rejects conflicting atomic batches", () => {
  const dir = mkdtempSync(join(tmpdir(), "shared-plugin-state-"));
  try {
    const path = join(dir, "state.json");
    const store = openSharedPluginState(path);
    expect(store.compareAndSet("first", "item", 0, { count: 1 }).ok).toBe(true);
    expect(store.compareAndSetMany("first", [{ key: "other", version: 0, value: 1 }, { key: "item", version: 0, value: 2 }])).toMatchObject({ ok: false, status: 409 });
    expect(store.get("first", "other")).toMatchObject({ ok: true, version: 0 });
    expect(store.get("second", "item")).toMatchObject({ ok: true, version: 0 });
    expect(openSharedPluginState(path).get("first", "item")).toMatchObject({ ok: true, version: 1, value: { count: 1 } });
    expect(store.compareAndSet("first", "__proto__", 0, {})).toMatchObject({ ok: false, status: 400 });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
