import { useId } from "react";
import { Select } from "@/components/Select";
import { t } from "@/lib/i18n";
import { DASHBOARD_AGENDA_DAYS } from "../../../../shared/dashboard-calendar";
import { dashboardSettingsCard } from "../DashboardSettings";
import { CalendarConfig } from "../calendar/CalendarConfig";
import { useDashboardCalendar } from "../calendar/CalendarController";
import { GoogleCalendarConnection } from "../calendar/GoogleCalendarConnection";

export function AgendaSettings() {
  const calendar = useDashboardCalendar();
  const calendarsLabel = useId();
  const daysLabel = useId();
  return <div className="space-y-4">
    <section aria-label={t("dashboard.settings.calendarProvider")} className={dashboardSettingsCard}>
      <h3 className="text-[17px] font-semibold text-ink">{t("dashboard.settings.calendarProvider")}</h3>
      <GoogleCalendarConnection />
      {calendar.selection && <div role="group" aria-labelledby={calendarsLabel} className="space-y-1 border-t border-hairline pt-3">
        <h4 id={calendarsLabel} className="text-sm font-medium text-ink">{t("dashboard.settings.visibleCalendars")}</h4>
        <CalendarConfig calendars={calendar.selection.calendars} selectedIds={calendar.selectedIds} onToggle={calendar.toggle} />
      </div>}
    </section>
    <section aria-label={t("dashboard.settings.displayOptions")} className={dashboardSettingsCard}>
      <h3 className="text-[17px] font-semibold text-ink">{t("dashboard.settings.displayOptions")}</h3>
      <div className="flex items-center gap-4 text-sm text-ink">
        <span id={daysLabel}>{t("dashboard.settings.daysToDisplay")}</span>
        <Select aria-labelledby={daysLabel} variant="pill" className="flex-1" value={calendar.daysToDisplay} disabled={!calendar.selection} onChange={(event) => {
          const value = DASHBOARD_AGENDA_DAYS.find((days) => String(days) === event.target.value);
          if (value !== undefined) calendar.setDaysToDisplay(value);
        }}>
          {DASHBOARD_AGENDA_DAYS.map((days) => <option key={days} value={days}>
            {t(days === 1 ? "dashboard.settings.oneDay" : "dashboard.settings.dayCount", { count: days })}
          </option>)}
        </Select>
      </div>
    </section>
    {calendar.saving && <p role="status" className="text-sm text-ink-secondary">{t("dashboard.settings.agendaSaving")}</p>}
    {calendar.saveError && <p role="alert" className="text-sm text-danger">
      {t("dashboard.settings.agendaSaveFailed")} <button type="button" className="ui-button ui-button-sm" onClick={calendar.retrySave}>{t("dashboard.retry")}</button>
    </p>}
  </div>;
}
