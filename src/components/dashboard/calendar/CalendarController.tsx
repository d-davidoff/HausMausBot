import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { DEFAULT_DASHBOARD_AGENDA_DAYS, type DashboardAgendaDays, type DashboardCalendarChoice } from "../../../../shared/dashboard-calendar";
import { preloadConnectedApps } from "@/lib/connected-apps";
import { hasActiveConnection } from "@/lib/connector-status";
import { api } from "@/state/api";
import { useStoreSelector } from "@/state/store-select";
import type { WidgetSetup } from "../widget";

type CalendarSelection = {
  calendars: DashboardCalendarChoice[];
  selectedCalendarIds: string[];
  cacheScope?: string;
  timeZone?: string | null;
  daysToDisplay?: DashboardAgendaDays;
};

const initialDraft = { calendarIds: [] as string[], timeZone: null as string | null, daysToDisplay: DEFAULT_DASHBOARD_AGENDA_DAYS };

function useCalendarController() {
  const pluginsOpen = useStoreSelector((state) => state.pluginsOpen);
  const [deviceZone, setDeviceZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  useEffect(() => {
    const update = () => setDeviceZone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    return () => { document.removeEventListener("visibilitychange", update); window.removeEventListener("focus", update); };
  }, []);
  const [selection, setSelection] = useState<CalendarSelection | null>(null);
  const [draft, setDraft] = useState(initialDraft);
  const latestDraft = useRef(initialDraft);
  const [connection, setConnection] = useState<WidgetSetup>("checking");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [reload, setReload] = useState(0);
  const generation = useRef(0);
  const saveRevision = useRef(0);
  const queue = useRef(Promise.resolve());

  useEffect(() => {
    const epoch = ++generation.current;
    const controller = new AbortController();
    setConnection("checking");
    setSelection(null);
    setDraft(initialDraft);
    latestDraft.current = initialDraft;
    setSaving(false);
    setSaveError(false);
    void (async () => {
      try {
        const inventory = await preloadConnectedApps(true);
        if (controller.signal.aborted) return;
        if (!inventory.authoritative || inventory.refused) {
          setConnection("unavailable");
          return;
        }
        if (!hasActiveConnection(inventory.services.googlecalendar)) {
          setConnection("needs-setup");
          return;
        }
        const result = await api<CalendarSelection>("/api/dashboard/calendar-agenda", { signal: controller.signal });
        if (controller.signal.aborted) return;
        setSelection(result);
        const next = {
          calendarIds: result.selectedCalendarIds,
          timeZone: result.timeZone ?? null,
          daysToDisplay: result.daysToDisplay ?? DEFAULT_DASHBOARD_AGENDA_DAYS,
        };
        latestDraft.current = next;
        setDraft(next);
        setConnection("ready");
        setRevision((value) => value + 1);
      } catch {
        if (!controller.signal.aborted) setConnection("unavailable");
      }
    })();
    return () => {
      controller.abort();
      if (generation.current === epoch) generation.current++;
    };
  }, [pluginsOpen, reload]);

  const persist = (next: typeof initialDraft) => {
    const epoch = generation.current;
    const version = ++saveRevision.current;
    latestDraft.current = next;
    setDraft(next);
    setSaving(true);
    setSaveError(false);
    queue.current = queue.current.then(async () => {
      if (generation.current !== epoch) return;
      try {
        await api("/api/dashboard/calendar-agenda", { method: "PUT", body: JSON.stringify(next) });
        if (generation.current !== epoch || saveRevision.current !== version) return;
        setSelection((current) => current && {
          ...current,
          selectedCalendarIds: next.calendarIds,
          timeZone: next.timeZone,
          daysToDisplay: next.daysToDisplay,
        });
        setRevision((value) => value + 1);
      } catch {
        if (generation.current === epoch && saveRevision.current === version) setSaveError(true);
      } finally {
        if (generation.current === epoch && saveRevision.current === version) setSaving(false);
      }
    });
  };
  const toggle = (id: string) => {
    const { calendarIds } = latestDraft.current;
    const next = calendarIds.includes(id) ? calendarIds.filter((value) => value !== id) : [...calendarIds, id];
    persist({ ...latestDraft.current, calendarIds: next });
  };
  const setTimeZone = (timeZone: string | null) => persist({ ...latestDraft.current, timeZone });
  const setDaysToDisplay = (daysToDisplay: DashboardAgendaDays) => persist({ ...latestDraft.current, daysToDisplay });
  const setup: WidgetSetup = connection !== "ready" ? connection
    : saving ? "checking" : saveError ? "unavailable"
    : selection?.selectedCalendarIds.length ? "ready" : "needs-setup";
  return {
    selection, selectedIds: draft.calendarIds, daysToDisplay: draft.daysToDisplay,
    connection, setup, saving, saveError, revision, toggle, setTimeZone, setDaysToDisplay, deviceZone, timeZone: selection?.timeZone ?? deviceZone,
    retrySave: () => persist(latestDraft.current), retry: () => setReload((value) => value + 1),
  };
}

const CalendarContext = createContext<ReturnType<typeof useCalendarController> | null>(null);

export function CalendarProvider({ children }: { children: ReactNode }) {
  const controller = useCalendarController();
  return <CalendarContext.Provider value={controller}>{children}</CalendarContext.Provider>;
}

export function useDashboardCalendar() {
  const controller = useContext(CalendarContext);
  if (!controller) throw new Error("Calendar widgets require CalendarProvider");
  return controller;
}
