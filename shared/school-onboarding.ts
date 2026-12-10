import { z } from "zod";
import type { WidgetAction, WidgetNode, WidgetOther, WidgetRoot, WidgetValues } from "../packages/phone-protocol/src/widget.ts";

export const SCHOOL_DEPARTMENT_NAME = "School" as const;
export const SCHOOL_ASSISTANT_NAME = "School Assistant" as const;
export const MAX_SCHOOL_FIELD_LENGTH = 80;
export const MAX_SCHOOL_GRADE_LENGTH = 40;
export const MAX_SCHOOL_NAME_LENGTH = 120;
export const MAX_SCHOOL_LANGUAGE_LENGTH = 40;
export const MAX_SCHOOL_SUBJECTS = 20;
export const MAX_SUGGESTED_SCHOOL_TYPES = 12;
export const MAX_SUGGESTED_SUBJECTS = 14;
export const MAX_TUTOR_DISPLAY_NAME_LENGTH = 60;
export const MIN_TUTOR_SYSTEM_PROMPT_LENGTH = 20;

export const SCHOOL_ONBOARDING_STATUSES = ["not_started", "deferred", "completed"] as const;
export type SchoolOnboardingStatus = (typeof SCHOOL_ONBOARDING_STATUSES)[number];

export const SCHOOL_COUNTRY_SUGGESTIONS = [
  { value: "Germany", key: "server.school.country.germany" },
  { value: "Austria", key: "server.school.country.austria" },
  { value: "Switzerland", key: "server.school.country.switzerland" },
  { value: "United Kingdom", key: "server.school.country.uk" },
  { value: "United States", key: "server.school.country.us" },
] as const;

export const SCHOOL_GRADE_SUGGESTIONS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13"].map((grade) => ({
  grade,
  value: `Grade ${grade}`,
}));

export const SCHOOL_LANGUAGE_SUGGESTIONS = [
  { value: "Deutsch", key: "server.school.language.deutsch" },
  { value: "English", key: "server.school.language.english" },
  { value: "French", key: "server.school.language.french" },
  { value: "Spanish", key: "server.school.language.spanish" },
] as const;

/** Flexible school onboarding draft values kept prior to applying. */
export interface SchoolOnboardingDraft {
  country?: string;
  stateOrRegion?: string;
  schoolType?: string;
  grade?: string;
  schoolName?: string;
  language?: string;
  subjects: string[];
}

/** Validated school onboarding values applied to live school assistants. */
export interface SchoolOnboardingApplied {
  country?: string;
  stateOrRegion?: string;
  schoolType?: string;
  grade?: string;
  schoolName?: string;
  language?: string;
  subjects: string[];
}

/** Reference to a managed assistant created or updated by school onboarding. */
export interface SchoolAssistantRef {
  id: string;
  name: string;
  threadId: string;
}

/** Reference to a subject tutor managed by school onboarding. */
export interface SchoolTutorRef extends SchoolAssistantRef {
  subject: string;
  subjectKey: string;
}

/** AI-suggested school types and subjects generated for Step 1B from Country and Grade. */
export interface PendingSchoolSuggestions {
  country: string;
  schoolName?: string;
  suggestedSchoolType?: string;
  stateOrRegion?: string;
  grade?: string;
  language?: string;
  schoolTypes: string[];
  subjects: string[];
  usedFallback: boolean;
  createdAt: number;
}

/** One generated tutor entry stored in `pendingReview` between Step 1B Review and Step 2 Confirm. */
export interface GeneratedTutorPreview {
  subject: string;
  subjectKey: string;
  displayName: string;
  systemPrompt: string;
  icon?: string;
}

/** Server-stored Step 2 Review snapshot so widget button payloads stay under `WIDGET_LIMITS.actionPayloadBytes`. */
export interface PendingSchoolReview {
  reviewId: string;
  mode: "setup" | "manage";
  applied: SchoolOnboardingApplied;
  assumptions: string[];
  tutors: GeneratedTutorPreview[];
  usedFallback: boolean;
  createdAt: number;
}

/** Persistent status and assistant mapping returned by GET /api/school-onboarding. */
export interface SchoolOnboardingState {
  version: 2;
  status: SchoolOnboardingStatus;
  department: typeof SCHOOL_DEPARTMENT_NAME;
  draft?: SchoolOnboardingDraft;
  applied?: SchoolOnboardingApplied;
  assistants: {
    school?: SchoolAssistantRef;
    tutors: SchoolTutorRef[];
  };
  pendingSuggestions?: PendingSchoolSuggestions;
  pendingReview?: PendingSchoolReview;
  ownerEmail?: string;
  resumeStep?: "context" | "subjects" | "review";
  archivedTutors?: SchoolTutorRef[];
  lastReviewId?: string;
  pendingCommit?: { createdIds: string[]; visibility: Array<{ id: string; hidden: boolean }>; sectionCreated: boolean };
  startedThreadId?: string;
  startedWidgetId?: string;
  updatedAt: number;
}

/** Response envelope for school onboarding state and live AI availability. */
export interface SchoolOnboardingStatusResponse {
  state: SchoolOnboardingState;
  aiReady: boolean;
  canManage?: boolean;
}

export const SCHOOL_WIDGET_ACTION_TYPES = [
  "school_suggest_context",
  "school_retry_suggestions",
  "school_assistant_only",
  "school_back_context",
  "school_review",
  "school_defer",
  "school_back",
  "school_apply",
  "school_manage",
  "school_manage_cancel",
] as const;

export type SchoolWidgetActionType = (typeof SCHOOL_WIDGET_ACTION_TYPES)[number];

const SCHOOL_WIDGET_ACTION_SET = new Set<string>(SCHOOL_WIDGET_ACTION_TYPES);

/** Strip control characters and collapse newlines/runs of whitespace into a single-line trimmed string. */
export function normalizeSchoolSingleLine(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code === 0x09 || code === 0x0a || code === 0x0d || code === 0x2028 || code === 0x2029) {
      out += " ";
    } else if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      continue;
    } else {
      out += raw[i];
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

/** Case- and whitespace-insensitive subject key used for deduplication and managed ref matching. */
export function subjectKey(raw: string): string {
  return normalizeSchoolSingleLine(raw).toLowerCase();
}

export function subjectFieldName(index: number): string {
  return `subject_${index}`;
}

export function defaultLanguageForLocale(lang: string | undefined): string {
  const locale = lang?.trim() || "en";
  if (locale.toLowerCase().split("-")[0] === "de") return "Deutsch";
  try {
    return new Intl.DisplayNames(["en"], { type: "language", fallback: "none" }).of(locale) ?? "English";
  } catch {
    return "English";
  }
}

export type SchoolValidationErrorCode =
  | "invalidFields"
  | "missingCountry"
  | "schoolNameTooLong"
  | "fieldTooLong"
  | "tooManySubjects";

type ValidationFailure = { ok: false; code: SchoolValidationErrorCode; error: string };

function normalizeOptionalString(
  raw: unknown,
  opts: { max: number; tooLongCode: SchoolValidationErrorCode; tooLongMessage: string },
): { ok: true; value: string | undefined } | ValidationFailure {
  if (raw === undefined || raw === null) return { ok: true, value: undefined };
  if (typeof raw !== "string") return { ok: false, code: "invalidFields", error: "Invalid school setup fields." };
  const cleaned = normalizeSchoolSingleLine(raw);
  if (cleaned.length > opts.max) return { ok: false, code: opts.tooLongCode, error: opts.tooLongMessage };
  return { ok: true, value: cleaned.length > 0 ? cleaned : undefined };
}

function normalizeSubjects(raw: unknown): { ok: true; value: string[] } | ValidationFailure {
  if (raw === undefined || raw === null) return { ok: true, value: [] };
  if (!Array.isArray(raw)) return { ok: false, code: "invalidFields", error: "Invalid subject selection." };
  if (raw.length > MAX_SCHOOL_SUBJECTS) {
    return { ok: false, code: "tooManySubjects", error: `Select at most ${MAX_SCHOOL_SUBJECTS} subjects.` };
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") return { ok: false, code: "invalidFields", error: "Invalid subject selection." };
    const cleaned = normalizeSchoolSingleLine(item);
    if (!cleaned) return { ok: false, code: "invalidFields", error: "Subject name must not be empty." };
    if (cleaned.length > MAX_SCHOOL_FIELD_LENGTH) {
      return { ok: false, code: "fieldTooLong", error: `Subject name must be at most ${MAX_SCHOOL_FIELD_LENGTH} characters.` };
    }
    const key = subjectKey(cleaned);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
  }
  return { ok: true, value: out };
}

const partialDraftSchema = z
  .object({
    country: z.unknown().optional(),
    stateOrRegion: z.unknown().optional(),
    schoolType: z.unknown().optional(),
    grade: z.unknown().optional(),
    schoolName: z.unknown().optional(),
    language: z.unknown().optional(),
    subjects: z.unknown().optional(),
  })
  .strict();

export function parseSchoolDraft(
  raw: unknown,
): { ok: true; draft: SchoolOnboardingDraft } | ValidationFailure {
  const base = partialDraftSchema.safeParse(raw ?? {});
  if (!base.success) return { ok: false, code: "invalidFields", error: "Invalid school setup fields." };
  const country = normalizeOptionalString(base.data.country, {
    max: MAX_SCHOOL_FIELD_LENGTH,
    tooLongCode: "fieldTooLong",
    tooLongMessage: `Country or region must be at most ${MAX_SCHOOL_FIELD_LENGTH} characters.`,
  });
  if (!country.ok) return country;
  const stateOrRegion = normalizeOptionalString(base.data.stateOrRegion, {
    max: MAX_SCHOOL_FIELD_LENGTH,
    tooLongCode: "fieldTooLong",
    tooLongMessage: `State or region must be at most ${MAX_SCHOOL_FIELD_LENGTH} characters.`,
  });
  if (!stateOrRegion.ok) return stateOrRegion;
  const schoolType = normalizeOptionalString(base.data.schoolType, {
    max: MAX_SCHOOL_FIELD_LENGTH,
    tooLongCode: "fieldTooLong",
    tooLongMessage: `School type must be at most ${MAX_SCHOOL_FIELD_LENGTH} characters.`,
  });
  if (!schoolType.ok) return schoolType;
  const grade = normalizeOptionalString(base.data.grade, {
    max: MAX_SCHOOL_GRADE_LENGTH,
    tooLongCode: "fieldTooLong",
    tooLongMessage: `Grade must be at most ${MAX_SCHOOL_GRADE_LENGTH} characters.`,
  });
  if (!grade.ok) return grade;
  const schoolName = normalizeOptionalString(base.data.schoolName, {
    max: MAX_SCHOOL_NAME_LENGTH,
    tooLongCode: "schoolNameTooLong",
    tooLongMessage: `School name must be at most ${MAX_SCHOOL_NAME_LENGTH} characters.`,
  });
  if (!schoolName.ok) return schoolName;
  const language = normalizeOptionalString(base.data.language, {
    max: MAX_SCHOOL_LANGUAGE_LENGTH,
    tooLongCode: "fieldTooLong",
    tooLongMessage: `Language must be at most ${MAX_SCHOOL_LANGUAGE_LENGTH} characters.`,
  });
  if (!language.ok) return language;
  const subjects = normalizeSubjects(base.data.subjects);
  if (!subjects.ok) return subjects;

  const draft: SchoolOnboardingDraft = {
    ...(country.value ? { country: country.value } : {}),
    ...(stateOrRegion.value ? { stateOrRegion: stateOrRegion.value } : {}),
    ...(schoolType.value ? { schoolType: schoolType.value } : {}),
    ...(grade.value ? { grade: grade.value } : {}),
    ...(schoolName.value ? { schoolName: schoolName.value } : {}),
    ...(language.value ? { language: language.value } : {}),
    subjects: subjects.value,
  };
  return { ok: true, draft };
}

export function parseSchoolApplied(
  raw: unknown,
): { ok: true; applied: SchoolOnboardingApplied } | ValidationFailure {
  const draftRes = parseSchoolDraft(raw);
  if (!draftRes.ok) return draftRes;
  const { draft } = draftRes;
  if (!draft.country && draft.subjects.length > 0) return { ok: false, code: "missingCountry", error: "Please choose a country or region." };
  return {
    ok: true,
    applied: {
      ...(draft.country ? { country: draft.country } : {}),
      ...(draft.stateOrRegion ? { stateOrRegion: draft.stateOrRegion } : {}),
      ...(draft.schoolType ? { schoolType: draft.schoolType } : {}),
      ...(draft.grade ? { grade: draft.grade } : {}),
      ...(draft.schoolName ? { schoolName: draft.schoolName } : {}),
      ...(draft.language ? { language: draft.language } : {}),
      subjects: draft.subjects,
    },
  };
}

const STEP1A_SELECT_KEYS = new Set(["country", "grade", "language"]);
const STEP1A_TEXT_KEYS = new Set(["country", "stateOrRegion", "grade", "schoolName", "language"]);

export interface SchoolStep1AContext {
  country?: string;
  stateOrRegion?: string;
  grade?: string;
  schoolName?: string;
  language?: string;
}

function validateValuesObject(values: WidgetValues | undefined): { ok: true; values: WidgetValues } | ValidationFailure {
  if (!values || typeof values !== "object" || Array.isArray(values)) {
    return { ok: false, code: "invalidFields", error: "Invalid school setup form submission." };
  }
  return { ok: true, values };
}

function validateOtherObject(other: WidgetOther | undefined, allowedKeys: ReadonlySet<string>): ValidationFailure | null {
  if (other === undefined) return null;
  if (!other || typeof other !== "object" || Array.isArray(other)) {
    return { ok: false, code: "invalidFields", error: "Invalid school setup form submission." };
  }
  for (const [key, val] of Object.entries(other)) {
    if (!allowedKeys.has(key) || typeof val !== "string") {
      return { ok: false, code: "invalidFields", error: "Invalid school setup fields." };
    }
  }
  return null;
}

function pickSelectValue(values: WidgetValues, other: WidgetOther | undefined, key: string): string | undefined {
  const custom = other?.[key];
  if (typeof custom === "string" && normalizeSchoolSingleLine(custom).length > 0) return custom;
  return values[key] as string | undefined;
}

export function parseSchoolStep1AContext(
  values: WidgetValues | undefined,
  opts: { requireComplete: boolean; other?: WidgetOther },
): { ok: true; context: SchoolStep1AContext } | ValidationFailure {
  const validValues = validateValuesObject(values);
  if (!validValues.ok) return validValues;
  for (const key of Object.keys(validValues.values)) {
    if (!STEP1A_TEXT_KEYS.has(key)) {
      return { ok: false, code: "invalidFields", error: "Unexpected field in school setup submission." };
    }
    if (validValues.values[key] !== undefined && typeof validValues.values[key] !== "string") {
      return { ok: false, code: "invalidFields", error: "Invalid school setup fields." };
    }
  }
  const otherErr = validateOtherObject(opts.other, STEP1A_SELECT_KEYS);
  if (otherErr) return otherErr;

  const parsed = parseSchoolDraft({
    country: pickSelectValue(validValues.values, opts.other, "country"),
    stateOrRegion: validValues.values.stateOrRegion,
    grade: pickSelectValue(validValues.values, opts.other, "grade"),
    schoolName: validValues.values.schoolName,
    language: pickSelectValue(validValues.values, opts.other, "language"),
    subjects: [],
  });
  if (!parsed.ok) return parsed;
  if (opts.requireComplete && !parsed.draft.country) {
    return { ok: false, code: "missingCountry", error: "Please choose a country or region." };
  }

  const context: SchoolStep1AContext = {
    ...(parsed.draft.country ? { country: parsed.draft.country } : {}),
    ...(parsed.draft.stateOrRegion ? { stateOrRegion: parsed.draft.stateOrRegion } : {}),
    ...(parsed.draft.grade ? { grade: parsed.draft.grade } : {}),
    ...(parsed.draft.schoolName ? { schoolName: parsed.draft.schoolName } : {}),
    ...(parsed.draft.language ? { language: parsed.draft.language } : {}),
  };
  return { ok: true, context };
}

const STEP1B_SELECT_KEYS = new Set(["schoolType"]);

export function parseSchoolStep1BValues(
  values: WidgetValues | undefined,
  opts: { suggestedSubjects: readonly string[]; other?: WidgetOther },
): { ok: true; schoolType?: string; subjects: string[] } | ValidationFailure {
  const validValues = validateValuesObject(values);
  if (!validValues.ok) return validValues;

  const checkboxIndexByField = new Map<string, number>();
  for (let i = 0; i < opts.suggestedSubjects.length; i += 1) {
    checkboxIndexByField.set(subjectFieldName(i), i);
  }

  for (const [key, val] of Object.entries(validValues.values)) {
    if (key === "schoolType" || key === "customSubjects") {
      if (val !== undefined && typeof val !== "string") {
        return { ok: false, code: "invalidFields", error: "Invalid school setup fields." };
      }
      continue;
    }
    if (checkboxIndexByField.has(key)) {
      if (val !== undefined && typeof val !== "boolean") {
        return { ok: false, code: "invalidFields", error: "Invalid subject selection." };
      }
      continue;
    }
    return { ok: false, code: "invalidFields", error: "Unexpected field in school setup submission." };
  }

  const otherErr = validateOtherObject(opts.other, STEP1B_SELECT_KEYS);
  if (otherErr) return otherErr;

  const schoolTypeRes = normalizeOptionalString(pickSelectValue(validValues.values, opts.other, "schoolType"), {
    max: MAX_SCHOOL_FIELD_LENGTH,
    tooLongCode: "fieldTooLong",
    tooLongMessage: `School type must be at most ${MAX_SCHOOL_FIELD_LENGTH} characters.`,
  });
  if (!schoolTypeRes.ok) return schoolTypeRes;

  const collected: string[] = [];
  const seenKeys = new Set<string>();
  const pushSubject = (candidate: string): ValidationFailure | null => {
    const cleaned = normalizeSchoolSingleLine(candidate);
    if (!cleaned) return null;
    if (cleaned.length > MAX_SCHOOL_FIELD_LENGTH) {
      return { ok: false, code: "fieldTooLong", error: `Subject name must be at most ${MAX_SCHOOL_FIELD_LENGTH} characters.` };
    }
    const key = subjectKey(cleaned);
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      collected.push(cleaned);
    }
    return null;
  };

  for (let i = 0; i < opts.suggestedSubjects.length; i += 1) {
    if (validValues.values[subjectFieldName(i)] === true) {
      const err = pushSubject(opts.suggestedSubjects[i]!);
      if (err) return err;
    }
  }

  const customRaw = validValues.values.customSubjects as string | undefined;
  if (customRaw) {
    const parts = customRaw.split(",");
    if (parts.length > MAX_SCHOOL_SUBJECTS * 2) {
      return { ok: false, code: "tooManySubjects", error: `Select at most ${MAX_SCHOOL_SUBJECTS} subjects.` };
    }
    for (const part of parts) {
      const err = pushSubject(part);
      if (err) return err;
    }
  }

  if (collected.length > MAX_SCHOOL_SUBJECTS) {
    return { ok: false, code: "tooManySubjects", error: `Select at most ${MAX_SCHOOL_SUBJECTS} subjects.` };
  }

  return {
    ok: true,
    ...(schoolTypeRes.value ? { schoolType: schoolTypeRes.value } : {}),
    subjects: collected,
  };
}

export function isSchoolWidgetAction(action: WidgetAction | undefined): action is WidgetAction & { type: SchoolWidgetActionType } {
  return Boolean(action && typeof action.type === "string" && SCHOOL_WIDGET_ACTION_SET.has(action.type));
}

export function isSchoolManualAction(action: WidgetAction): boolean {
  const payload = action.payload;
  return action.type === "school_suggest_context" && payload !== null && typeof payload === "object"
    && !Array.isArray(payload) && payload.manual === true;
}

function nodeHasSchoolAction(node: WidgetNode): boolean {
  const onClick = node.onClickAction as WidgetAction | undefined;
  if (isSchoolWidgetAction(onClick)) return true;
  if (!Array.isArray(node.children)) return false;
  return node.children.some((child) => nodeHasSchoolAction(child));
}

/** True when a widget root belongs to the server-managed school onboarding flow. */
export function isSchoolOnboardingRoot(root: WidgetRoot | undefined): boolean {
  if (!root || typeof root !== "object") return false;
  const confirmSpec = root.confirm as { action?: WidgetAction } | undefined;
  const cancelSpec = root.cancel as { action?: WidgetAction } | undefined;
  if (isSchoolWidgetAction(confirmSpec?.action) || isSchoolWidgetAction(cancelSpec?.action)) return true;
  return nodeHasSchoolAction(root);
}
