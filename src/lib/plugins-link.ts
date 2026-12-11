import type { Action } from "@/state/store";

let pendingSearch: string | null = null;

/** Opens the Apps / MCP panel, optionally pre-filling its search box on first render. */
export function openPluginsPanel(
  dispatch: (action: Action) => void,
  options: { surface?: "apps" | "mcp"; search?: string } = {},
): void {
  pendingSearch = options.search ?? null;
  dispatch({ type: "togglePlugins", open: true, ...(options.surface ? { surface: options.surface } : {}) });
}

export function peekPluginsInitialSearch(): string | null {
  return pendingSearch;
}

export function clearPluginsInitialSearch(): void {
  pendingSearch = null;
}
