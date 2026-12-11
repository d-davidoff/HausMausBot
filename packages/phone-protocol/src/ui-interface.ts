export const BUILTIN_UI_INTERFACE_LAYOUTS = ["dashboard", "cheat-sheet", "custom", "website"] as const;
export const UI_INTERFACE_LAYOUTS = BUILTIN_UI_INTERFACE_LAYOUTS;
export type BuiltinUiInterfaceLayout = (typeof BUILTIN_UI_INTERFACE_LAYOUTS)[number];
export const UI_INTERFACE_PLUGIN_PREFIX = "plugin:";
export const UI_PLUGIN_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
export type UiInterfacePluginLayout = `plugin:${string}`;
export type UiInterfaceAppLayout = `app:${string}:${string}:${string}`;
export type UiInterfaceLayout = BuiltinUiInterfaceLayout | UiInterfacePluginLayout | UiInterfaceAppLayout;

export function appLayoutId(botId: string, threadId: string, messageId: string): UiInterfaceAppLayout {
  return `app:${botId}:${threadId}:${messageId}`;
}

export function parseAppLayout(value: unknown): { botId: string; threadId: string; messageId: string } | null {
  if (typeof value !== "string") return null;
  const match = /^app:([\w-]{1,128}):([\w-]{1,128}):([\w-]{1,128})$/.exec(value);
  return match ? { botId: match[1]!, threadId: match[2]!, messageId: match[3]! } : null;
}

export function pluginLayoutId(pluginId: string): UiInterfacePluginLayout {
  return `${UI_INTERFACE_PLUGIN_PREFIX}${pluginId}`;
}

export function parsePluginLayout(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith(UI_INTERFACE_PLUGIN_PREFIX)) return null;
  const id = value.slice(UI_INTERFACE_PLUGIN_PREFIX.length);
  return UI_PLUGIN_ID_PATTERN.test(id) ? id : null;
}

export function isUiInterfaceLayout(value: unknown): value is UiInterfaceLayout {
  return typeof value === "string" && (
    (BUILTIN_UI_INTERFACE_LAYOUTS as readonly string[]).includes(value) ||
    parsePluginLayout(value) !== null || parseAppLayout(value) !== null
  );
}

export const DASHBOARD_WIDGET_IDS = ["agenda", "countdown", "tasks", "photos", "clock"] as const;
export type DashboardWidgetId = (typeof DASHBOARD_WIDGET_IDS)[number];
export type DashboardWidgetVisibility = Partial<Record<DashboardWidgetId, boolean>>;

export interface BotUiInterfaceFields {
  /** The bot's selected native UI layout. An absent layout leaves the UI page disabled. */
  uiInterfaceLayout?: UiInterfaceLayout;
  /** Public website displayed in the bot interface. */
  uiInterfaceWebsiteUrl?: string;
  /** Dashboard widgets with custom visibility. Missing widgets are shown. */
  dashboardWidgets?: DashboardWidgetVisibility;
  /** Fixed time zone for the dashboard clock. Null or absent uses the device time zone. */
  dashboardClockTimeZone?: string | null;
}
