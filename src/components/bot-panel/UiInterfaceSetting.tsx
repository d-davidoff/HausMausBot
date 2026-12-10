import { useEffect, useState, type ReactNode } from "react";
import { Check, Download, Loader2 } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { ApiError, api } from "@/state/api";
import type { Bot } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import type { BotLibrary } from "../../../shared/bot-library";
import {
  type UiPluginCatalogItem,
  type UiPluginInstallResponse,
  type UiPluginsCatalogResponse,
} from "../../../shared/ui-plugins";
import { appLayoutId, parsePluginLayout, pluginLayoutId, type UiInterfaceLayout } from "../../../shared/wire";
import { PHOTO_FRAME_PLUGIN_ID } from "../../../shared/dashboard-photos";
import { InterfacePreview } from "./interface-previews";

export function UiInterfaceSetting({ bot }: { bot: Bot }) {
  const dispatch = useStoreDispatch();
  const ownerOrAdmin = useOwnerOrAdmin();
  const canEdit = ownerOrAdmin || bot.yourAccess === "edit";
  const botListKey = useStoreSelector((state) => JSON.stringify(state.bots.map((entry) => ({
    id: entry.id, name: entry.name, threadId: entry.threadId,
    tasks: entry.tasks?.map((task) => task.threadId),
    apps: entry.messages?.filter((message) => message.app?.doc).map((message) => `${message.id}:${message.app?.doc}`),
  }))));
  const [apps, setApps] = useState<Array<{ botId: string; botName: string; threadId: string; messageId: string; title: string; at: number }>>([]);

  const [plugins, setPlugins] = useState<UiPluginCatalogItem[]>([]);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void api<UiPluginsCatalogResponse>("/api/ui-plugins", { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted && Array.isArray(res.plugins)) {
          setPlugins(res.plugins);
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const bots: Array<{ id: string; name: string }> = JSON.parse(botListKey);
    void Promise.all(bots.map(async (entry) => {
      try {
        const library = await api<BotLibrary>(`/api/bots/${encodeURIComponent(entry.id)}/library`, { signal: controller.signal });
        return (Array.isArray(library.apps) ? library.apps : []).map((app) => ({ ...app, botId: entry.id, botName: entry.name }));
      } catch { return []; }
    })).then((lists) => { if (!controller.signal.aborted) setApps(lists.flat().sort((a, b) => b.at - a.at)); });
    return () => controller.abort();
  }, [botListKey]);

  const selectLayout = (layout: UiInterfaceLayout) => {
    setInstallError(null);
    const selected = bot.uiInterfaceLayout !== layout;
    dispatch({
      type: "updateBot",
      botId: bot.id,
      patch: { uiInterfaceLayout: selected ? layout : null },
    });
    if (selected) dispatch({ type: "showBotInterface", botId: bot.id, keepSettingsOpen: true });
  };

  const selectPlugin = async (plugin: UiPluginCatalogItem) => {
    if (!canEdit || installingId) return;
    setInstallError(null);
    const layout = pluginLayoutId(plugin.id);
    if (plugin.installed) {
      selectLayout(layout);
      return;
    }

    setInstallingId(plugin.id);
    try {
      const res = await api<UiPluginInstallResponse>(
        `/api/ui-plugins/${encodeURIComponent(plugin.id)}/install`,
        { method: "POST" },
      );
      setPlugins((current) =>
        current.map((entry) => (entry.id === plugin.id ? res.plugin : entry)),
      );
      dispatch({
        type: "updateBot",
        botId: bot.id,
        patch: { uiInterfaceLayout: layout },
      });
      dispatch({ type: "showBotInterface", botId: bot.id, keepSettingsOpen: true });
    } catch (error) {
      const message = error instanceof ApiError && typeof error.body?.error === "string"
        ? error.body.error
        : error instanceof Error && error.message
          ? error.message
          : "Couldn’t install that plugin.";
      setInstallError(message);
    } finally {
      setInstallingId(null);
    }
  };

  const activePluginId = parsePluginLayout(bot.uiInterfaceLayout);

  return (
    <div className="flex flex-col gap-2 px-3.5 py-4">
      <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1" role="group" aria-label={t("botPanel.uiInterface.templates")}>
        <TemplateTile
          title={t("botPanel.uiInterface.dashboard")}
          description={t("botPanel.uiInterface.dashboardDesc")}
          selected={bot.uiInterfaceLayout === "dashboard"}
          disabled={!canEdit || installingId !== null}
          onClick={() => selectLayout("dashboard")}
        >
          <InterfacePreview kind="dashboard" />
        </TemplateTile>
        <TemplateTile
          title={t("botPanel.uiInterface.photos")}
          description={t("botPanel.uiInterface.photosDesc", { name: bot.name })}
          selected={activePluginId === PHOTO_FRAME_PLUGIN_ID}
          disabled={!canEdit || installingId !== null}
          onClick={() => selectLayout(pluginLayoutId(PHOTO_FRAME_PLUGIN_ID))}
        >
          <InterfacePreview kind="photos" />
        </TemplateTile>
        <TemplateTile
          title={t("botPanel.uiInterface.cheatSheet")}
          description={t("botPanel.uiInterface.cheatSheetDesc")}
          selected={bot.uiInterfaceLayout === "cheat-sheet"}
          disabled={!canEdit || installingId !== null}
          onClick={() => selectLayout("cheat-sheet")}
        >
          <InterfacePreview kind="cheat-sheet" />
        </TemplateTile>
        <TemplateTile
          title={t("botPanel.uiInterface.website")}
          description={t("botPanel.uiInterface.websiteDesc")}
          selected={bot.uiInterfaceLayout === "website"}
          disabled={!canEdit || installingId !== null}
          onClick={() => selectLayout("website")}
        >
          <InterfacePreview kind="website" />
        </TemplateTile>
        {plugins.map((plugin) => {
          const isSelected = activePluginId === plugin.id;
          const isInstalling = installingId === plugin.id;
          return (
            <TemplateTile
              key={plugin.id}
              title={plugin.name}
              description={plugin.description}
              selected={isSelected}
              disabled={!canEdit || installingId !== null}
              badge={!plugin.installed ? (isInstalling ? "installing" : "install") : undefined}
              onClick={() => void selectPlugin(plugin)}
            >
              {isInstalling ? (
                <div className="flex h-full items-center justify-center bg-inset text-ink-secondary">
                  <Loader2 size={42} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                </div>
              ) : (
                <InterfacePreview kind="plugin" />
              )}
            </TemplateTile>
          );
        })}
      </div>
      {apps.length > 0 && <>
        <h3 className="mt-3 text-[13px] font-semibold text-ink">{t("botPanel.uiInterface.myApps")}</h3>
        <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1" role="group" aria-label={t("botPanel.uiInterface.myApps")}>
          {apps.map((app) => {
            const layout = appLayoutId(app.botId, app.threadId, app.messageId);
            return <TemplateTile key={layout} title={`${app.title || t("botPanel.uiInterface.untitledApp")} · ${app.botName}`}
              selected={bot.uiInterfaceLayout === layout} disabled={!canEdit || installingId !== null} onClick={() => selectLayout(layout)}>
              <InterfacePreview kind="plugin" />
            </TemplateTile>;
          })}
        </div>
      </>}
      {installError && (
        <p role="alert" className="text-[12px] leading-[16px] text-danger">
          {installError}
        </p>
      )}
    </div>
  );
}

function TemplateTile({ title, description, selected, disabled, badge, onClick, children }: {
  title: string;
  description?: string;
  selected: boolean;
  disabled: boolean;
  badge?: "install" | "installing";
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "group flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card text-start transition-[border-color,box-shadow,transform] duration-150 enabled:hover:-translate-y-0.5 enabled:hover:border-accent-border enabled:hover:shadow-md enabled:active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transform-none motion-reduce:transition-none",
        selected ? "border-accent ring-2 ring-accent/25" : "border-hairline",
      )}
    >
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-inset">
        {children}
        {badge && !selected && (
          <span
            aria-label={badge === "installing" ? `Installing ${title}` : `Install ${title}`}
            className="absolute end-2 top-2 flex size-6 items-center justify-center rounded-full border border-hairline bg-card text-ink-secondary"
          >
            {badge === "installing" ? (
              <Loader2 size={13} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
            ) : (
              <Download size={13} aria-hidden="true" />
            )}
          </span>
        )}
        <span className={cn(
          "absolute end-2 top-2 flex size-6 items-center justify-center rounded-full bg-accent text-accent-ink transition-[opacity,transform] duration-150 motion-reduce:transition-none",
          selected ? "scale-100 opacity-100" : "scale-95 opacity-0",
        )}>
          <Check size={14} aria-hidden="true" />
        </span>
      </div>
      <div className="flex flex-col gap-0.5 px-3 py-2.5">
        <span className="block truncate text-[13px] font-medium text-ink">{title}</span>
        {description && (
          <span className="line-clamp-2 text-[12px] leading-[16px] text-ink-secondary">{description}</span>
        )}
      </div>
    </button>
  );
}
