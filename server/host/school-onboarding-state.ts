import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";
import { defaultBotPerson, viewersDefaultBot } from "../../shared/default-bot.ts";
import {
  MAX_SCHOOL_FIELD_LENGTH,
  MAX_SCHOOL_GRADE_LENGTH,
  MAX_SCHOOL_LANGUAGE_LENGTH,
  MAX_SCHOOL_NAME_LENGTH,
  MAX_SCHOOL_SUBJECTS,
  MAX_SUGGESTED_SCHOOL_TYPES,
  MAX_SUGGESTED_SUBJECTS,
  SCHOOL_DEPARTMENT_NAME,
  SCHOOL_ONBOARDING_STATUSES,
  type SchoolAssistantRef,
  type SchoolOnboardingDraft,
  type SchoolOnboardingState,
  type SchoolTutorRef,
  type SchoolValidationErrorCode,
} from "../../shared/school-onboarding.ts";
import type { RequestAuth } from "../request-auth.ts";
import { serverLine } from "../server-lines.ts";
import type { BotRecord, Store } from "../store.ts";
import type { SchoolOnboardingMode } from "./school-onboarding-cards.ts";

const persistedAssistantSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  threadId: z.string().min(1),
}).strict();

const persistedTutorSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  threadId: z.string().min(1),
  subject: z.string().min(1).max(MAX_SCHOOL_FIELD_LENGTH),
  subjectKey: z.string().min(1).max(MAX_SCHOOL_FIELD_LENGTH),
});

const persistedDraftSchema = z.object({
  country: z.string().min(1).max(MAX_SCHOOL_FIELD_LENGTH).optional(),
  stateOrRegion: z.string().min(1).max(MAX_SCHOOL_FIELD_LENGTH).optional(),
  schoolType: z.string().min(1).max(MAX_SCHOOL_FIELD_LENGTH).optional(),
  grade: z.string().min(1).max(MAX_SCHOOL_GRADE_LENGTH).optional(),
  schoolName: z.string().min(1).max(MAX_SCHOOL_NAME_LENGTH).optional(),
  language: z.string().min(1).max(MAX_SCHOOL_LANGUAGE_LENGTH).optional(),
  subjects: z.array(z.string().min(1).max(MAX_SCHOOL_FIELD_LENGTH)).max(MAX_SCHOOL_SUBJECTS),
}).strict();

const persistedAppliedSchema = z.object({
  country: z.string().min(1).max(MAX_SCHOOL_FIELD_LENGTH).optional(),
  stateOrRegion: z.string().min(1).max(MAX_SCHOOL_FIELD_LENGTH).optional(),
  schoolType: z.string().min(1).max(MAX_SCHOOL_FIELD_LENGTH).optional(),
  grade: z.string().min(1).max(MAX_SCHOOL_GRADE_LENGTH).optional(),
  schoolName: z.string().min(1).max(MAX_SCHOOL_NAME_LENGTH).optional(),
  language: z.string().min(1).max(MAX_SCHOOL_LANGUAGE_LENGTH).optional(),
  subjects: z.array(z.string().min(1).max(MAX_SCHOOL_FIELD_LENGTH)).max(MAX_SCHOOL_SUBJECTS),
}).strict();

const persistedPendingReviewSchema = z.object({
  reviewId: z.string().min(1),
  mode: z.enum(["setup", "manage"]),
  applied: persistedAppliedSchema,
  assumptions: z.array(z.string()),
  tutors: z.array(
    z.object({
      subject: z.string().min(1),
      subjectKey: z.string().min(1),
      displayName: z.string().min(1),
      systemPrompt: z.string().min(1),
      icon: z.string().optional(),
    }).strict(),
  ),
  usedFallback: z.boolean(),
  createdAt: z.number().finite(),
}).strict();

const persistedPendingSuggestionsSchema = z.object({
  schoolName: z.string().min(1).max(MAX_SCHOOL_NAME_LENGTH).optional(),
  suggestedSchoolType: z.string().min(1).max(MAX_SCHOOL_FIELD_LENGTH).optional(),
  country: z.string().min(1).max(MAX_SCHOOL_FIELD_LENGTH),
  stateOrRegion: z.string().min(1).max(MAX_SCHOOL_FIELD_LENGTH).optional(),
  grade: z.string().min(1).max(MAX_SCHOOL_GRADE_LENGTH).optional(),
  language: z.string().min(1).max(MAX_SCHOOL_LANGUAGE_LENGTH).optional(),
  schoolTypes: z.array(z.string().min(1).max(MAX_SCHOOL_FIELD_LENGTH)).max(MAX_SUGGESTED_SCHOOL_TYPES),
  subjects: z.array(z.string().min(1).max(MAX_SCHOOL_FIELD_LENGTH)).max(MAX_SUGGESTED_SUBJECTS),
  usedFallback: z.boolean(),
  createdAt: z.number().finite(),
}).strict();

const persistedSchoolStateSchema = z.object({
  version: z.literal(2),
  status: z.enum(SCHOOL_ONBOARDING_STATUSES),
  department: z.literal(SCHOOL_DEPARTMENT_NAME),
  draft: persistedDraftSchema.optional(),
  applied: persistedAppliedSchema.optional(),
  assistants: z.object({
    school: persistedAssistantSchema.optional(),
    tutors: z.array(persistedTutorSchema),
  }).strict(),
  pendingSuggestions: persistedPendingSuggestionsSchema.optional(),
  pendingReview: persistedPendingReviewSchema.optional(),
  ownerEmail: z.string().optional(),
  resumeStep: z.enum(["context", "subjects", "review"]).optional(),
  archivedTutors: z.array(persistedTutorSchema).optional(),
  lastReviewId: z.string().optional(),
  pendingCommit: z.object({
    createdIds: z.array(z.string()),
    visibility: z.array(z.object({ id: z.string(), hidden: z.boolean() })),
    sectionCreated: z.boolean(),
  }).optional(),
  startedThreadId: z.string().min(1).optional(),
  startedWidgetId: z.string().min(1).optional(),
  updatedAt: z.number().finite(),
}).strict();

export function defaultSchoolState(updatedAt = 0): SchoolOnboardingState {
  return {
    version: 2,
    status: "not_started",
    department: SCHOOL_DEPARTMENT_NAME,
    assistants: { tutors: [] },
    updatedAt,
  };
}

export function readPersistedSchoolState(filePath: string): SchoolOnboardingState {
  if (!existsSync(filePath)) return defaultSchoolState();
  try {
    const raw = JSON.parse(readFileSync(filePath, "utf8")) as unknown;
    const parsed = persistedSchoolStateSchema.safeParse(raw);
    if (parsed.success) return parsed.data;
    return defaultSchoolState();
  } catch {
    return defaultSchoolState();
  }
}

export function mapSchoolValidationMessage(lang: string | undefined, code: SchoolValidationErrorCode): string {
  switch (code) {
    case "schoolNameTooLong":
      return serverLine(lang, "server.school.error.schoolNameTooLong");
    case "tooManySubjects":
      return serverLine(lang, "server.school.error.tooManySubjects");
    case "fieldTooLong":
      return serverLine(lang, "server.school.error.fieldTooLong");
    case "missingCountry":
      return serverLine(lang, "server.school.error.missingCountry");
    case "invalidFields":
      return serverLine(lang, "server.school.error.invalidFields");
  }
}

function liveAssistantRef(store: Pick<Store, "bot">, ref: SchoolAssistantRef | undefined): SchoolAssistantRef | undefined {
  if (!ref) return undefined;
  const bot = store.bot(ref.id);
  if (!bot) return undefined;
  return { id: bot.id, name: bot.name, threadId: bot.threadId };
}

function liveTutorRef(store: Pick<Store, "bot">, ref: SchoolTutorRef): SchoolTutorRef | undefined {
  const bot = store.bot(ref.id);
  if (!bot) return undefined;
  return {
    ...ref,
    name: bot.name,
    threadId: bot.threadId,
  };
}

export function reconcileSchoolAssistants(store: Pick<Store, "bot">, state: SchoolOnboardingState): SchoolOnboardingState {
  const school = liveAssistantRef(store, state.assistants.school);
  const archivedTutors = state.archivedTutors?.map((tutor) => liveTutorRef(store, tutor)).filter((tutor) => tutor !== undefined);
  const tutors = state.assistants.tutors
    .map((tutor) => liveTutorRef(store, tutor))
    .filter((tutor): tutor is SchoolTutorRef => tutor !== undefined);
  return {
    ...state,
    ...(archivedTutors ? { archivedTutors } : {}),
    assistants: {
      ...(school ? { school } : {}),
      tutors,
    },
  };
}

function authEmail(auth: RequestAuth | undefined): string {
  return auth?.kind === "session" ? auth.session.email?.trim().toLowerCase() ?? "" : "";
}

export function canAccessSchoolDefaultBot(bot: BotRecord, auth: RequestAuth): boolean {
  if (!bot.defaultBot || bot.hidden) return false;
  const person = defaultBotPerson(bot);
  if (!person) return true;
  return auth.kind === "session" && authEmail(auth) === person;
}

export type MausBotResolution =
  | { ok: true; bot: BotRecord; threadId: string }
  | { ok: false; status: 403 | 404 | 409; error: string };

export function resolveSchoolMausBot(
  store: Pick<Store, "bots" | "taskByThread">,
  auth: RequestAuth,
  threadId?: string,
): MausBotResolution {
  const liveDefaults = store.bots.filter((bot) => Boolean(bot.defaultBot) && !bot.hidden);
  if (threadId) {
    const owner = liveDefaults.find((bot) => store.taskByThread(bot.id, threadId));
    if (!owner) return { ok: false, status: 404, error: "Conversation not found." };
    if (!canAccessSchoolDefaultBot(owner, auth)) return { ok: false, status: 403, error: "Forbidden." };
    return { ok: true, bot: owner, threadId };
  }
  const email = auth.kind === "session" ? auth.session.email : undefined;
  const bot = viewersDefaultBot(liveDefaults, email);
  if (!bot) return { ok: false, status: 409, error: "MausBot is not ready yet." };
  return { ok: true, bot, threadId: bot.threadId };
}

export function visibleSchoolStateFor(
  store: Pick<Store, "bots" | "taskByThread">,
  state: SchoolOnboardingState,
  auth?: RequestAuth,
): SchoolOnboardingState {
  if (!state.startedThreadId) return state;
  const owner = store.bots.find((bot) => store.taskByThread(bot.id, state.startedThreadId!));
  const person = owner ? defaultBotPerson(owner) : "";
  if (!owner || (person && (!auth || !canAccessSchoolDefaultBot(owner, auth)))) {
    return defaultSchoolState();
  }
  return state;
}

export function draftFromSchoolState(state: SchoolOnboardingState, mode: SchoolOnboardingMode): SchoolOnboardingDraft {
  if (mode === "manage" && state.applied) {
    return {
      ...(state.applied.country ? { country: state.applied.country } : {}),
      ...(state.applied.stateOrRegion ? { stateOrRegion: state.applied.stateOrRegion } : {}),
      ...(state.applied.schoolType ? { schoolType: state.applied.schoolType } : {}),
      ...(state.applied.grade ? { grade: state.applied.grade } : {}),
      ...(state.applied.schoolName ? { schoolName: state.applied.schoolName } : {}),
      ...(state.applied.language ? { language: state.applied.language } : {}),
      subjects: [...state.applied.subjects],
    };
  }
  const source = state.draft ?? state.applied;
  if (!source) {
    return {
      subjects: [],
    };
  }
  return {
    ...(source.country ? { country: source.country } : {}),
    ...(source.stateOrRegion ? { stateOrRegion: source.stateOrRegion } : {}),
    ...(source.schoolType ? { schoolType: source.schoolType } : {}),
    ...(source.grade ? { grade: source.grade } : {}),
    ...(source.schoolName ? { schoolName: source.schoolName } : {}),
    ...(source.language ? { language: source.language } : {}),
    subjects: [...source.subjects],
  };
}
