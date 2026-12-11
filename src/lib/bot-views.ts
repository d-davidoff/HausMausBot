export const BOT_VIEWS_KEY = "openmausbot.botViews.v1";

export type BotViews = Record<string, "ui-interface">;

export function readBotViews(): BotViews {
  try {
    const raw = globalThis.localStorage?.getItem(BOT_VIEWS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: BotViews = {};
    for (const [botId, view] of Object.entries(parsed)) {
      if (botId && view === "ui-interface") result[botId] = "ui-interface";
    }
    return result;
  } catch {
    return {};
  }
}

export function rememberBotViews(views: BotViews): void {
  try {
    if (Object.keys(views).length === 0) {
      if (typeof globalThis.localStorage?.removeItem === "function") globalThis.localStorage.removeItem(BOT_VIEWS_KEY);
      else globalThis.localStorage?.setItem(BOT_VIEWS_KEY, "{}");
    } else {
      globalThis.localStorage?.setItem(BOT_VIEWS_KEY, JSON.stringify(views));
    }
  } catch {
  }
}

export function withRememberedBotViews<State extends { botViews: BotViews }>(state: State): State {
  const botViews = readBotViews();
  return Object.keys(botViews).length === 0 ? state : { ...state, botViews };
}

export function withBotView(botViews: BotViews, botId: string, view: "chat" | "ui-interface"): BotViews {
  if (view === "ui-interface") {
    return botViews[botId] === "ui-interface" ? botViews : { ...botViews, [botId]: "ui-interface" };
  }
  if (!(botId in botViews)) return botViews;
  const { [botId]: _cleared, ...rest } = botViews;
  return rest;
}

export function botViewFor(
  state: { botViews: BotViews },
  botId: string,
  bot: { uiInterfaceLayout?: unknown } | undefined,
): "chat" | "ui-interface" {
  return bot?.uiInterfaceLayout && state.botViews[botId] === "ui-interface" ? "ui-interface" : "chat";
}

export function reconcileBotViews<
  State extends {
    activeView: string;
    selectedId: string;
    botViews: BotViews;
    bots: ReadonlyArray<{ id: string; uiInterfaceLayout?: unknown }>;
  },
>(state: State): Omit<State, "activeView"> & { activeView: State["activeView"] | "chat" } {
  let botViews = state.botViews;
  for (const bot of state.bots) {
    if (!bot.uiInterfaceLayout && botViews[bot.id] === "ui-interface") {
      botViews = withBotView(botViews, bot.id, "chat");
    }
  }
  const activeView: State["activeView"] | "chat" = state.activeView === "ui-interface" &&
    !state.bots.some((bot) => bot.id === state.selectedId && bot.uiInterfaceLayout)
    ? "chat"
    : state.activeView;
  return botViews === state.botViews && activeView === state.activeView
    ? state
    : { ...state, activeView, botViews };
}
