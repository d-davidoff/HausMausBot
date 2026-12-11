import type { ReactNode } from "react";
import { CalendarDays, Clock, Hourglass, Image, LayoutTemplate, SlidersHorizontal, SquareCheck, type LucideIcon } from "lucide-react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { useStoreDispatch } from "@/state/store-select";
import type { DashboardWidgetId } from "../../../shared/wire";
import { Switch } from "../SettingsPrimitives";
import type { WidgetSetup } from "./widget";

const sections = {
  general: { label: "dashboard.settings.general", icon: SlidersHorizontal },
  appearance: { label: "dashboard.settings.appearance", icon: LayoutTemplate },
  agenda: { label: "dashboard.agenda.title", icon: CalendarDays },
  countdown: { label: "dashboard.countdown.title", icon: Hourglass },
  tasks: { label: "dashboard.settings.tasks", icon: SquareCheck },
  photos: { label: "dashboard.settings.photos", icon: Image },
  clock: { label: "dashboard.settings.clock", icon: Clock },
} as const satisfies Record<string, { label: Parameters<typeof t>[0]; icon: LucideIcon }>;

const visibilityLabels = {
  agenda: "dashboard.settings.showAgenda",
  countdown: "dashboard.settings.showCountdowns",
  tasks: "dashboard.settings.showTasks",
  photos: "dashboard.settings.showPhotos",
  clock: "dashboard.settings.showClock",
} as const satisfies Record<DashboardWidgetId, Parameters<typeof t>[0]>;

export type DashboardSection = keyof typeof sections;

export const dashboardSettingsCard = "min-w-0 space-y-3 rounded-xl border border-hairline p-4";
export const dashboardSettingsAction = "ui-button ui-button-md ui-button-pill";

export function DashboardSettingsNavigation({ active, onSelect, statuses, hasPhotos }: {
  active: DashboardSection;
  onSelect: (section: DashboardSection) => void;
  statuses: Partial<Record<DashboardSection, WidgetSetup>>;
  hasPhotos: boolean;
}) {
  const item = (id: DashboardSection) => {
    const { label, icon: Icon } = sections[id];
    return <button key={id} type="button" aria-current={active === id ? "page" : undefined} onClick={() => onSelect(id)}
      className={cn(
        "flex min-h-9 min-w-0 items-center gap-2 rounded-lg px-2 text-start text-sm font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus touch:min-h-11",
        active === id ? "bg-accent/[0.12] text-accent-text" : "text-ink-secondary hover:bg-ink/[0.06] hover:text-ink",
      )}>
      <Icon aria-hidden="true" size={16} className="shrink-0" />
      <span className="min-w-0 flex-1 truncate" title={t(label)}>{t(label)}</span>
      {statuses[id] === "ready" && <span className="size-1.5 shrink-0 rounded-full bg-success" aria-hidden="true" />}
    </button>;
  };
  return <nav aria-label={t("dashboard.configuration")} className="flex flex-col gap-2 border-b border-hairline pb-3 @2xl/dashboard:min-h-0 @2xl/dashboard:gap-5 @2xl/dashboard:overflow-y-auto @2xl/dashboard:border-b-0 @2xl/dashboard:border-e @2xl/dashboard:pe-4">
    <div className="grid grid-cols-2 gap-1 @2xl/dashboard:grid-cols-1">
      <p className="col-span-full hidden px-2 text-xs font-medium text-ink-secondary @2xl/dashboard:block">{t("dashboard.settings.preferences")}</p>
      {item("general")}
      {item("appearance")}
    </div>
    <div className="grid grid-cols-2 gap-1 @2xl/dashboard:grid-cols-1">
      <p className="col-span-full hidden px-2 text-xs font-medium text-ink-secondary @2xl/dashboard:block">{t("dashboard.settings.widgets")}</p>
      {item("agenda")}
      {item("countdown")}
      {item("tasks")}
      {hasPhotos && item("photos")}
      {item("clock")}
    </div>
  </nav>;
}

export function DashboardWidgetSwitch({ widget, checked, onChange }: {
  widget: DashboardWidgetId;
  checked: boolean;
  onChange?: (visible: boolean) => void;
}) {
  return <Switch aria-label={t(visibilityLabels[widget])} checked={checked} disabled={!onChange} onClick={() => onChange?.(!checked)} />;
}

export function DashboardSettingsHeading({ section, action }: { section: DashboardSection; action?: ReactNode }) {
  return <header className="mb-4 space-y-1">
    <div className="flex min-w-0 items-center justify-between gap-3">
      <h2 className="flex min-w-0 items-center gap-2 text-xl font-semibold tracking-[-0.01em] text-ink">
        {section === "agenda" && <CalendarDays size={16} aria-hidden="true" className="shrink-0" />}
        {t(sections[section].label)}
      </h2>
      {action}
    </div>
    {section === "agenda" && <p className="text-sm text-ink-secondary">{t("dashboard.settings.agendaDescription")}</p>}
  </header>;
}

export function DashboardAppearanceSettings() {
  const dispatch = useStoreDispatch();
  return <div className={dashboardSettingsCard}>
    <p className="text-sm text-ink-secondary">{t("dashboard.settings.themeDescription")}</p>
    <button type="button" className={dashboardSettingsAction}
      onClick={() => dispatch({ type: "toggleAppSettings", open: true, section: "appearance" })}>
      {t("dashboard.settings.openAppearance")}
    </button>
  </div>;
}
