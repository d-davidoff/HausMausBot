import { useState } from "react";
import { ChevronRight, PanelsTopLeft, Sparkles, X } from "lucide-react";

import { useAiSwitchPanelThread } from "@/lib/ai-switch";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { currentTaskBot, type Bot } from "@/state/store";
import { useStoreDispatch } from "@/state/store-select";
import { EffortRow, ModelPicker } from "../ModelPicker";
import { PlacedModelPill } from "../PlacedModelPill";
import { isPlaceId } from "@/lib/place-chat";
import type { useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import { ComputerCard } from "./ComputerTab";
import { BotConversations } from "./Conversations";
import { interfaceLayoutLabel, InterfacePreview, type InterfacePreviewKind } from "./interface-previews";
import type { SimplePageId } from "./page-registry";
import { PendingCard } from "./Pending";
import { RoutinesCard } from "./Routines";
import { ListHeading, panelCardSurfaceCls, panelTabStackCls, RowIcon, rowCls, RowText } from "./rows";
import { TryAsking } from "./TryAsking";
type Derived = ReturnType<typeof useBotSettingsDerived>;

const PROMPT_DISMISSED_KEY = "omb.uiInterfacePromptDismissed";
const PREVIEW_ITEMS: ReadonlyArray<{ layout: "dashboard" | "cheat-sheet" | "website"; kind: InterfacePreviewKind; labelKey: "botPanel.uiInterface.dashboard" | "botPanel.uiInterface.cheatSheet" | "botPanel.uiInterface.website" }> = [
  { layout: "dashboard", kind: "dashboard", labelKey: "botPanel.uiInterface.dashboard" },
  { layout: "cheat-sheet", kind: "cheat-sheet", labelKey: "botPanel.uiInterface.cheatSheet" },
  { layout: "website", kind: "website", labelKey: "botPanel.uiInterface.website" },
];

function readPromptDismissed(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(PROMPT_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function dismissPrompt() {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(PROMPT_DISMISSED_KEY, "1");
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

/** Bot settings show and change the bot's own model and reasoning, which new conversations and rooms run on; the chat
 * header picks them for one conversation. A "Switch AI" from a conversation's rescue row opens the picker for that
 * conversation until the person picks, and the pick still sets the bot's model: a room never reads a conversation's. */
export function ModelRows({ bot, show }: { bot: Bot; show: "model" | "reasoning" }) {
  const switching = useAiSwitchPanelThread(bot.id);
  if (show === "reasoning") return <EffortRow bot={bot} className="px-1 [&>*:first-child]:mt-0" />;
  // A bot of another place picks among its place's models, with the menu its chat's model button opens.
  if (isPlaceId(bot.id)) return (
    <div data-panel-row="model" className={rowCls}>
      <span className="flex min-w-0 flex-1 items-center gap-2.5"><RowIcon icon={Sparkles} /><RowText title={t("model.simple.model")} /></span>
      <PlacedModelPill bot={switching ? currentTaskBot(bot, switching) : currentTaskBot(bot)} quiet />
    </div>
  );
  return (
    <div data-panel-row="model" className={rowCls}>
      <ModelPicker
        key={switching ?? "bot"}
        bot={switching ? currentTaskBot(bot, switching) : bot}
        contained
        setsBotModel
        threadId={switching}
        label={<span className="flex shrink-0 items-center gap-2.5"><RowIcon icon={Sparkles} /><RowText title={t("model.simple.model")} /></span>}
      />
    </div>
  );
}

export function InterfaceCard({ bot, onOpen }: { bot: Bot; onOpen: (page: SimplePageId) => void }) {
  const advanced = useAdvancedMode();
  const dispatch = useStoreDispatch();
  const ownerOrAdmin = useOwnerOrAdmin();
  const canEdit = ownerOrAdmin || bot.yourAccess === "edit";
  const [promptDismissed, setPromptDismissed] = useState(readPromptDismissed);
  const activeLabel = interfaceLayoutLabel(bot.uiInterfaceLayout);
  const showPrompt = !bot.uiInterfaceLayout && !promptDismissed;

  const openPreview = (layout: "dashboard" | "cheat-sheet" | "website") => {
    if (!canEdit) {
      onOpen("ui-interface");
      return;
    }
    if (bot.uiInterfaceLayout !== layout) {
      dispatch({ type: "updateBot", botId: bot.id, patch: { uiInterfaceLayout: layout } });
    }
    dispatch({ type: "showBotInterface", botId: bot.id, keepSettingsOpen: true });
  };

  return (
    <section data-panel-card="ui-interface" aria-label={t("botPanel.uiInterface")}>
      <ListHeading>{t("botPanel.uiInterface.section")}</ListHeading>
      <div data-panel-card-surface="" className={cn("divide-y divide-ink/[0.05]", panelCardSurfaceCls(advanced))}>
        <button
          type="button"
          data-panel-page="ui-interface"
          onClick={() => onOpen("ui-interface")}
          className={cn(rowCls, "w-full text-start transition-colors hover:bg-ink/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus")}
        >
          <RowIcon icon={PanelsTopLeft} />
          <RowText
            title={t("botPanel.uiInterface")}
            hint={activeLabel ? t("botPanel.uiInterface.activeHint", { label: activeLabel }) : t("botPanel.uiInterface.exploreHint", { name: bot.name })}
          />
          <ChevronRight size={15} className="shrink-0 text-ink-tertiary rtl:-scale-x-100" aria-hidden="true" />
        </button>

        <div className="grid grid-cols-3 gap-2 px-3 py-2.5" role="group" aria-label={t("botPanel.uiInterface.templates")}>
          {PREVIEW_ITEMS.map((item) => {
            const selected = bot.uiInterfaceLayout === item.layout;
            return (
              <button
                key={item.layout}
                type="button"
                data-interface-preview={item.layout}
                aria-pressed={selected}
                onClick={() => openPreview(item.layout)}
                className={cn(
                  "group overflow-hidden rounded-lg border bg-card text-start transition-colors hover:border-accent-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                  selected ? "border-accent ring-1 ring-accent/30" : "border-hairline",
                )}
              >
                <div className="aspect-[16/10] overflow-hidden">
                  <InterfacePreview kind={item.kind} size={26} />
                </div>
                <span className="block truncate px-1.5 py-1 text-[12px] leading-[16px] font-medium text-ink">
                  {t(item.labelKey)}
                </span>
              </button>
            );
          })}
        </div>

        {showPrompt && (
          <div data-interface-prompt="" className="flex items-center gap-2 px-3.5 py-2 text-[12px] leading-[16px] text-ink-secondary">
            <button
              type="button"
              onClick={() => onOpen("ui-interface")}
              className="min-w-0 flex-1 truncate text-start text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              {t("botPanel.uiInterface.tryPrompt")}
            </button>
            <button
              type="button"
              data-dismiss-interface-prompt=""
              aria-label={t("botPanel.uiInterface.dismissPrompt")}
              title={t("botPanel.uiInterface.dismissPrompt")}
              onClick={() => {
                dismissPrompt();
                setPromptDismissed(true);
              }}
              className="flex size-6 shrink-0 items-center justify-center rounded-md text-ink-tertiary transition-colors hover:bg-ink/[0.06] hover:text-ink"
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

export function DetailsTab({ bot, derived, onOpen }: {
  bot: Bot;
  derived: Derived;
  onOpen: (page: SimplePageId) => void;
}) {
  return (
    <div data-panel-tabpanel="details" className={panelTabStackCls}>
      <InterfaceCard bot={bot} onOpen={onOpen} />
      <BotConversations bot={bot} onOpen={onOpen} />
      <RoutinesCard bot={bot} routines={derived.botRoutines} onOpen={onOpen} />
      {!isPlaceId(bot.id) && <PendingCard key={bot.id} bot={bot} />}
      <ComputerCard bot={bot} />
      <TryAsking bot={bot} />
    </div>
  );
}
