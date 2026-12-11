import { useEffect, useState } from "react";
import type { CountdownSnapshot } from "../../../../shared/dashboard-countdowns";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import { useDashboardCalendar } from "../calendar/CalendarController";
import { dashboardSettingsCard } from "../DashboardSettings";
import type { DashboardWidgetProps, WidgetSetup } from "../widget";

const COUNTDOWN_WINDOW_DAYS = 30;

export function CountdownList({ view = "presentation", onSetupChange }: Partial<DashboardWidgetProps>) {
  const calendar = useDashboardCalendar();
  const [snapshot, setSnapshot] = useState<CountdownSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    setSnapshot(null);
    setFailed(false);
    setLoading(calendar.connection === "checking" || calendar.saving);
    if (calendar.connection !== "ready" || calendar.saving || calendar.saveError) return;
    let active = true;
    let pending: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function refresh(background = false) {
      if (!active || pending || (background && document.visibilityState === "hidden")) return;
      clearTimeout(timer);
      pending = new AbortController();
      if (!background) setLoading(true);
      try {
        const result = await api<CountdownSnapshot>(`/api/dashboard/countdowns?windowDays=${COUNTDOWN_WINDOW_DAYS}&timeZone=${encodeURIComponent(calendar.deviceZone)}`, { background, signal: pending.signal });
        if (!active) return;
        setSnapshot(result);
        setFailed(false);
      } catch {
        if (active) setFailed(true);
      } finally {
        pending = null;
        if (active) {
          setLoading(false);
          timer = setTimeout(() => void refresh(true), 300_000);
        }
      }
    }
    void refresh();
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(true); };
    const onOnline = () => void refresh(true);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      active = false;
      pending?.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [calendar.connection, calendar.revision, calendar.saving, calendar.saveError, calendar.deviceZone, calendar.timeZone, reload]);
  const status: WidgetSetup = calendar.connection !== "ready" ? calendar.connection
    : calendar.saving || loading ? "checking" : calendar.saveError || failed ? "unavailable"
    : snapshot?.calendars?.length === 0 ? "needs-setup" : snapshot ? "ready" : "checking";
  useEffect(() => { onSetupChange?.(status); }, [status, onSetupChange]);
  const retry = () => calendar.connection === "unavailable" ? calendar.retry() : setReload((value) => value + 1);
  const content = calendar.saveError
    ? <p role="alert">{t("dashboard.calendar.saveFailed")} <button className="ui-button ui-button-sm" onClick={calendar.retrySave}>{t("dashboard.retry")}</button></p>
    : <CountdownContent timeZone={calendar.timeZone} snapshot={snapshot} loading={loading} failed={failed || calendar.connection === "unavailable"} connected={calendar.connection !== "needs-setup"} onRetry={retry} />;
  if (view === "configuration") return <div className="space-y-4">
    <section className={dashboardSettingsCard}>
      <h3 className="text-[17px] font-semibold text-ink">{t("dashboard.settings.calendarSource")}</h3>
      <p className="text-sm text-ink-secondary">{t("dashboard.countdown.sourceHint")}</p>
      {snapshot?.calendars && (snapshot.calendars.length ? (
        <ul aria-label={t("dashboard.settings.calendarSource")} className="flex flex-wrap gap-2">
          {snapshot.calendars.map(({ id, name }) => {
            const color = calendar.selection?.calendars.find((entry) => entry.id === id)?.color ?? "var(--color-accent)";
            return <li key={id} className="ui-chip gap-1.5 text-ink" style={{ backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)` }}>
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
              <span className="truncate" title={name}>{name}</span>
            </li>;
          })}
        </ul>
      ) : <p className="text-sm text-ink-secondary">{t("dashboard.calendar.none")}</p>)}
      <p className="text-sm text-ink-secondary">
        {t("dashboard.countdown.window").split(/(\{marker\}|\{days\})/).map((part, index) => {
          if (part === "{marker}") return <code key={index} className="ui-code-chip">#countdown</code>;
          if (part === "{days}") return <strong key={index} className="font-semibold">{COUNTDOWN_WINDOW_DAYS}</strong>;
          return part;
        })}
      </p>
    </section>
    <section className="space-y-2">
      <h3 className="text-[17px] font-semibold text-ink">{t("publishedApps.card.preview")}</h3>
      {content}
    </section>
  </div>;
  return <section aria-label={t("dashboard.countdown.title")} className="flex w-fit min-w-0 max-w-full flex-col gap-3">
    {content}
  </section>;
}

export function CountdownContent({
  snapshot,
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  loading = false,
  failed = false,
  connected = true,
  onRetry,
}: {
  snapshot: CountdownSnapshot | null;
  timeZone?: string;
  loading?: boolean;
  failed?: boolean;
  connected?: boolean | null;
  onRetry?: () => void;
}) {
  if (connected === false) {
    return (
      <div role="status" className="text-sm text-ink-secondary">
        {t("dashboard.calendar.connectHint")}
      </div>
    );
  }

  if (loading && !snapshot) {
    return (
      <div aria-label={t("dashboard.countdown.loading")} className="flex w-fit max-w-full min-w-0 gap-2.5 overflow-x-auto overscroll-x-contain pb-1.5">
        {[0, 1, 2, 3].map((n) => (
          <div
            key={n}
            className="flex w-28 sm:w-32 shrink-0 flex-col justify-between rounded-xl border border-hairline p-3 min-h-[5.25rem] animate-pulse motion-reduce:animate-none"
          >
            <div className="h-3.5 w-3/4 rounded-full bg-ink/[0.1]" />
            <div className="mt-2">
              <div className="h-6 w-8 rounded bg-ink/[0.1]" />
              <div className="mt-0.5 h-2.5 w-6 rounded-full bg-ink/[0.07]" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (failed && !snapshot) {
    return (
      <div role="alert" className="text-sm text-ink-secondary">
        {t("dashboard.countdown.unavailable")}
        {onRetry && (
          <button type="button" className="ms-2 underline hover:text-ink" onClick={onRetry}>
            {t("dashboard.retry")}
          </button>
        )}
      </div>
    );
  }

  if (!snapshot || snapshot.items.length === 0) {
    return (
      <div role="status" className="text-sm text-ink-secondary">
        {t("dashboard.countdown.empty")}
      </div>
    );
  }

  return (
    <div>
      {failed && (
        <p role="status" className="mb-2 text-xs text-ink-secondary">
          {t("dashboard.countdown.stale", { time: new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(snapshot.updatedAt)) })}
          {onRetry && (
            <button type="button" className="ms-1.5 underline hover:text-ink" onClick={onRetry}>
              {t("dashboard.retry")}
            </button>
          )}
        </p>
      )}
      <ul aria-label={t("dashboard.countdown.title")} className="flex w-fit max-w-full min-w-0 gap-2.5 overflow-x-auto overscroll-x-contain pb-1.5">
        {snapshot.items.map((item) => (
          <li
            key={item.id}
            title={`${item.title} · ${item.targetDate}`}
            className="group relative flex w-32 sm:w-28 shrink-0 flex-col justify-between rounded-xl border border-hairline p-3"
          >
            <p className="line-clamp-1 text-xs sm:text-sm font-medium leading-tight text-ink">
              {item.title}
            </p>
            <div className="mt-2">
              <p className="text-2xl sm:text-3xl font-semibold leading-none tabular-nums text-ink">
                {item.daysRemaining === 0 ? t("dashboard.countdown.today") : item.daysRemaining}
              </p>
              {item.daysRemaining > 0 && (
                <p className="mt-0.5 text-xs text-ink-secondary">
                  {item.daysRemaining === 1 ? t("dashboard.countdown.day") : t("dashboard.countdown.days")}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
