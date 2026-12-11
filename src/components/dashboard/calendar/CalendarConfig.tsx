import { Check } from "lucide-react";
import { t } from "@/lib/i18n";
import type { DashboardCalendarChoice } from "../../../../shared/dashboard-calendar";

export function CalendarConfig({ calendars, selectedIds, onToggle }: {
  calendars: DashboardCalendarChoice[];
  selectedIds: readonly string[];
  onToggle(id: string): void;
}) {
  return <div className="flex flex-col gap-1">
    {calendars.length === 0 && <p className="text-sm text-ink-secondary">{t("dashboard.calendar.none")}</p>}
    {calendars.map((calendar) => <label key={calendar.id} className="flex min-h-8 cursor-pointer items-center gap-2 rounded-lg text-sm text-ink hover:bg-ink/[0.06] touch:min-h-11">
      <input type="checkbox" checked={selectedIds.includes(calendar.id)} onChange={() => onToggle(calendar.id)} className="peer sr-only" />
      <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded-full border border-ink/35 text-transparent peer-checked:border-transparent peer-checked:bg-ink peer-checked:text-app peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus">
        <Check size={14} />
      </span>
      <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: calendar.color ?? "var(--color-accent)" }} />
      <span className="min-w-0 flex-1 truncate" title={calendar.name}>{calendar.name}</span>
      {calendar.primary && <span className="shrink-0 text-xs text-ink-secondary">{t("dashboard.calendar.primary")}</span>}
    </label>)}
  </div>;
}
