import { BookOpenText, Globe, Grid2x2Plus, Images, LayoutDashboard, Puzzle, type LucideIcon } from "lucide-react";

import { t } from "@/lib/i18n";
import { PHOTO_FRAME_PLUGIN_ID } from "../../../shared/dashboard-photos";
import { parseAppLayout, parsePluginLayout, type UiInterfaceLayout } from "../../../shared/wire";

export type InterfacePreviewKind = "dashboard" | "cheat-sheet" | "custom" | "website" | "photos" | "plugin";

const PREVIEW_ICONS: Record<InterfacePreviewKind, LucideIcon> = {
  dashboard: LayoutDashboard,
  "cheat-sheet": BookOpenText,
  custom: Grid2x2Plus,
  website: Globe,
  photos: Images,
  plugin: Puzzle,
};

/** Centered Lucide icon preview for a bot interface tile. */
export function InterfacePreview({ kind, size = 42 }: { kind: InterfacePreviewKind; size?: number }) {
  const Icon = PREVIEW_ICONS[kind];
  return (
    <div aria-hidden="true" className="flex h-full w-full items-center justify-center bg-inset text-ink-secondary">
      <Icon size={size} />
    </div>
  );
}

export function interfaceLayoutLabel(layout: UiInterfaceLayout | null | undefined): string | null {
  if (!layout) return null;
  if (layout === "dashboard") return t("botPanel.uiInterface.dashboard");
  if (layout === "cheat-sheet") return t("botPanel.uiInterface.cheatSheet");
  if (layout === "custom") return t("botPanel.uiInterface.custom");
  if (layout === "website") return t("botPanel.uiInterface.website");
  const pluginId = parsePluginLayout(layout);
  if (pluginId === PHOTO_FRAME_PLUGIN_ID) return t("botPanel.uiInterface.photos");
  if (pluginId) return pluginId;
  if (parseAppLayout(layout)) return t("botPanel.uiInterface.myApps");
  return null;
}
