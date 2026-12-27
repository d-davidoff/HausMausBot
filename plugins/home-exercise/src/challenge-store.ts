import { getMausbotBridge } from "../../sdk/index.ts";
import { canonicalVideoUrl } from "./links.ts";
import { addDays, dayInZone, type Challenge } from "./challenges.ts";

const PREFIX = "challenge:";
type Entry = { key: string; version: number; value: Challenge };
const versions = new Map<string, number>();

async function call(params: Record<string, unknown>): Promise<unknown> {
  const shared = getMausbotBridge().sharedState;
  if (!shared) throw new Error("Shared storage unavailable");
  return shared.request(params);
}

function valid(value: unknown): value is Challenge {
  if (!value || typeof value !== "object") return false;
  const item = value as Challenge;
  if (typeof item.id !== "string" || typeof item.videoUrl !== "string" || canonicalVideoUrl(item.videoUrl) !== item.videoUrl || typeof item.videoTitle !== "string" || !item.videoTitle.trim() || item.videoTitle.length > 120 || typeof item.startDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(item.startDate) || !Number.isInteger(item.days) || item.days < 1 || item.days > 365 || !Number.isInteger(item.sessionMinutes) || item.sessionMinutes < 1 || item.sessionMinutes > 180 || typeof item.timeZone !== "string" || !Array.isArray(item.completedDates) || item.completedDates.some((date) => typeof date !== "string")) return false;
  try { dayInZone(item.timeZone); return addDays(item.startDate, 0) === item.startDate; } catch { return false; }
}

export async function listChallenges(): Promise<Challenge[]> {
  const result = await call({ action: "list" }) as { entries: Entry[] };
  if (!Array.isArray(result.entries)) throw new Error("Invalid shared state");
  const records = result.entries.filter((entry) => entry.key.startsWith(PREFIX) && valid(entry.value));
  for (const entry of records) versions.set(entry.key, entry.version);
  return records.map((entry) => entry.value);
}

export async function createChallenge(challenge: Challenge): Promise<Challenge> {
  if (!valid(challenge) || challenge.startDate < dayInZone(challenge.timeZone)) throw new Error("Invalid challenge");
  const key = PREFIX + challenge.id;
  try {
    await call({ action: "compare-and-set", key, version: 0, value: challenge });
    versions.set(key, 1);
  } catch (error) {
    const current = await call({ action: "get", key }) as { version: number; value?: Challenge };
    if (!current.value || !valid(current.value)) throw error;
    const { completedDates: _completedDates, ...original } = current.value;
    const { completedDates: _requestedDates, ...requested } = challenge;
    if (JSON.stringify(original) !== JSON.stringify(requested)) throw error;
    versions.set(key, current.version);
    return current.value;
  }
  return challenge;
}

export async function completeChallenge(challenge: Challenge, date: string, completed: boolean): Promise<Challenge> {
  const key = PREFIX + challenge.id;
  const version = versions.get(key);
  if (version === undefined) throw new Error("Challenge unavailable");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || addDays(date, 0) !== date || date < challenge.startDate || date >= addDays(challenge.startDate, challenge.days)) throw new Error("Date is outside the challenge");
  if (date > dayInZone(challenge.timeZone)) throw new Error("Future days cannot be updated");
  const completedDates = challenge.completedDates.filter((entry) => entry !== date);
  if (completed) completedDates.push(date);
  const updated = { ...challenge, completedDates: completedDates.sort() };
  await call({ action: "compare-and-set", key, version, value: updated });
  versions.set(key, version + 1);
  return updated;
}

export async function removeChallenge(challenge: Challenge): Promise<void> {
  const key = PREFIX + challenge.id;
  await call({ action: "delete", key });
  versions.delete(key);
}

export async function restoreChallenge(challenge: Challenge): Promise<void> {
  const key = PREFIX + challenge.id;
  await call({ action: "compare-and-set", key, version: 0, value: challenge });
  versions.set(key, 1);
}
