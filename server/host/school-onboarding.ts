import { lucideIconName } from "../../shared/lucide-icons.ts";
import { renderLucideAvatar } from "./school-lucide-avatar.ts";
import { botAvatarUrlFromStoredPath } from "../../shared/bot-avatar.ts";
import { saveImage } from "../attachments.ts";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  defaultLanguageForLocale,
  MAX_SUGGESTED_SUBJECTS,
  isSchoolOnboardingRoot,
  isSchoolWidgetAction,
  parseSchoolApplied,
  parseSchoolStep1AContext,
  parseSchoolStep1BValues,
  SCHOOL_ASSISTANT_NAME,
  SCHOOL_DEPARTMENT_NAME,
  subjectKey,
  type PendingSchoolReview,
  type PendingSchoolSuggestions,
  type SchoolAssistantRef,
  type SchoolOnboardingApplied,
  type SchoolOnboardingDraft,
  type SchoolOnboardingState,
  type SchoolOnboardingStatusResponse,
} from "../../shared/school-onboarding.ts";
import { type WidgetAction, type WidgetOther, type WidgetValues } from "../../shared/widget.ts";
import type { BotVisibility, MausColor } from "../../shared/wire.ts";
import { writeFileAtomic } from "../atomic.ts";
import { createAgentCard, type AgentCardStore } from "../chat-widgets.ts";
import { newId, type ModelSelection } from "../contracts.ts";
import type { RequestAuth } from "../request-auth.ts";
import { serverLine } from "../server-lines.ts";
import type { BotRecord, Message, Store } from "../store.ts";
import {
  buildSchoolContextText,
  buildStep1AContextCard,
  buildStep1BSubjectsCard,
  buildStep2Card,
  buildStep3Card,
  type RawWidgetRoot,
  type SchoolOnboardingMode,
} from "./school-onboarding-cards.ts";
import { buildDeterministicFallbackSuggestions, buildDeterministicFallbackTutors, generateSchoolSuggestions, generateTutorPrompts } from "./school-onboarding-generator.ts";
import {
  canAccessSchoolDefaultBot,
  defaultSchoolState,
  draftFromSchoolState,
  mapSchoolValidationMessage,
  readPersistedSchoolState,
  reconcileSchoolAssistants,
  resolveSchoolMausBot,
} from "./school-onboarding-state.ts";

export type { SchoolOnboardingMode };

export type SchoolOnboardingStartResult =
  | { ok: true; message: Message; state: SchoolOnboardingState }
  | { ok: false; status: 400 | 403 | 404 | 409 | 500; error: string };

export type SchoolOnboardingMutationResult =
  | { ok: true; state: SchoolOnboardingState; aiReady: boolean }
  | { ok: false; status: 400 | 403 | 404 | 409 | 500; error: string };

export type SchoolServerPressResult =
  | "refused"
  | { kind: "handled"; message?: Message }
  | { kind: "error"; status: 400 | 403 | 404 | 409 | 500; error: string }
  | null;

export interface SchoolOnboardingHostDeps {
  dataDir: string;
  store: Pick<
    Store,
    "bots" | "bot" | "createBot" | "patchBotProfile" | "deleteBot" | "taskByThread" | "messagesFor" | "patchMessage" | "appendMessage" | "sections" | "changeEmptySection"
  >;
  enabled: () => boolean;
  language: (threadId?: string) => string | undefined;
  resolveUsableModel: () => Promise<ModelSelection | null>;
  generatePromptText?: (input: {
    prompt: string;
    model: ModelSelection;
    signal: AbortSignal;
    timeoutMs: number;
    threadId?: string;
    language?: string;
  }) => Promise<string>;
  generatorTimeoutMs?: number;
  log?: (line: string) => void;
  maxBots: number;
  ownerOrAdmin: (auth: RequestAuth) => boolean;
  sharedVisibility?: (auth: RequestAuth) => BotVisibility | undefined;
  creatorEmail?: (auth: RequestAuth) => string | undefined;
  freshLook?: (bots: readonly BotRecord[]) => { color?: MausColor; mascotBody?: BotRecord["mascotBody"] } | undefined;
  now?: () => number;
}

const SCHOOL_ASSISTANT_TITLE = "AI helper for general school planning";
const SCHOOL_ASSISTANT_DESCRIPTION =
  "AI school assistant for study planning, homework habits, and general school questions. Not a real teacher or verified school curriculum.";
const SCHOOL_ASSISTANT_SOUL = [
  "You are School Assistant, an AI helper in the School department.",
  "Help families and learners organize school schedules, study habits, homework planning, and general school topics.",
  "Always stay transparent that you are an AI helper, not a real teacher, school administrator, or official curriculum authority.",
  "Use the provided general starting context as light framing only. Do not invent school-specific syllabi, class assignments, grading rules, teacher names, or unprovided personal data.",
].join(" ");

export function createSchoolOnboardingHost(deps: SchoolOnboardingHostDeps) {
  const filePath = join(deps.dataDir, "school-onboarding.json");
  const cardStore: AgentCardStore = {
    groupByThread: () => undefined,
    messagesFor: (threadId) => deps.store.messagesFor(threadId),
    patchMessage: (threadId, messageId, patch) => deps.store.patchMessage(threadId, messageId, patch),
    appendMessage: (threadId, message) => deps.store.appendMessage(threadId, message as Parameters<typeof deps.store.appendMessage>[1]),
  };
  let state = readPersistedSchoolState(filePath);
  let mutating = false;
  let suggestionRequest: AbortController | undefined;


  function now(): number {
    return deps.now ? deps.now() : Date.now();
  }

  function writeState(next: SchoolOnboardingState): SchoolOnboardingState {
    mkdirSync(deps.dataDir, { recursive: true });
    writeFileAtomic(filePath, JSON.stringify(next, null, 2), { mode: 0o600 });
    state = next;
    return next;
  }

  function recoverCommit(): void {
    const pending = state.pendingCommit;
    if (!pending) return;
    for (const { id, hidden } of pending.visibility) {
      const bot = deps.store.bot(id);
      if (bot && Boolean(bot.hidden) !== hidden) deps.store.patchBotProfile(id, { hidden });
    }
    for (const id of pending.createdIds) {
      if (deps.store.bot(id)) deps.store.deleteBot(id);
    }
    if (pending.sectionCreated && deps.store.sections.includes(SCHOOL_DEPARTMENT_NAME)) {
      deps.store.changeEmptySection(SCHOOL_DEPARTMENT_NAME, null);
    }
    const { pendingCommit: _pending, ...previous } = state;
    writeState(previous);
  }

  function currentReconciled(): SchoolOnboardingState {
    return reconcileSchoolAssistants(deps.store, state);
  }

  function emailFor(auth?: RequestAuth): string | undefined {
    return auth ? deps.creatorEmail?.(auth)?.trim().toLowerCase() : undefined;
  }

  function canManage(auth?: RequestAuth): boolean {
    const startedBot = state.startedThreadId
      ? deps.store.bots.find((bot) => deps.store.taskByThread(bot.id, state.startedThreadId!))
      : undefined;
    const owner = state.ownerEmail ?? (state.assistants.school && deps.store.bot(state.assistants.school.id)?.createdBy)
      ?? startedBot?.defaultBot?.person;
    return !owner || (auth?.kind === "session" && owner === auth.session.email?.trim().toLowerCase());
  }

  async function statusView(auth?: RequestAuth): Promise<SchoolOnboardingStatusResponse> {
    const model = await deps.resolveUsableModel();
    if (auth && !canManage(auth)) return { state: defaultSchoolState(), aiReady: model !== null, canManage: false };
    const { pendingReview: _review, pendingCommit: _commit, draft: _draft, pendingSuggestions: _suggestions, ...summary } = currentReconciled();
    return { state: summary, aiReady: model !== null };
  }

  try {
    recoverCommit();
  } catch {
    deps.log?.("School setup recovery will retry on the next change.");
  }

  function upsertCard(
    bot: BotRecord,
    threadId: string,
    card: { widget: RawWidgetRoot; fallback_text: string },
    widgetId?: string,
  ): { ok: true; message: Message } | { ok: false; status: 400 | 404 | 409 | 500; error: string } {
    const res = createAgentCard({
      store: cardStore,
      bot: { id: bot.id, name: bot.name, color: bot.color },
      threadId,
      serverCard: true,
      input: {
        tool: widgetId ? "update_widget" : "show_widget",
        ...(widgetId ? { widget_id: widgetId } : {}),
        widget: card.widget,
        fallback_text: card.fallback_text,
      },
    });
    if (!res.ok) return { ok: false, status: res.status as 400 | 404 | 409, error: res.error };
    const message = deps.store.messagesFor(threadId).find((item) => item.id === res.messageId);
    if (!message) return { ok: false, status: 500, error: "Could not read updated onboarding widget." };
    return { ok: true, message };
  }

  function suggestionsMatchContext(
    suggestions: PendingSchoolSuggestions | undefined,
    context: { country?: string; stateOrRegion?: string; grade?: string; language?: string; schoolName?: string },
  ): suggestions is PendingSchoolSuggestions {
    if (!suggestions || !context.country) return false;
    return (
      suggestions.country.toLowerCase() === context.country.toLowerCase() &&
      (suggestions.stateOrRegion ?? "") === (context.stateOrRegion ?? "") &&
      (suggestions.grade ?? "") === (context.grade ?? "") &&
      (suggestions.language ?? "") === (context.language ?? "") &&
      (suggestions.schoolName ?? "") === (context.schoolName ?? "")
    );
  }

  function suggestionsForDraft(reconciled: SchoolOnboardingState, draft: SchoolOnboardingDraft): PendingSchoolSuggestions {
    const suggestions = suggestionsMatchContext(reconciled.pendingSuggestions, draft)
      ? reconciled.pendingSuggestions
      : {
          country: draft.country ?? "",
          schoolTypes: draft.schoolType ? [draft.schoolType] : buildDeterministicFallbackSuggestions(draft.language).schoolTypes,
          subjects: [],
          usedFallback: false,
          createdAt: now(),
        };
    const subjects = new Map<string, string>();
    for (const subject of [
      ...suggestions.subjects,
      ...draft.subjects,
      ...(reconciled.archivedTutors ?? []).map((tutor) => tutor.subject),
    ]) {
      const key = subjectKey(subject);
      if (!subjects.has(key)) subjects.set(key, subject);
    }
    return { ...suggestions, subjects: [...subjects.values()].slice(0, MAX_SUGGESTED_SUBJECTS) };
  }

  async function generateSuggestionsForContext(
    context: { country: string; stateOrRegion?: string; grade?: string; schoolName?: string; language?: string },
    model: ModelSelection,
    lang: string | undefined,
    threadId: string,
    signal: AbortSignal,
  ): Promise<PendingSchoolSuggestions> {
    const res = await generateSchoolSuggestions({
      country: context.country,
      ...(context.stateOrRegion ? { stateOrRegion: context.stateOrRegion } : {}),
      ...(context.grade ? { grade: context.grade } : {}),
      ...(context.schoolName ? { schoolName: context.schoolName } : {}),
      language: context.language ?? defaultLanguageForLocale(lang),
      appLocale: lang,
      timeoutMs: deps.generatorTimeoutMs,
      signal,
      ...(deps.log ? { log: (line: string) => deps.log!(`${line} [model=${model.instanceId}/${model.model}]`) } : {}),
      ...(deps.generatePromptText
        ? {
            generateText: (prompt, opts) =>
              deps.generatePromptText!({
                prompt,
                model,
                signal: opts.signal,
                timeoutMs: opts.timeoutMs,
                threadId,
                language: lang,
              }),
          }
        : {}),
    });
    return {
      country: context.country,
      ...(context.stateOrRegion ? { stateOrRegion: context.stateOrRegion } : {}),
      ...(context.grade ? { grade: context.grade } : {}),
      ...(context.language ? { language: context.language } : {}),
      ...(context.schoolName ? { schoolName: context.schoolName } : {}),
      ...(context.schoolName && res.suggestedSchoolType ? { suggestedSchoolType: res.suggestedSchoolType } : {}),
      schoolTypes: res.schoolTypes,
      subjects: res.subjects,
      usedFallback: res.usedFallback,
      createdAt: now(),
    };
  }

  async function generateForSubjects(
    applied: SchoolOnboardingApplied,
    subjects: readonly string[],
    existingNames: readonly string[],
    model: ModelSelection,
    lang: string | undefined,
    threadId?: string,
  ) {
    return generateTutorPrompts({
      setup: applied,
      subjects,
      existingNames,
      language: lang,
      timeoutMs: deps.generatorTimeoutMs,
      ...(deps.log ? { log: (line: string) => deps.log!(`${line} [model=${model.instanceId}/${model.model}]`) } : {}),
      ...(deps.generatePromptText
        ? {
            generateText: (prompt, opts) =>
              deps.generatePromptText!({
                prompt,
                model,
                signal: opts.signal,
                timeoutMs: opts.timeoutMs,
                threadId,
                language: lang,
              }),
          }
        : {}),
    });
  }

  async function start(input: { threadId?: string; mode?: SchoolOnboardingMode; auth: RequestAuth }): Promise<SchoolOnboardingStartResult> {
    if (!deps.enabled()) return { ok: false, status: 404, error: "Not found" };
    if (!deps.ownerOrAdmin(input.auth) || !canManage(input.auth)) return { ok: false, status: 403, error: "Forbidden." };
    const target = resolveSchoolMausBot(deps.store, input.auth, input.threadId);
    if (!target.ok) return target;
    const { bot: mausBot, threadId } = target;
    const model = await deps.resolveUsableModel();
    const lang = deps.language(threadId);
    if (!model) return { ok: false, status: 409, error: serverLine(lang, "server.school.error.aiRequired") };
    if (!deps.enabled()) return { ok: false, status: 404, error: "Not found" };
    if (!canManage(input.auth) || mutating) return { ok: false, status: 409, error: serverLine(lang, "server.school.error.alreadyRunning") };
    try {
      recoverCommit();
    } catch {
      return { ok: false, status: 500, error: serverLine(lang, "server.school.error.saveFailed") };
    }

    const reconciled = currentReconciled();
    const mode: SchoolOnboardingMode = reconciled.status === "completed" ? "manage" : "setup";
    const draft = reconciled.draft ?? draftFromSchoolState(reconciled, mode);
    const step = reconciled.resumeStep ?? (draft.country && mode === "manage" ? "subjects" : "context");
    const openWidget = deps.store.messagesFor(threadId).find((message) =>
      message.id === reconciled.startedWidgetId && !message.widget?.settled && isSchoolOnboardingRoot(message.widget?.root));
    if (openWidget && reconciled.resumeStep) {
      return { ok: true, message: openWidget, state: reconciled };
    }

    const card = step === "review" && reconciled.pendingReview
      ? buildStep2Card(reconciled.pendingReview, reconciled, lang)
      : step === "subjects"
        ? buildStep1BSubjectsCard(draft, suggestionsForDraft(reconciled, draft), mode, lang)
        : buildStep1AContextCard(draft, mode, lang);
    const rendered = upsertCard(mausBot, threadId, card, openWidget?.id);
    if (!rendered.ok) return rendered;
    suggestionRequest?.abort();
    const ownerEmail = emailFor(input.auth);
    const next = writeState({
      ...reconciled,
      ...(ownerEmail ? { ownerEmail } : {}),
      draft,
      resumeStep: step,
      startedThreadId: threadId,
      startedWidgetId: rendered.message.id,
      updatedAt: now(),
    });
    return { ok: true, message: rendered.message, state: next };
  }

  async function applySetup(input: {
    reviewId: string;
    auth: RequestAuth;
    threadId: string;
    messageId: string;
  }): Promise<SchoolOnboardingMutationResult> {
    const lang = deps.language(input.threadId);
    const stale = { ok: false, status: 409, error: serverLine(lang, "server.school.error.reviewStale") } as const;
    if (mutating) return { ok: false, status: 409, error: serverLine(lang, "server.school.error.alreadyRunning") };
    mutating = true;
    try {
      recoverCommit();
      const model = await deps.resolveUsableModel();
      if (!deps.enabled()) return { ok: false, status: 404, error: "Not found" };
      if (!canManage(input.auth) || state.startedThreadId !== input.threadId || state.startedWidgetId !== input.messageId) return stale;
      if (!model) return { ok: false, status: 409, error: serverLine(lang, "server.school.error.aiRequired") };
      const previous = currentReconciled();
      if (previous.lastReviewId === input.reviewId) return { ok: true, state: previous, aiReady: true };
      const review = previous.pendingReview;
      if (!review || review.reviewId !== input.reviewId) return stale;

      const wantedKeys = new Set(review.applied.subjects.map(subjectKey));
      const existingSchool = previous.assistants.school;
      const toArchive = previous.assistants.tutors.filter((tutor) => !wantedKeys.has(tutor.subjectKey));
      const toRestore = (previous.archivedTutors ?? []).filter((tutor) => wantedKeys.has(tutor.subjectKey));
      const retained = new Map([...previous.assistants.tutors, ...toRestore].map((tutor) => [tutor.subjectKey, tutor]));
      const previews = new Map(review.tutors.map((tutor) => [tutor.subjectKey, tutor]));
      const toCreate = review.applied.subjects.filter((subject) => !retained.has(subjectKey(subject)));
      const plannedTutors = toCreate.map((subject) => previews.get(subjectKey(subject)));
      if (plannedTutors.some((tutor) => !tutor)) return stale;

      for (const tutor of toArchive) {
        const bot = deps.store.bot(tutor.id);
        if (bot?.chiefOfStaff) return { ok: false, status: 409, error: serverLine(lang, "server.school.error.tutorChief", { name: bot.name }) };
        if (bot && (bot.busy || bot.tasks?.some((task) => task.busy))) {
          return { ok: false, status: 409, error: serverLine(lang, "server.school.error.tutorBusy", { name: bot.name }) };
        }
      }
      const creating = (existingSchool ? 0 : 1) + toCreate.length;
      if (creating && deps.store.bots.length + creating > deps.maxBots) {
        return { ok: false, status: 409, error: serverLine(lang, "server.school.error.capacity") };
      }

      const createdIds = Array.from({ length: creating }, () => newId());
      const visibility = [...toArchive, ...toRestore].map(({ id }) => ({ id, hidden: Boolean(deps.store.bot(id)?.hidden) }));
      writeState({
        ...previous,
        pendingCommit: { createdIds, visibility, sectionCreated: !deps.store.sections.includes(SCHOOL_DEPARTMENT_NAME) },
      });

      const sharedVisibility = deps.sharedVisibility?.(input.auth);
      const creator = emailFor(input.auth);
      let nextId = 0;
      const createAssistant = (spec: {
        name: string;
        title: string;
        description: string;
        soul: string;
        greeting: string;
        schoolStarter?: { subject: string };
        icon?: string;
      }): SchoolAssistantRef => {
        const look = deps.freshLook?.(deps.store.bots);
        let avatarUrl: string | null = null;
        if (spec.icon) {
          avatarUrl = botAvatarUrlFromStoredPath(saveImage(renderLucideAvatar(spec.icon), "image/png").path);
          if (!avatarUrl) throw new Error("Could not save tutor avatar");
        }
        const created = deps.store.createBot(
          {
            name: spec.name, title: spec.title, description: spec.description, soul: spec.soul,
            section: SCHOOL_DEPARTMENT_NAME, modelSelection: model,
            ...(look?.color ? { color: look.color } : {}),
            ...(look?.mascotBody ? { mascotBody: look.mascotBody } : {}),
            ...(creator ? { createdBy: creator } : {}),
            ...(sharedVisibility !== undefined ? { visibility: sharedVisibility } : {}),
          },
          {
            id: createdIds[nextId++],
            seedMessages: false,
            settle: (bot) => Object.assign(bot, { approvalMode: "ask", autoApprove: false, computer: "off", composio: false, ...(avatarUrl ? { avatarUrl, avatarCrop: "circle", lucideIcon: spec.icon } : {}) }),
          },
        );
        deps.store.appendMessage(created.threadId, {
          role: "bot", kind: "text", text: spec.greeting,
          ...(spec.schoolStarter ? { schoolStarter: spec.schoolStarter } : {}),
        });
        return { id: created.id, name: created.name, threadId: created.threadId };
      };

      const school = existingSchool ?? createAssistant({
        name: SCHOOL_ASSISTANT_NAME, title: SCHOOL_ASSISTANT_TITLE,
        description: SCHOOL_ASSISTANT_DESCRIPTION, soul: SCHOOL_ASSISTANT_SOUL,
        greeting: serverLine(lang, "server.school.assistant.schoolGreeting"),
      });
      for (const tutor of plannedTutors) {
        if (!tutor) continue;
        const ref = createAssistant({
          name: tutor.displayName,
          title: serverLine(lang, "server.school.assistant.tutorTitle", { subject: tutor.subject }),
          description: serverLine(lang, "server.school.assistant.tutorDescription", { subject: tutor.subject }),
          soul: tutor.systemPrompt,
          greeting: serverLine(lang, "server.school.assistant.tutorGreeting", { name: tutor.displayName, subject: tutor.subject }),
          schoolStarter: { subject: tutor.subject },
          icon: lucideIconName(tutor.icon),
        });
        retained.set(tutor.subjectKey, { ...ref, subject: tutor.subject, subjectKey: tutor.subjectKey });
      }
      for (const tutor of toArchive) deps.store.patchBotProfile(tutor.id, { hidden: true });
      for (const tutor of toRestore) deps.store.patchBotProfile(tutor.id, { hidden: false });

      const {
        pendingCommit: _commit, pendingReview: _review, draft: _draft, resumeStep: _step, ...saved
      } = state;
      const next = writeState({
        ...saved,
        status: "completed",
        applied: review.applied,
        assistants: { school, tutors: review.applied.subjects.map((subject) => retained.get(subjectKey(subject))!) },
        archivedTutors: [...(previous.archivedTutors ?? []).filter((tutor) => !wantedKeys.has(tutor.subjectKey)), ...toArchive],
        lastReviewId: review.reviewId,
        updatedAt: now(),
      });
      return { ok: true, state: next, aiReady: true };
    } catch {
      try {
        recoverCommit();
      } catch {
        deps.log?.("School setup recovery will retry on the next change.");
      }
      return { ok: false, status: 500, error: serverLine(lang, "server.school.error.saveFailed") };
    } finally {
      mutating = false;
    }
  }

  async function serverPress(
    bot: BotRecord,
    threadId: string,
    messageId: string,
    action: WidgetAction,
    auth: RequestAuth,
    press?: { ref: string; rev: number; values: WidgetValues; other?: WidgetOther; sendId?: string },
  ): Promise<SchoolServerPressResult> {
    if (!isSchoolWidgetAction(action)) return null;
    if (!deps.enabled()) return { kind: "error", status: 404, error: "School onboarding is disabled." };
    if (!deps.ownerOrAdmin(auth) || !canManage(auth)) return "refused";
    if (!canAccessSchoolDefaultBot(bot, auth) || !deps.store.taskByThread(bot.id, threadId)) {
      return { kind: "error", status: 403, error: "Forbidden." };
    }
    const message = deps.store.messagesFor(threadId).find((item) => item.id === messageId);
    if (!message?.serverCard || !isSchoolOnboardingRoot(message.widget?.root)) {
      return { kind: "error", status: 403, error: "Forbidden." };
    }

    const lang = deps.language(threadId);
    const stale = { kind: "error", status: 409, error: serverLine(lang, "server.school.error.reviewStale") } as const;
    if (state.startedThreadId !== threadId || state.startedWidgetId !== messageId || (press && (message.widget!.rev ?? 0) !== press.rev)) {
      return stale;
    }
    if (mutating) return { kind: "error", status: 409, error: serverLine(lang, "server.school.error.alreadyRunning") };
    try {
      recoverCommit();
    } catch {
      return { kind: "error", status: 500, error: serverLine(lang, "server.school.error.saveFailed") };
    }
    const previous = currentReconciled();
    const epoch = state;
    const mode: SchoolOnboardingMode = previous.status === "completed" ? "manage" : "setup";
    const draft = previous.draft ?? draftFromSchoolState(previous, mode);
    const payload = (action.payload ?? {}) as { reviewId?: string; manual?: boolean };
    const errorFor = (code: Parameters<typeof mapSchoolValidationMessage>[1]) => ({
      kind: "error", status: 400, error: mapSchoolValidationMessage(lang, code),
    } as const);
    const current = () => deps.enabled() && state === epoch && !mutating;
    const replace = (card: Parameters<typeof upsertCard>[2]): SchoolServerPressResult => {
      const updated = upsertCard(bot, threadId, card, messageId);
      return updated.ok ? { kind: "handled", message: updated.message } : { kind: "error", status: updated.status, error: updated.error };
    };
    const transition = (next: SchoolOnboardingState, card: Parameters<typeof upsertCard>[2]): SchoolServerPressResult => {
      try {
        writeState({ ...next, updatedAt: now() });
        return replace(card);
      } catch {
        return { kind: "error", status: 500, error: serverLine(lang, "server.school.error.saveFailed") };
      }
    };
    const readContext = (required: boolean) => parseSchoolStep1AContext(press?.values ?? {}, { requireComplete: required, other: press?.other });
    const readSubjects = () => parseSchoolStep1BValues(press?.values ?? {}, {
      suggestedSubjects: suggestionsForDraft(previous, draft).subjects, other: press?.other,
    });
    const updatedSubjects = (selection: Extract<ReturnType<typeof readSubjects>, { ok: true }>) => ({
      ...draft, schoolType: draft.schoolName ? draft.schoolType : selection.schoolType, subjects: selection.subjects,
    });
    const showSubjects = (next: SchoolOnboardingState, nextDraft: SchoolOnboardingDraft) =>
      transition({ ...next, draft: nextDraft, resumeStep: "subjects" }, buildStep1BSubjectsCard(
        nextDraft, suggestionsForDraft(next, nextDraft), mode, lang,
      ));

    switch (action.type) {
      case "school_suggest_context": {
        const parsed = readContext(true);
        if (!parsed.ok) return errorFor(parsed.code);
        if (!parsed.context.country) return errorFor("missingCountry");
        const schoolName = Object.hasOwn(press?.values ?? {}, "schoolName") ? parsed.context.schoolName : draft.schoolName;
        const context = { ...parsed.context, country: parsed.context.country, ...(schoolName ? { schoolName } : {}) };
        suggestionRequest?.abort();
        const controller = new AbortController();
        suggestionRequest = controller;
        const model = payload.manual ? null : await deps.resolveUsableModel();
        if (!current() || controller.signal.aborted) return stale;
        const suggestions = model
          ? await generateSuggestionsForContext(context, model, lang, threadId, controller.signal)
          : {
              country: context.country, stateOrRegion: context.stateOrRegion, grade: context.grade, language: context.language, schoolName: context.schoolName,
              ...buildDeterministicFallbackSuggestions(context.language, lang), createdAt: now(),
            };
        if (controller.signal.aborted) return stale;
        suggestionRequest = undefined;
        if (!current()) return stale;
        const pendingSuggestions = suggestions;
        const nextDraft = {
          ...context,
          ...(suggestionsMatchContext(previous.pendingSuggestions, context) && draft.schoolType
            ? { schoolType: draft.schoolType }
            : suggestions.suggestedSchoolType ? { schoolType: suggestions.suggestedSchoolType } : {}),
          subjects: draft.subjects,
        };
        return showSubjects({ ...previous, pendingReview: undefined, pendingSuggestions }, nextDraft);
      }
      case "school_retry_suggestions": {
        const selected = readSubjects();
        if (!selected.ok) return errorFor(selected.code);
        if (!draft.country) return errorFor("missingCountry");
        const model = await deps.resolveUsableModel();
        if (!current()) return stale;
        const nextDraft = updatedSubjects(selected);
        const controller = new AbortController();
        suggestionRequest?.abort();
        suggestionRequest = controller;
        const suggestions = model
          ? await generateSuggestionsForContext({ ...nextDraft, country: draft.country }, model, lang, threadId, controller.signal)
          : { ...buildDeterministicFallbackSuggestions(draft.language, lang), country: draft.country, schoolName: draft.schoolName, createdAt: now() };
        if (controller.signal.aborted || !current()) return stale;
        suggestionRequest = undefined;
        return showSubjects({ ...previous, pendingSuggestions: suggestions }, nextDraft);
      }
      case "school_assistant_only":
      case "school_review": {
        let nextDraft: SchoolOnboardingDraft;
        if (action.type === "school_assistant_only") {
          if (mode === "manage") return stale;
          const parsed = readContext(false);
          if (!parsed.ok) return errorFor(parsed.code);
          nextDraft = { ...parsed.context, subjects: [] };
        } else {
          const selected = readSubjects();
          if (!selected.ok) return errorFor(selected.code);
          nextDraft = updatedSubjects(selected);
        }
        const parsed = parseSchoolApplied(nextDraft);
        if (!parsed.ok) return errorFor(parsed.code);
        const existing = new Set([...previous.assistants.tutors, ...(previous.archivedTutors ?? [])].map((tutor) => tutor.subjectKey));
        const newSubjects = parsed.applied.subjects.filter((subject) => !existing.has(subjectKey(subject)));
        const model = newSubjects.length ? await deps.resolveUsableModel() : null;
        if (!current()) return stale;
        const names = [SCHOOL_ASSISTANT_NAME, ...deps.store.bots.map((bot) => bot.name)];
        const generated = model
          ? await generateForSubjects(parsed.applied, newSubjects, names, model, lang, threadId)
          : buildDeterministicFallbackTutors(parsed.applied, newSubjects, names, lang);
        if (!current()) return stale;
        const review: PendingSchoolReview = {
          reviewId: newId(), mode, applied: parsed.applied,
          assumptions: newSubjects.length ? generated.assumptions : [],
          tutors: generated.tutors, usedFallback: newSubjects.length > 0 && generated.usedFallback, createdAt: now(),
        };
        return transition({ ...previous, draft: parsed.applied, pendingReview: review, resumeStep: "review" },
          buildStep2Card(review, previous, lang));
      }
      case "school_back_context": {
        const selected = readSubjects();
        if (!selected.ok) return errorFor(selected.code);
        const nextDraft = updatedSubjects(selected);
        return transition({ ...previous, draft: nextDraft, pendingReview: undefined, resumeStep: "context" },
          buildStep1AContextCard(nextDraft, mode, lang));
      }
      case "school_back": {
        if (!previous.pendingReview || previous.pendingReview.reviewId !== payload.reviewId) return stale;
        const next = { ...previous, pendingReview: undefined };
        if (draft.country && previous.pendingSuggestions) return showSubjects(next, draft);
        if (mode === "manage" && draft.country) return showSubjects(next, draft);
        return transition({ ...next, resumeStep: "context" }, buildStep1AContextCard(draft, mode, lang));
      }
      case "school_defer": {
        if (mode !== "setup") return stale;
        let nextDraft = draft;
        const step = previous.resumeStep;
        if (!step) return stale;
        if (step === "subjects") {
          const selected = readSubjects();
          if (!selected.ok) return errorFor(selected.code);
          nextDraft = updatedSubjects(selected);
        } else if (step !== "review") {
          const parsed = readContext(false);
          if (!parsed.ok) return errorFor(parsed.code);
          nextDraft = { ...parsed.context, subjects: draft.subjects };
        }
        try {
          writeState({ ...previous, status: "deferred", draft: nextDraft, resumeStep: step, updatedAt: now() });
          const patched = deps.store.patchMessage(threadId, messageId, {
            widget: {
              ...message.widget!,
              settled: { ref: press?.ref ?? "later", label: serverLine(lang, "server.school.settled.later"), tone: "cancel", at: now() },
            },
          });
          return { kind: "handled", ...(patched ? { message: patched } : {}) };
        } catch {
          return { kind: "error", status: 500, error: serverLine(lang, "server.school.error.saveFailed") };
        }
      }
      case "school_apply": {
        if (typeof payload.reviewId !== "string") return stale;
        const result = await applySetup({ reviewId: payload.reviewId, auth, threadId, messageId });
        if (!result.ok) return { kind: "error", status: result.status, error: result.error };
        return replace(buildStep3Card(result.state, lang));
      }
      case "school_manage": {
        if (mode !== "manage") return stale;
        if (draft.country) return showSubjects(previous, draft);
        return transition({ ...previous, draft, resumeStep: "context" }, buildStep1AContextCard(draft, mode, lang));
      }
      case "school_manage_cancel": {
        if (mode !== "manage") return stale;
        const next = { ...previous, pendingReview: undefined, draft: undefined, resumeStep: undefined };
        return transition(next, buildStep3Card(next, lang));
      }
    }
  }

  function systemPrompt(botId: string): string {
    return buildSchoolContextText(state, botId, deps.language());
  }

  return {
    enabled: deps.enabled,
    ownerOrAdmin: deps.ownerOrAdmin,
    statusView,
    start,
    serverPress,
    systemPrompt,
    state: currentReconciled,
  };
}

export type SchoolOnboardingHost = ReturnType<typeof createSchoolOnboardingHost>;
