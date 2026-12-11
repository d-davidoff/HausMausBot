import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";

import { OwnedFile } from "../atomic.ts";
import { DASHBOARD_AGENDA_DAYS, DEFAULT_DASHBOARD_AGENDA_DAYS, type DashboardAgendaDays } from "../../shared/dashboard-calendar.ts";

type CalendarDisplayOptions = {
  timeZone?: string | null;
  daysToDisplay?: DashboardAgendaDays;
};

export interface CalendarPreferencesStore {
  selected(userId: string, accountId: string): string[];
  save(userId: string, accountId: string, calendarIds: readonly string[], options?: CalendarDisplayOptions): void;
  timeZone(userId: string, accountId: string): string | null;
  daysToDisplay(userId: string, accountId: string): DashboardAgendaDays;
}

const fileSchema = z.object({
  version: z.literal(1),
  selections: z.record(z.string(), z.record(z.string(), z.array(z.string().min(1).max(512)).max(50))),
  timeZones: z.record(z.string(), z.record(z.string(), z.string())).optional(),
  agendaDays: z.record(z.string(), z.record(z.string(), z.literal(DASHBOARD_AGENDA_DAYS))).optional(),
});

type Selections = Record<string, Record<string, string[]>>;

export function openCalendarPreferencesStore(path = ":memory:"): CalendarPreferencesStore {
  const memoryOnly = path === ":memory:";
  const file = memoryOnly ? null : new OwnedFile(path, { mode: 0o600 });
  const selections: Selections = {};
  const timeZones: Record<string, Record<string, string>> = {};
  const agendaDays: Record<string, Record<string, DashboardAgendaDays>> = {};

  if (file) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    if (existsSync(path)) {
      try {
        const raw = readFileSync(path, "utf8");
        const parsed = fileSchema.safeParse(JSON.parse(raw));
        if (parsed.success) {
          Object.assign(selections, parsed.data.selections);
          Object.assign(timeZones, parsed.data.timeZones ?? {});
          Object.assign(agendaDays, parsed.data.agendaDays ?? {});
          file.loaded(raw);
        }
      } catch {}
    }
  }

  return {
    selected(userId, accountId) {
      return [...(selections[userId]?.[accountId] ?? [])];
    },
    timeZone(userId, accountId) {
      return timeZones[userId]?.[accountId] ?? null;
    },
    daysToDisplay(userId, accountId) {
      return agendaDays[userId]?.[accountId] ?? DEFAULT_DASHBOARD_AGENDA_DAYS;
    },
    save(userId, accountId, calendarIds, { timeZone, daysToDisplay } = {}) {
      const nextTimeZones = structuredClone(timeZones);
      if (timeZone !== undefined) {
        if (timeZone === null) delete nextTimeZones[userId]?.[accountId];
        else (nextTimeZones[userId] ??= {})[accountId] = timeZone;
      }
      const unique = [...new Set(calendarIds)];
      const nextAccount = { ...selections[userId] };
      if (unique.length === 0) {
        delete nextAccount[accountId];
      } else {
        nextAccount[accountId] = unique;
      }
      const nextSelections: Selections = { ...selections };
      const nextAgendaDays = { ...agendaDays };
      if (daysToDisplay !== undefined) {
        nextAgendaDays[userId] = { ...agendaDays[userId], [accountId]: daysToDisplay };
      }
      if (Object.keys(nextAccount).length === 0) {
        delete nextSelections[userId];
      } else {
        nextSelections[userId] = nextAccount;
      }
      if (file) {
        file.write(`${JSON.stringify({ version: 1, selections: nextSelections, timeZones: nextTimeZones, agendaDays: nextAgendaDays }, null, 2)}\n`);
      }
      for (const key of Object.keys(selections)) delete selections[key];
      Object.assign(selections, nextSelections);
      for (const key of Object.keys(timeZones)) delete timeZones[key];
      Object.assign(timeZones, nextTimeZones);
      Object.assign(agendaDays, nextAgendaDays);
    },
  };
}
