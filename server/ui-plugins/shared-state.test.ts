import { mkdtempSync, readFileSync, rmSync } from "node:fs";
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

it("deletes records from persisted shared state", () => {
  const dir = mkdtempSync(join(tmpdir(), "shared-plugin-delete-"));
  try {
    const path = join(dir, "state.json");
    const store = openSharedPluginState(path);
    expect(store.compareAndSet("exercise", "challenge:1", 0, { progress: 1 }).ok).toBe(true);
    expect(store.delete("exercise", "challenge:1").ok).toBe(true);
    expect(store.list("exercise").entries).toEqual([]);
    expect(JSON.parse(readFileSync(path, "utf8")).plugins.exercise).toEqual({});
    expect(openSharedPluginState(path).get("exercise", "challenge:1")).toEqual({ ok: true, version: 0, value: undefined });
    expect(store.delete("exercise", "challenge:1").ok).toBe(true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it("frees shared-state capacity when an entry is deleted", () => {
  const store = openSharedPluginState();
  for (let index = 0; index < 200; index++) {
    expect(store.compareAndSet("exercise", `challenge:${index}`, 0, index).ok).toBe(true);
  }
  expect(store.compareAndSet("exercise", "extra", 0, true)).toMatchObject({ ok: false, status: 400 });
  expect(store.delete("exercise", "challenge:0").ok).toBe(true);
  expect(store.compareAndSet("exercise", "extra", 0, true).ok).toBe(true);
  expect(store.list("exercise").entries).toHaveLength(200);
});
