import { BookOpen, ClipboardList, Sparkles, X } from "lucide-react";
import { useId, useState } from "react";
import type { Bot, Message } from "../../state/store";
import { useStoreDispatch, useStoreSelector } from "../../state/store-select";
import { cn } from "../../lib/cn";
import { appendComposerDraft, storeDraftPart, storedDraftPart } from "../../lib/drafts";
import { schoolExperienceEnabled } from "../../lib/feature-flags";
import { t } from "../../lib/i18n";
import { ASK_BUTTON_SHAPE, ASK_CHIP_IDLE, returnFocusToComposer } from "../AskCard";
import { ELEVATED_CARD } from "../elevated";

export const SCHOOL_STARTER_DISMISSED_KEY = "school_tutor_starter_dismissed";

export interface SchoolTutorStarterChip {
  id: "knowledge" | "topic" | "practice";
  mode: "draft" | "send";
  label: string;
  prompt: string;
}

export function isSchoolTutorStarterDismissed(threadId: string): boolean {
  return Boolean(threadId) && storedDraftPart(SCHOOL_STARTER_DISMISSED_KEY, threadId) === "1";
}

export function dismissSchoolTutorStarter(threadId: string): void {
  if (!threadId) return;
  storeDraftPart(SCHOOL_STARTER_DISMISSED_KEY, threadId, "1");
}

export function resolveSchoolTutorStarter(input: {
  schoolEnabled: boolean;
  bot: Pick<Bot, "id" | "threadId" | "hidden" | "defaultBot">;
  messages: readonly Pick<Message, "role" | "schoolStarter">[];
  canWrite: boolean;
  dismissed?: boolean;
}): { subject: string } | null {
  if (!input.schoolEnabled) return null;
  if (input.bot.hidden || input.bot.defaultBot) return null;
  if (!input.canWrite) return null;
  if (input.messages.length === 0) return null;
  if (input.messages.some((message) => message.role === "user")) return null;
  if (input.dismissed ?? isSchoolTutorStarterDismissed(input.bot.threadId)) return null;
  for (const message of input.messages) {
    if (message.role !== "bot") continue;
    const subject = message.schoolStarter?.subject?.trim();
    if (subject) return { subject };
  }
  return null;
}

export function buildSchoolTutorStarterChips(subject: string): SchoolTutorStarterChip[] {
  return [
    {
      id: "knowledge",
      mode: "draft",
      label: t("schoolOnboarding.tutorStarter.chips.knowledge.label"),
      prompt: t("schoolOnboarding.tutorStarter.chips.knowledge.prompt", { subject }),
    },
    {
      id: "topic",
      mode: "draft",
      label: t("schoolOnboarding.tutorStarter.chips.topic.label"),
      prompt: t("schoolOnboarding.tutorStarter.chips.topic.prompt", { subject }),
    },
    {
      id: "practice",
      mode: "send",
      label: t("schoolOnboarding.tutorStarter.chips.practice.label"),
      prompt: t("schoolOnboarding.tutorStarter.chips.practice.prompt", { subject }),
    },
  ];
}

function chipIcon(id: SchoolTutorStarterChip["id"]) {
  if (id === "knowledge") return <BookOpen size={16} className="shrink-0 text-ink-secondary" aria-hidden="true" />;
  if (id === "topic") return <ClipboardList size={16} className="shrink-0 text-ink-secondary" aria-hidden="true" />;
  return <Sparkles size={16} className="shrink-0 text-ink-secondary" aria-hidden="true" />;
}

export function SchoolTutorStarter({
  bot,
  messages,
  canWrite,
}: {
  bot: Bot;
  messages: Message[];
  canWrite: boolean;
}) {
  const headingId = useId();
  const config = useStoreSelector((s) => s.config);
  const dispatch = useStoreDispatch();
  const [dismissedThreads, setDismissedThreads] = useState<Record<string, true>>({});

  const starter = resolveSchoolTutorStarter({
    schoolEnabled: schoolExperienceEnabled(config),
    bot,
    messages,
    canWrite,
    dismissed: dismissedThreads[bot.threadId] === true || isSchoolTutorStarterDismissed(bot.threadId),
  });
  if (!starter) return null;

  const chips = buildSchoolTutorStarterChips(starter.subject);
  const draftKey = `bot:${bot.id}:${bot.threadId}`;

  const markDismissed = () => {
    dismissSchoolTutorStarter(bot.threadId);
    setDismissedThreads((prev) => ({ ...prev, [bot.threadId]: true }));
  };

  const handleChipClick = (chip: SchoolTutorStarterChip) => {
    markDismissed();
    if (chip.mode === "draft") {
      appendComposerDraft(draftKey, chip.prompt);
      returnFocusToComposer();
      return;
    }
    dispatch({ type: "send", botId: bot.id, threadId: bot.threadId, text: chip.prompt });
  };

  const handleDismiss = () => {
    markDismissed();
    returnFocusToComposer();
  };

  return (
    <section
      aria-labelledby={headingId}
      className={cn("w-full max-w-[560px] rounded-4xl px-4 py-3.5 text-start", ELEVATED_CARD)}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 id={headingId} dir="auto" className="min-w-0 text-[15px] font-medium leading-[22px] text-ink">
            {t("schoolOnboarding.tutorStarter.title", { subject: starter.subject })}
          </h3>
          <p className="mt-1 text-[13px] leading-[18px] text-ink-secondary">
            {t("schoolOnboarding.tutorStarter.subtitle")}
          </p>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label={t("schoolOnboarding.tutorStarter.dismiss")}
          className="inline-flex size-8 touch:min-h-[44px] touch:min-w-[44px] shrink-0 items-center justify-center rounded-full text-ink-tertiary transition-colors motion-reduce:transition-none hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {chips.map((chip) => (
          <button
            key={chip.id}
            type="button"
            onClick={() => handleChipClick(chip)}
            className={cn(
              ASK_BUTTON_SHAPE,
              ASK_CHIP_IDLE,
              "border text-start text-[13px] font-normal motion-reduce:transition-none touch:min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
            )}
          >
            {chipIcon(chip.id)}
            <span dir="auto">{chip.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
