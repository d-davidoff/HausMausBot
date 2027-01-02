import { cloudEntry } from "@/lib/cloud-entry";
import { useState } from "react";
import { AppWindow, Bell, Bot as BotIcon, CircleAlert, Cloud, Download, GraduationCap, Mail, Smartphone, Sparkles, type LucideIcon } from "lucide-react";

import { track } from "@/lib/analytics";
import { promotionsEnabled } from "@/lib/feature-flags";
import { INTRO_CHIPS, setupSteps, type IntroChip, type SetupStep } from "@/lib/default-bot";
import { schoolExperienceEnabled } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import { phonePairingSettingsAction } from "@/lib/phone-pairing";
import { aiReadyForChat, startSchoolOnboarding, useSchoolOnboarding } from "@/lib/school-onboarding-state";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import type { LocaleKey } from "@/locales";
import type { Action } from "@/state/store";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { isSchoolOnboardingRoot } from "../../shared/school-onboarding";
import { engineReady } from "./EngineLibrary";
import { ConnectAiDialog } from "./onboarding/ConnectAi";
import { ConnectAiPlaceContext } from "@/lib/connect-ai-events";
import { useWelcomeAi } from "./onboarding/welcome-ai";

const STEPS: Record<SetupStep, { label: LocaleKey; icon: LucideIcon }> = {
  school: { label: "helperIntro.step.school", icon: GraduationCap },
  ai: { label: "helperIntro.step.ai", icon: Sparkles },
  bots: { label: "helperIntro.step.bots", icon: BotIcon },
  apps: { label: "helperIntro.step.apps", icon: AppWindow },
  phone: { label: "helperIntro.step.phone", icon: Smartphone },
  cloud: { label: "helperIntro.step.cloud", icon: Cloud },
};

/** Each step opens the app's own flow for it. */
export function setupAction(step: Exclude<SetupStep, "school">): Action {
  switch (step) {
    case "ai": return { type: "toggleAppSettings", open: true, section: "engines" };
    case "bots": return { type: "newBot" };
    case "apps": return { type: "togglePlugins", open: true, surface: "apps" };
    case "phone": return phonePairingSettingsAction();
    case "cloud": return { type: "openCloudAdd", source: "app_onboarding" };
  }
}

/** What is left to set up, under MausBot's intro on a new install (Advanced mode). */
export function HelperSetup({ threadId }: { threadId?: string } = {}) {
  const { aiReady, instances, ownBots, onCloud, team, promotions, config, mausThreadId, openSchoolWidget } = useStoreSelector((s) => {
    const maus = s.bots.find((bot) => bot.defaultBot && !bot.hidden);
    const targetId = threadId ?? maus?.threadId;
    const msgs = targetId ? s.bots.find((bot) => bot.threadId === targetId)?.messages ?? [] : [];
    return {
      aiReady: s.instances.some(engineReady),
      instances: s.instances,
      ownBots: s.bots.filter((bot) => !bot.hidden && !bot.defaultBot).length,
      onCloud: s.config?.cloudHome === true,
      team: Boolean(s.config?.team),
      promotions: promotionsEnabled(s.config),
      config: s.config,
      mausThreadId: maus?.threadId,
      openSchoolWidget: msgs.some((m) => m.kind === "widget" && !m.widget?.settled && isSchoolOnboardingRoot(m.widget?.root)),
    };
  }, sameFields);
  const dispatch = useStoreDispatch();
  const isAdmin = useOwnerOrAdmin() === true;
  const schoolEnabled = schoolExperienceEnabled(config);
  const schoolData = useSchoolOnboarding(schoolEnabled && isAdmin, isAdmin, `${instances.length}:${ownBots}`);
  const [connecting, setConnecting] = useState(false);
  const [startingSchool, setStartingSchool] = useState(false);
  const [schoolError, setSchoolError] = useState<string | null>(null);
  const schoolReady = schoolEnabled && isAdmin && aiReadyForChat(instances) && schoolData?.canManage !== false && schoolData?.state.status === "not_started" && schoolData.aiReady && !openSchoolWidget;
  const steps = setupSteps({
    aiReady,
    ownBots,
    onCloud,
    team,
    promotions,
    remote: typeof window !== "undefined" && window.ogb?.remoteClient?.active === true,
    school: schoolReady,
  });
  if (!steps.length && !connecting && !schoolError) return null;
  const runStep = (step: SetupStep) => {
    if (step === "school") {
      if (startingSchool) return;
      setStartingSchool(true);
      setSchoolError(null);
      void startSchoolOnboarding({ threadId: threadId ?? mausThreadId, mode: "setup", dispatch }).then((res) => {
        setStartingSchool(false);
        if (!res.ok) {
          if (res.needsAi) setConnecting(true);
          else setSchoolError(res.error);
        }
      });
      return;
    }
    if (step === "cloud") track("onboarding_cloud", { action: "open" });
    dispatch(setupAction(step));
  };
  return (
    <>
      {steps.length > 0 && (
        <div role="group" aria-label={t("helperIntro.setup")} data-helper-setup="" className="flex max-w-full flex-col items-start gap-1.5">
          <span className="text-[13px] text-ink-secondary">{t("helperIntro.setup")}</span>
          <div className="flex flex-wrap gap-1.5">
            {steps.map((step) => {
              const { label, icon: Icon } = STEPS[step];
              const busy = step === "school" && startingSchool;
              return (
                <button key={step} type="button" ref={step === "cloud" ? cloudEntry.onboarding : undefined} data-helper-step={step} disabled={busy} aria-busy={busy || undefined} onClick={() => runStep(step)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-accent/10 px-3 py-1.5 text-[13px] font-medium text-ink hover:bg-accent/20 disabled:opacity-60">
                  <Icon size={14} aria-hidden="true" className="text-accent" />{t(label)}
                </button>
              );
            })}
          </div>
          {schoolError && (
            <div role="alert" data-school-start-error="" className="mt-1 flex items-start gap-1.5 text-[13px] leading-[18px] text-danger">
              <CircleAlert size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
              <span>{schoolError}</span>
            </div>
          )}
        </div>
      )}
      {connecting && <IntroConnectAi onClose={() => setConnecting(false)} />}
    </>
  );
}

const CHIPS: Record<IntroChip, { label: LocaleKey; icon: LucideIcon }> = {
  school: { label: "helperIntro.chip.school", icon: GraduationCap },
  ai: { label: "helperIntro.chip.ai", icon: Sparkles },
  apps: { label: "helperIntro.chip.mail", icon: Mail },
  import: { label: "helperIntro.chip.skills", icon: Download },
  phone: { label: "helperIntro.chip.phone", icon: Smartphone },
  notify: { label: "helperIntro.chip.notify", icon: Bell },
  cloud: { label: "helperIntro.chip.cloud", icon: Cloud },
};

/** Each chip opens the app's own flow for it; Connect an AI opens its dialog in place (IntroChips). */
export function chipAction(chip: Exclude<IntroChip, "ai" | "school">): Action {
  switch (chip) {
    case "apps": return { type: "togglePlugins", open: true, surface: "apps" };
    case "import": return { type: "toggleAppSettings", open: true, section: "import" };
    case "phone": return phonePairingSettingsAction();
    case "notify": return { type: "toggleAppSettings", open: true, section: "notifications" };
    case "cloud": return { type: "openCloudAdd", source: "app_onboarding" };
  }
}

export function IntroConnectAi({ onClose }: { onClose: () => void }) {
  const instances = useStoreSelector((s) => s.instances);
  const [chosen, setChosen] = useState<string | null>(null);
  return <ConnectAiPlaceContext.Provider value="chat">
    <ConnectAiDialog tested={useWelcomeAi(instances, true, chosen, "chat")} onChoose={setChosen} onClose={onClose} />
  </ConnectAiPlaceContext.Provider>;
}

/** What is still missing, as chips under MausBot's follow-up (Simple mode): at most INTRO_CHIPS, and one that was tapped
 * leaves for the next. */
export function IntroChips({ chips, threadId }: { chips: readonly IntroChip[]; threadId?: string }) {
  const dispatch = useStoreDispatch();
  const [tapped, setTapped] = useState<ReadonlySet<IntroChip>>(new Set());
  const [connecting, setConnecting] = useState(false);
  const [startingSchool, setStartingSchool] = useState(false);
  const [schoolError, setSchoolError] = useState<string | null>(null);
  const shown = chips.filter((chip) => !tapped.has(chip)).slice(0, INTRO_CHIPS);
  const tap = (chip: IntroChip) => {
    if (chip === "school") {
      if (startingSchool) return;
      setStartingSchool(true);
      setSchoolError(null);
      void startSchoolOnboarding({ threadId, mode: "setup", dispatch }).then((res) => {
        setStartingSchool(false);
        if (res.ok) {
          setTapped((now) => new Set([...now, "school"]));
          return;
        }
        if (res.needsAi) {
          setConnecting(true);
          return;
        }
        setSchoolError(res.error);
      });
      return;
    }
    setTapped((now) => new Set([...now, chip]));
    if (chip === "ai") return setConnecting(true);
    if (chip === "cloud") track("onboarding_cloud", { action: "open" });
    dispatch(chipAction(chip));
  };
  return (
    <>
      {shown.length > 0 && (
        <div className="mt-1 flex max-w-full flex-col items-start gap-1.5">
          <div role="group" aria-label={t("helperIntro.setup")} data-helper-setup="" className="animate-msg-in flex max-w-full flex-wrap gap-2">
            {shown.map((chip) => {
              const { label, icon: Icon } = CHIPS[chip];
              const busy = chip === "school" && startingSchool;
              return (
                <button key={chip} type="button" ref={chip === "cloud" ? cloudEntry.onboarding : undefined} data-helper-step={chip} disabled={busy} aria-busy={busy || undefined} onClick={() => tap(chip)}
                  className="inline-flex h-8 items-center gap-2 rounded-full border-[0.5px] border-ink/[0.08] bg-card px-3 text-[14px] leading-5 text-ink transition-colors hover:bg-raised-hover disabled:opacity-60">
                  <Icon size={16} aria-hidden="true" className="text-ink-secondary" />{t(label)}
                </button>
              );
            })}
          </div>
          {schoolError && (
            <div role="alert" data-school-start-error="" className="flex items-start gap-1.5 text-[13px] leading-[18px] text-danger">
              <CircleAlert size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
              <span>{schoolError}</span>
            </div>
          )}
        </div>
      )}
      {connecting && <IntroConnectAi onClose={() => setConnecting(false)} />}
    </>
  );
}
