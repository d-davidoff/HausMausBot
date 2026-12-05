import { useDashboardCalendar } from "./CalendarController";
import { appCatalogMemory } from "@/lib/app-catalog-cache";
import { useStoreDispatch } from "@/state/store-select";
import { AppTileView, type AppTileActions } from "../../AppTile";
import type { ToolkitCard } from "../../ServiceIcon";

const FALLBACK_CARD: ToolkitCard = {
  slug: "googlecalendar",
  label: "Google Calendar",
  blurb: "",
  logo: null,
  domain: "calendar.google.com",
};

export function GoogleCalendarConnection() {
  const dispatch = useStoreDispatch();
  const { connection } = useDashboardCalendar();
  if (connection !== "needs-setup") return null;

  const card = appCatalogMemory()?.cards.find((item) => item.slug === "googlecalendar") ?? FALLBACK_CARD;
  const openApps = () => dispatch({ type: "togglePlugins", open: true, surface: "apps" });
  const doNothing = () => undefined;
  const actions: AppTileActions = {
    connect: openApps,
    chooseWhom: openApps,
    openUrl: openApps,
    toggleAlias: openApps,
    setAliasDraft: doNothing,
    aliasRequired: doNothing,
    changeBots: doNothing,
    disconnect: doNothing,
    openBotApps: doNothing,
  };

  return (
    <div data-dashboard-connect="googlecalendar">
      <AppTileView
        card={card}
        serviceStatus={{ connected: false }}
        whom={null}
        pendingUrl={undefined}
        aliasDraft={null}
        busy={false}
        configured
        inventoryPhase="ready"
        mode={appCatalogMemory()?.mode ?? "managed"}
        policy={undefined}
        usedBy={[]}
        limited={[]}
        canChangeBots={false}
        actions={actions}
      />
    </div>
  );
}
