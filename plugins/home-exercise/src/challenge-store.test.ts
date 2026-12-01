// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { completeChallenge, listChallenges } from "./challenge-store.ts";
import { addDays, dayInZone } from "./challenges.ts";

const challenge = { id: "9c40db0e-06e8-4547-a269-b5276b4cbe16", videoUrl: "https://www.instagram.com/reel/example/", videoTitle: "Exercise", startDate: "2026-03-28", days: 3, sessionMinutes: 10, timeZone: "Europe/Berlin", completedDates: ["2026-03-28"] };
afterEach(() => { delete window.mausbot; vi.useRealTimers(); });

it("loads shared challenges and preserves completion updates", async () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-03-29T12:00:00Z"));
  const data = new Map<string, { version: number; value: unknown }>([[`challenge:${challenge.id}`, { version: 1, value: challenge }]]);
  const request = async (params: Record<string, unknown>) => {
    if (params.action === "list") return { entries: [...data].map(([key, item]) => ({ key, ...item })) };
    if (params.action === "get") return data.get(params.key as string) ?? { version: 0 };
    const changes = params.action === "compare-and-set-many" ? params.changes as Array<{ key: string; version: number; value: unknown }> : [params as { key: string; version: number; value: unknown }];
    for (const change of changes) {
      if ((data.get(change.key)?.version ?? 0) !== change.version) throw new Error("Conflict");
      data.set(change.key, { version: change.version + 1, value: change.value });
    }
    return {};
  };
  window.mausbot = { sharedState: { request } } as unknown as NonNullable<Window["mausbot"]>;
  const [first, second] = await Promise.all([listChallenges(), listChallenges()]);
  expect(first).toEqual([challenge]);
  expect(second).toEqual([challenge]);
  await expect(completeChallenge(challenge, "2026-03-30", true)).rejects.toThrow("Future days");
  const updated = await completeChallenge(challenge, "2026-03-29", true);
  expect(updated.completedDates).toEqual(["2026-03-28", "2026-03-29"]);
  expect((await completeChallenge(updated, "2026-03-28", false)).completedDates).toEqual(["2026-03-29"]);
  await expect(completeChallenge(challenge, "2026-03-31", true)).rejects.toThrow();
});

it("uses calendar days across midnight, daylight saving and leap days", () => {
  expect(dayInZone("Europe/Berlin", new Date("2026-03-28T22:59:00Z"))).toBe("2026-03-28");
  expect(dayInZone("Europe/Berlin", new Date("2026-03-28T23:01:00Z"))).toBe("2026-03-29");
  expect(dayInZone("Europe/Berlin", new Date("2026-03-29T22:01:00Z"))).toBe("2026-03-30");
  expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
});
