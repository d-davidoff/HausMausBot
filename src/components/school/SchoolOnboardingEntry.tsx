import { useId, useState } from "react";
import { CircleAlert, GraduationCap, Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { schoolExperienceEnabled } from "@/lib/feature-flags";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { ELEVATED_CARD } from "../elevated";
import { shouldHideOnboardingCard } from "../OptionCard";
import { aiReadyForChat, startSchoolOnboarding, useSchoolOnboarding } from "@/lib/school-onboarding-state";
import type { Bot, Message } from "@/state/store";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { ConnectAiPlaceContext } from "@/lib/connect-ai-events";
import { ConnectAiDialog } from "../onboarding/ConnectAi";
import { useWelcomeAi } from "../onboarding/welcome-ai";
import { isNewChatThread } from "@/state/new-chat";
import { isSchoolOnboardingRoot } from "../../../shared/school-onboarding";

function ConnectAiModal({ onClose }: { onClose: () => void }) {
  const instances = useStoreSelector((s) => s.instances);
  const [chosen, setChosen] = useState<string | null>(null);
  return (
    <ConnectAiPlaceContext.Provider value="chat">
      <ConnectAiDialog tested={useWelcomeAi(instances, true, chosen, "chat")} onChoose={setChosen} onClose={onClose} />
    </ConnectAiPlaceContext.Provider>
  );
}

/** In-chat entry for starting, resuming, or managing school setup while viewing MausBot. */
export function SchoolOnboardingEntry({ bot, messages }: { bot: Bot; messages: Message[] }) {
  const headingId = useId();
  const { config, instances, botCount } = useStoreSelector(
    (s) => ({ config: s.config, instances: s.instances, botCount: s.bots.length }),
    sameFields,
  );
  const dispatch = useStoreDispatch();
  const isAdmin = useOwnerOrAdmin() === true;
  const enabled = schoolExperienceEnabled(config);
  const isMausBot = Boolean(bot.defaultBot && !bot.hidden);

  const openSchoolWidget = messages.some(
    (message) => message.kind === "widget" && !message.widget?.settled && isSchoolOnboardingRoot(message.widget?.root),
  );
  const widgetSig = messages
    .filter((message) => message.kind === "widget" && isSchoolOnboardingRoot(message.widget?.root))
    .map((message) => `${message.id}:${message.widget?.rev ?? 0}:${message.widget?.settled ? "s" : "l"}`)
    .join(",");
  const instanceSig = instances
    .map((instance) => `${instance.instanceId}:${instance.snapshot.state}:${instance.snapshot.freeFallback ? "1" : "0"}:${instance.aiTest ?? ""}`)
    .join(",");

  const statusData = useSchoolOnboarding(
    enabled && isAdmin && isMausBot,
    isAdmin,
    `${bot.threadId}|${botCount}|${widgetSig}|${instanceSig}`,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connectingAi, setConnectingAi] = useState(false);

  if (!enabled || !isAdmin || !isMausBot || !statusData || statusData.canManage === false) return null;

  if (openSchoolWidget && (!statusData.state.startedThreadId || statusData.state.startedThreadId === bot.threadId)) return null;
  const status = statusData.state.status;
  const aiReady = aiReadyForChat(instances) && statusData.aiReady;
  const introMsg = messages.find((message) => message.helperIntro);
  const introLive = Boolean(introMsg && !shouldHideOnboardingCard(introMsg, messages));

  if (introLive && status === "not_started") return null;

  const start = async (mode: "setup" | "manage") => {
    if (pending) return;
    setPending(true);
    setError(null);
    let targetThreadId = bot.threadId;
    if (isNewChatThread(bot.threadId)) {
      try {
        targetThreadId = await new Promise<string>((resolve, reject) => {
          dispatch({
            type: "makeNewChat",
            botId: bot.id,
            threadId: bot.threadId,
            onMade: (madeThreadId) => resolve(madeThreadId),
            onError: () => reject(new Error(t("schoolOnboarding.entry.newThreadError"))),
          });
        });
      } catch (err) {
        setPending(false);
        setError(err instanceof Error && err.message ? err.message : t("schoolOnboarding.entry.newThreadError"));
        return;
      }
    }
    const existingIds = new Set(messages.map((message) => message.id));
    const result = await startSchoolOnboarding({
      threadId: targetThreadId,
      mode,
      existingMessageIds: existingIds,
      dispatch,
    });
    setPending(false);
    if (!result.ok) {
      if (result.needsAi) {
        setConnectingAi(true);
        return;
      }
      setError(result.error);
    }
  };

  const view = !aiReady
    ? {
        kind: "ai-required" as const,
        title: t("schoolOnboarding.entry.aiRequiredTitle"),
        body: t("schoolOnboarding.entry.aiRequiredBody"),
        action: t("schoolOnboarding.entry.connectAiAction"),
        primary: true,
        icon: <Sparkles size={16} />,
        connectAi: true as const,
      }
    : status === "deferred"
      ? {
          kind: "deferred" as const,
          title: t("schoolOnboarding.entry.resumeTitle"),
          body: t("schoolOnboarding.entry.resumeBody"),
          action: t("schoolOnboarding.entry.resumeAction"),
          mode: "setup" as const,
          primary: true,
          icon: <GraduationCap size={16} />,
          connectAi: false as const,
        }
      : status === "completed"
        ? {
            kind: "completed" as const,
            title: t("schoolOnboarding.entry.manageTitle"),
            body: t("schoolOnboarding.entry.manageBody"),
            action: t("schoolOnboarding.entry.manageAction"),
            mode: "manage" as const,
            primary: false,
            icon: <GraduationCap size={16} />,
            connectAi: false as const,
          }
        : {
            kind: "not_started" as const,
            title: t("schoolOnboarding.entry.startTitle"),
            body: t("schoolOnboarding.entry.startBody"),
            action: t("schoolOnboarding.entry.startAction"),
            mode: "setup" as const,
            primary: true,
            icon: <GraduationCap size={16} />,
            connectAi: false as const,
          };

  const buttonClass = cn(
    "ui-button ui-button-lg ui-button-pill touch:min-h-[44px]",
    view.primary ? "ui-button-primary" : "disabled:opacity-60",
  );

  return (
    <>
      <section
        aria-labelledby={headingId}
        data-school-onboarding-entry={view.kind}
        className={cn("w-full max-w-[560px] rounded-4xl px-4 py-3.5 text-start", ELEVATED_CARD)}
      >
        <div className="flex min-w-0 items-start gap-2">
          <span aria-hidden="true" className="mt-[3px] flex shrink-0 text-ink-secondary">
            {view.icon}
          </span>
          <h3 id={headingId} className="min-w-0 flex-1 text-[15px] font-medium leading-[22px] text-ink">
            {view.title}
          </h3>
        </div>
        <p className="mt-1 text-[13px] leading-[18px] text-ink-secondary">{view.body}</p>
        {!view.connectAi && error && (
          <div role="alert" className="mt-2 flex items-start gap-1.5 text-[13px] leading-[18px] text-danger">
            <CircleAlert size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {view.connectAi ? (
            <button
              type="button"
              data-school-connect-ai=""
              onClick={() => setConnectingAi(true)}
              className={buttonClass}
            >
              <Sparkles size={16} aria-hidden="true" />
              <span>{view.action}</span>
            </button>
          ) : (
            <button
              type="button"
              data-school-entry-action={view.mode}
              disabled={pending}
              aria-busy={pending || undefined}
              onClick={() => void start(view.mode)}
              className={buttonClass}
            >
              <GraduationCap size={16} aria-hidden="true" />
              <span>{pending ? t("schoolOnboarding.entry.starting") : view.action}</span>
            </button>
          )}
        </div>
      </section>
      {connectingAi && <ConnectAiModal onClose={() => setConnectingAi(false)} />}
    </>
  );
}
