import { icons, type LucideIcon } from "lucide-react";

const registry: Readonly<Record<string, LucideIcon>> = icons;
export const LUCIDE_ICON_NAMES = Object.keys(registry);
export const DEFAULT_LUCIDE_ICON = "BookOpen";

export function lucideIconName(value: unknown): string {
  return typeof value === "string" && Object.hasOwn(registry, value) ? value : DEFAULT_LUCIDE_ICON;
}

export function lucideIcon(value: unknown): LucideIcon {
  return registry[lucideIconName(value)]!;
}
