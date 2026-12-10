import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStoreDispatch } from "@/state/store-select";
import { ELEVATED_FLOAT } from "./elevated";
import { Segmented } from "./SettingsPrimitives";

export function BotViewSwitcher({ botId, view, enabled = true, children }: {
  botId: string;
  enabled?: boolean;
  view: "chat" | "ui-interface";
  children?: ReactNode;
}) {
  const dispatch = useStoreDispatch();
  if (!enabled) return children ?? null;
  return (
    <div
      data-bot-view-switcher=""
      className={cn(
        "flex min-w-0 max-w-full items-center rounded-full",
        children
          ? "gap-1 pe-1 [&>:first-child]:shadow-none [&>:first-child]:ring-0 [&_[data-chathead-pill]]:shadow-none [&_[data-chathead-pill]]:ring-0 [&_[data-chathead-switch]]:shadow-none [&_[data-chathead-switch]]:ring-0 [&>[data-chathead-pill-slot='covered']]:hidden [&:has([data-chathead-pill-slot='covered'])]:gap-0 [&:has([data-chathead-pill-slot='covered'])]:p-1"
          : "gap-0 p-1",
        ELEVATED_FLOAT,
      )}
    >
      {children}
      <Segmented
        label={t("botPanel.uiInterface.view")}
        value={view}
        options={[{ value: "chat", label: t("settings.appearance.chat") }, { value: "ui-interface", label: t("botPanel.uiInterface.ui") }]}
        onChange={(next) => dispatch(next === "chat" ? { type: "showChat" } : { type: "showBotInterface", botId })}
      />
    </div>
  );
}

