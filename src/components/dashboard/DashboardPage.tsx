import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Settings } from "lucide-react";
import { useActiveLocale } from "@/lib/use-active-locale";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { useStoreDispatch } from "@/state/store-select";
import type { Bot } from "@/state/store";
import { DASHBOARD_WIDGET_IDS, type DashboardWidgetId, type DashboardWidgetVisibility } from "../../../shared/wire";
import { DateTimeDisplay } from "./clock/DateTimeDisplay";
import { CalendarProvider } from "./calendar/CalendarController";
import { CalendarAgenda } from "./agenda/CalendarAgenda";
import { CountdownList } from "./countdown/CountdownList";
import { TodayTasks } from "./tasks/TodayTasks";
import { DashboardPhotoBackground, PhotoFrameConfiguration } from "./PhotoFramePlugin";
import { DashboardTimeZone } from "./calendar/DashboardTimeZone";
import { TimeZoneControl } from "./TimeZoneControl";
import {
  DashboardAppearanceSettings, DashboardSettingsHeading, DashboardSettingsNavigation, DashboardWidgetSwitch, dashboardSettingsCard, type DashboardSection,
} from "./DashboardSettings";
import type { DashboardView, DashboardWidget, WidgetSetup } from "./widget";

const widgets: readonly DashboardWidget[] = [
  { id: "agenda", slot: "agenda", Component: CalendarAgenda },
  { id: "tasks", slot: "tasks", Component: TodayTasks },
  { id: "countdown", slot: "countdown", Component: CountdownList },
];
const slots = {
  agenda: "md:col-start-1 md:row-start-1 md:row-span-3 md:overflow-y-auto md:overscroll-contain",
  tasks: "md:col-start-2 md:row-start-2 md:w-fit md:max-w-full md:justify-self-end md:self-start md:overflow-y-auto md:overscroll-contain lg:col-start-4",
  countdown: "md:col-start-2 md:row-start-3 lg:col-span-3",
};

export function DashboardShell({ registry = widgets, botId, title, visibility, onVisibilityChange, clockTimeZone = null, onClockTimeZoneChange }: {
  registry?: readonly DashboardWidget[];
  botId?: string;
  title?: string;
  visibility?: DashboardWidgetVisibility;
  onVisibilityChange?: (widget: DashboardWidgetId, visible: boolean) => void;
  clockTimeZone?: string | null;
  onClockTimeZoneChange?: (timeZone: string | null) => void;
}) {
  useActiveLocale();
  const [view, setView] = useState<DashboardView | null>(null);
  const [section, setSection] = useState<DashboardSection>("agenda");
  const [visitedPhotos, setVisitedPhotos] = useState(false);
  const [photos, setPhotos] = useState<WidgetSetup>("checking");
  const [statuses, setStatuses] = useState<Record<string, WidgetSetup>>({});
  const configureButton = useRef<HTMLButtonElement>(null);
  const doneButton = useRef<HTMLButtonElement>(null);
  const settingsContent = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);
  const report = useCallback((id: string, status: WidgetSetup) => {
    setStatuses((current) => current[id] === status ? current : { ...current, [id]: status });
  }, []);
  const reporters = useMemo(() => Object.fromEntries(registry.map(({ id }) => [id, (status: WidgetSetup) => report(id, status)])), [registry, report]);
  useEffect(() => {
    if (view !== null) return;
    const values = registry.filter(({ slot }) => visibility?.[slot] !== false).map(({ id }) => statuses[id] ?? "checking");
    if (botId && visibility?.photos !== false) values.push(photos);
    if (values.length === 0 || values.includes("ready")) setView("presentation");
    else if (values.every((status) => status !== "checking")) setView("configuration");
  }, [botId, photos, registry, statuses, view, visibility]);
  const currentView = view ?? "presentation";
  const configuring = currentView === "configuration";
  useEffect(() => {
    if (!restoreFocus.current) return;
    restoreFocus.current = false;
    (configuring ? doneButton : configureButton).current?.focus();
  }, [configuring]);
  function changeView(next: DashboardView) {
    restoreFocus.current = true;
    if (next === "presentation") setVisitedPhotos(false);
    else if (section === "photos") setVisitedPhotos(true);
    setView(next);
  }
  function selectSection(next: DashboardSection) {
    setSection(next);
    if (next === "photos") setVisitedPhotos(true);
    if (settingsContent.current) settingsContent.current.scrollTop = 0;
  }
  const setupBySlot = Object.fromEntries(registry.filter(({ slot }) => visibility?.[slot] !== false).map(({ id, slot }) => [slot, statuses[id]]));
  const currentWidget = DASHBOARD_WIDGET_IDS.find((id) => id === section);
  return <div data-dashboard-view={currentView} aria-label={t("dashboard.title")} className="relative isolate flex h-full min-h-0 w-full flex-col">
    {botId && !configuring && visibility?.photos !== false && <DashboardPhotoBackground key={botId} botId={botId} onSetupChange={setPhotos} />}
    <div className={cn("relative z-10 min-h-0 flex-1 overscroll-contain",
      configuring ? "@container/dashboard mt-14 flex flex-col overflow-hidden px-3 pb-3 sm:px-4"
        : "overflow-y-auto p-4 pt-16 max-md:pb-16 md:overflow-hidden")}>
      {view === null && <p role="status" className="mb-4 text-sm text-ink-secondary">{t("dashboard.checking")}</p>}
      <div className={configuring ? "mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col rounded-xl bg-panel p-3 @2xl/dashboard:p-6" : "contents"}>
        {configuring && <header className="flex items-center justify-between gap-4 border-b border-hairline pb-3 @2xl/dashboard:pb-4">
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-[-0.01em] text-ink" title={title}>{title || t("dashboard.title")}</h1>
            <p className="text-sm text-ink-secondary">{t("dashboard.configuration")}</p>
          </div>
          <button ref={doneButton} type="button" className="ui-button ui-button-lg ui-button-pill ui-button-primary" onClick={() => changeView("presentation")}>{t("common.done")}</button>
        </header>}
        <div className={configuring ? "mt-3 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain @2xl/dashboard:mt-4 @2xl/dashboard:grid @2xl/dashboard:grid-cols-[minmax(10rem,1fr)_minmax(0,3fr)] @2xl/dashboard:gap-5 @2xl/dashboard:overflow-hidden" : "contents"}>
          {configuring && <DashboardSettingsNavigation active={section} onSelect={selectSection} hasPhotos={Boolean(botId)}
            statuses={{ ...setupBySlot, photos: visibility?.photos !== false ? photos : undefined }} />}
          <div ref={settingsContent} className={cn(configuring
            ? "min-w-0 @2xl/dashboard:min-h-0 @2xl/dashboard:overflow-y-auto @2xl/dashboard:overscroll-contain @2xl/dashboard:pe-1"
            : "grid min-w-0 grid-cols-1 gap-4 md:h-full md:grid-cols-2 md:grid-rows-[auto_minmax(0,1fr)_auto] lg:grid-cols-4")}>
            {configuring && <DashboardSettingsHeading section={section} action={currentWidget &&
              <DashboardWidgetSwitch widget={currentWidget} checked={visibility?.[currentWidget] !== false}
                onChange={onVisibilityChange && ((visible) => onVisibilityChange(currentWidget, visible))} />} />}
            {!configuring && visibility?.clock !== false && <div className={cn("min-w-0 dashboard-photo-surface rounded-xl md:col-start-2 md:row-start-1 md:justify-self-end lg:col-span-2 lg:col-start-3", botId && "w-fit")}>
              <DateTimeDisplay timeZone={clockTimeZone ?? undefined} />
            </div>}
            {registry.map(({ id, slot, Component }) => (!configuring && visibility?.[slot] === false) ? null : <div key={id} className={cn(
              "min-h-0 min-w-0",
              configuring ? section !== slot && "hidden" : [
                slots[slot],
                slot === "countdown" ? "dashboard-photo-countdowns w-fit max-w-full justify-self-start" : "dashboard-photo-surface w-full rounded-xl border border-hairline p-4",
                slot === "tasks" && "md:w-fit",
              ],
            )}>
              <Component view={currentView} onSetupChange={reporters[id]} />
            </div>)}
            {configuring && section === "general" && <DashboardTimeZone />}
            {configuring && section === "appearance" && <DashboardAppearanceSettings />}
            {configuring && section === "clock" && <div className={dashboardSettingsCard}>
              <TimeZoneControl timeZone={clockTimeZone} onChange={onClockTimeZoneChange} />
            </div>}
            {botId && configuring && visitedPhotos && <div className={cn(section !== "photos" && "hidden")}><PhotoFrameConfiguration key={botId} botId={botId} inDashboardSettings /></div>}
          </div>
        </div>
      </div>
    </div>
    {!configuring && <button ref={configureButton} type="button" aria-label={t("dashboard.configure")} title={t("dashboard.configure")} className="ui-icon-button absolute bottom-3 end-3 z-10 size-10 rounded-full bg-card" onClick={() => changeView("configuration")}>
      <Settings aria-hidden="true" size={18} />
    </button>}
  </div>;
}

export default function DashboardPage({ bot }: { bot: Bot }) {
  const dispatch = useStoreDispatch();
  const ownerOrAdmin = useOwnerOrAdmin();
  const canEdit = ownerOrAdmin || bot.yourAccess === "edit";
  const changeVisibility = (widget: DashboardWidgetId, visible: boolean) => {
    dispatch({ type: "updateBot", botId: bot.id, patch: { dashboardWidgets: { [widget]: visible } } });
  };
  const changeClockTimeZone = (timeZone: string | null) => {
    dispatch({ type: "updateBot", botId: bot.id, patch: { dashboardClockTimeZone: timeZone } });
  };
  return <CalendarProvider>
    <DashboardShell botId={bot.id} title={bot.title || bot.name} visibility={bot.dashboardWidgets}
      onVisibilityChange={canEdit ? changeVisibility : undefined} clockTimeZone={bot.dashboardClockTimeZone}
      onClockTimeZoneChange={canEdit ? changeClockTimeZone : undefined} />
  </CalendarProvider>;
}
