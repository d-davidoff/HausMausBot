import { t } from "@/lib/i18n";
import { dashboardSettingsAction, dashboardSettingsCard } from "../DashboardSettings";
import { TimeZoneControl } from "../TimeZoneControl";
import { useDashboardCalendar } from "./CalendarController";

export function DashboardTimeZone() {
  const calendar = useDashboardCalendar();

  return <section className={dashboardSettingsCard}>
    {calendar.connection === "checking" && <p role="status">{t("dashboard.calendar.loading")}</p>}
    {calendar.connection === "needs-setup" && <p className="text-sm text-ink-secondary">{t("dashboard.settings.zoneConnection")}</p>}
    {calendar.connection === "unavailable" && <p role="alert">{t("dashboard.calendar.unavailable")} <button type="button" className={dashboardSettingsAction} onClick={calendar.retry}>{t("dashboard.retry")}</button></p>}
    {calendar.selection && <TimeZoneControl timeZone={calendar.selection.timeZone ?? null} deviceZone={calendar.deviceZone} onChange={calendar.setTimeZone} />}
    {calendar.saving && <p role="status" className="text-sm text-ink-secondary">{t("dashboard.calendar.saving")}</p>}
    {calendar.saveError && <p role="alert">{t("dashboard.calendar.saveFailed")} <button type="button" className={dashboardSettingsAction} onClick={calendar.retrySave}>{t("dashboard.retry")}</button></p>}
  </section>;
}
