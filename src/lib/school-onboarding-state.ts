import { useEffect, useSyncExternalStore } from "react";
import { t } from "@/lib/i18n";
import { api, type Action, type InstanceInfo, type Message } from "@/state/store";
import { engineReady } from "@/components/EngineLibrary";
import { freeFallback } from "../../shared/ai-ranking";
import { SCHOOL_ONBOARDING_STATUSES, type SchoolOnboardingStatusResponse } from "../../shared/school-onboarding";

let snapshot: SchoolOnboardingStatusResponse | null = null;
let inflight: Promise<SchoolOnboardingStatusResponse | null> | null = null;
let resetGeneration = 0;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function isStatusResponse(raw: unknown): raw is SchoolOnboardingStatusResponse {
  if (!raw || typeof raw !== "object") return false;
  const candidate = raw as { state?: { status?: unknown }; aiReady?: unknown };
  return Boolean(
    candidate.state
      && typeof candidate.state.status === "string"
      && (SCHOOL_ONBOARDING_STATUSES as readonly string[]).includes(candidate.state.status)
      && typeof candidate.aiReady === "boolean",
  );
}

/** Whether at least one enabled, non-fallback, non-failed provider instance is ready to power school helpers. */
export function aiReadyForChat(instances: readonly InstanceInfo[]): boolean {
  return instances.some(
    (instance) =>
      engineReady(instance)
      && !freeFallback(instance)
      && instance.aiTest !== "failed"
      && Boolean(instance.models.default.trim() || instance.models.options.some((option) => option.id.trim())),
  );
}

export function setSchoolOnboardingSnapshot(next: SchoolOnboardingStatusResponse | null): void {
  snapshot = next;
  notify();
}

export function resetSchoolOnboardingStateForTests(): void {
  snapshot = null;
  inflight = null;
  resetGeneration += 1;
  notify();
}

export async function refreshSchoolOnboarding(): Promise<SchoolOnboardingStatusResponse | null> {
  if (inflight) return inflight;
  inflight = api<unknown>("/api/school-onboarding")
    .then((data) => {
      const next = isStatusResponse(data) ? data : null;
      setSchoolOnboardingSnapshot(next);
      return next;
    })
    .catch(() => {
      setSchoolOnboardingSnapshot(null);
      return null;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useSchoolOnboarding(enabled: boolean, isAdmin: boolean, refreshKey?: string): SchoolOnboardingStatusResponse | null {
  const current = useSyncExternalStore(
    subscribe,
    () => (enabled && isAdmin ? snapshot : null),
    () => null,
  );
  const generation = useSyncExternalStore(subscribe, () => resetGeneration, () => 0);

  useEffect(() => {
    if (!enabled || !isAdmin) return;
    void refreshSchoolOnboarding();
  }, [enabled, isAdmin, refreshKey, generation]);

  return current;
}

export type StartSchoolOnboardingResult =
  | { ok: true }
  | { ok: false; needsAi: boolean; error: string };

export async function startSchoolOnboarding(opts: {
  threadId?: string;
  mode?: "setup" | "manage";
  existingMessageIds?: ReadonlySet<string>;
  dispatch?: (action: Action) => void;
}): Promise<StartSchoolOnboardingResult> {
  try {
    const res = await api<{ ok?: boolean; message?: Message; state?: SchoolOnboardingStatusResponse["state"] }>("/api/school-onboarding/start", {
      method: "POST",
      body: JSON.stringify({
        ...(opts.threadId ? { threadId: opts.threadId } : {}),
        ...(opts.mode ? { mode: opts.mode } : {}),
      }),
    });
    if (res?.state) {
      setSchoolOnboardingSnapshot({ state: res.state, aiReady: true });
    }
    const targetThreadId = opts.threadId ?? res?.state?.startedThreadId;
    if (res?.message && targetThreadId && opts.dispatch) {
      const exists = Boolean(opts.existingMessageIds?.has(res.message.id));
      opts.dispatch({ type: exists ? "messagePatched" : "messageAdded", threadId: targetThreadId, message: res.message });
    }
    return { ok: true };
  } catch (error) {
    const status = typeof (error as { status?: unknown } | null)?.status === "number" ? (error as { status: number }).status : undefined;
    const refreshed = status === 409 ? await refreshSchoolOnboarding() : null;
    return {
      ok: false,
      needsAi: refreshed?.aiReady === false,
      error: error instanceof Error && error.message ? error.message : t("schoolOnboarding.entry.startError"),
    };
  }
}
