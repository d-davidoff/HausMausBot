import { ChevronRight, CircleCheck } from "lucide-react";
import { t } from "@/lib/i18n";
import { openPluginsPanel } from "@/lib/plugins-link";
import { useStoreDispatch } from "@/state/store-select";
import { ServiceIcon, type IconCard } from "../../ServiceIcon";
import { useDashboardCalendar } from "./CalendarController";

const GOOGLE_CALENDAR: IconCard = {
  slug: "googlecalendar",
  label: "Google Calendar",
  logo: null,
  domain: "calendar.google.com",
};

export function GoogleCalendarConnection() {
  const dispatch = useStoreDispatch();
  const { connection, retry } = useDashboardCalendar();
  const openApps = () => openPluginsPanel(dispatch, { surface: "apps", search: "Google Calendar" });
  const needsSetup = connection === "needs-setup";

  return <div data-dashboard-connect="googlecalendar" className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-3">
        <ServiceIcon card={GOOGLE_CALENDAR} className="size-10 shrink-0" />
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium text-ink">{GOOGLE_CALENDAR.label}</p>
          {connection === "ready" && <p className="flex items-center gap-1 text-xs text-success">
            <CircleCheck size={14} aria-hidden="true" />{t("connectors.card.connected")}
          </p>}
          {connection === "checking" && <p role="status" className="text-xs text-ink-secondary">{t("dashboard.calendar.loading")}</p>}
          {needsSetup && <p className="text-xs text-ink-secondary">{t("decider.status.notConnected")}</p>}
        </div>
      </div>
      {connection !== "checking" && <button type="button" className="ui-button ui-button-md ui-button-ghost"
        onClick={openApps} aria-label={t(needsSetup ? "dashboard.settings.connectCalendar" : "dashboard.settings.manageCalendar")}>
        {t(needsSetup ? "connectors.action.connect" : "dashboard.settings.manageConnection")}
        <ChevronRight size={16} aria-hidden="true" className="rtl:-scale-x-100" />
      </button>}
    </div>
    {connection === "unavailable" && <p role="alert" className="text-sm text-ink-secondary">
      {t("dashboard.calendar.unavailable")} <button type="button" className="ui-button ui-button-sm" onClick={retry}>{t("dashboard.retry")}</button>
    </p>}
  </div>;
}
