export const DASHBOARD_AGENDA_DAYS = [1, 2, 3, 4, 5] as const;
export type DashboardAgendaDays = (typeof DASHBOARD_AGENDA_DAYS)[number];
export const DEFAULT_DASHBOARD_AGENDA_DAYS: DashboardAgendaDays = 3;

/** The fields a native agenda displays. All-day boundaries are ISO calendar dates with an exclusive end. */
export interface DashboardAgendaEvent {
  id: string;
  calendarId: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  color?: string;
}

/** One calendar date in the dashboard's time zone. */
export interface DashboardAgendaDay {
  date: string;
  events: DashboardAgendaEvent[];
}

export interface DashboardCalendarChoice {
  id: string;
  name: string;
  primary: boolean;
  color?: string;
}
