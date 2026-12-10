import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WIDGET_LIMITS, parseWidgetInput, widgetFieldOptions } from "../../packages/phone-protocol/src/widget.ts";
import { widgetActions, widgetFields, type WidgetAction } from "../../shared/widget.ts";
import { botFolder } from "../bot-folder.ts";
import { createAgentCard } from "../chat-widgets.ts";
import { DATA_DIR } from "../config.ts";
import { closeMessageDb } from "../message-db.ts";
import { closeThreadRows } from "../registry-dual.ts";
import { ownerOrAdmin, type RequestAuth } from "../request-auth.ts";
import { Store } from "../store.ts";
import { createSchoolOnboardingHost } from "./school-onboarding.ts";
import { renderLucideAvatar } from "./school-lucide-avatar.ts";
import { buildStep2Card } from "./school-onboarding-cards.ts";
import { defaultSchoolState } from "./school-onboarding-state.ts";

const adminAuth: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] };
const memberAuth: RequestAuth = {
  kind: "session",
  via: "cookie",
  scopes: ["client"],
  session: { id: "s1", tokenHash: "h1", label: "Member", scopes: ["client"], createdAt: 0, lastSeenAt: 0, expiresAt: 1e12, email: "member@example.com", membershipAuthority: "team" },
};
const teamAdminAuth: RequestAuth = {
  kind: "session",
  via: "cookie",
  scopes: ["admin", "client"],
  session: { id: "s2", tokenHash: "h2", label: "Owner", scopes: ["admin", "client"], createdAt: 0, lastSeenAt: 0, expiresAt: 1e12, email: "parent@example.com", membershipAuthority: "team" },
};

const cleanupDirs: string[] = [];

function resetData() {
  closeThreadRows();
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
}

beforeEach(resetData);

afterEach(() => {
  resetData();
  for (const dir of cleanupDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function setup(opts: {
  enabled?: boolean;
  usableModel?: boolean;
  maxBots?: number;
  language?: string;
  shared?: boolean;
  failOnBotCreate?: number;
  log?: (line: string) => void;
  generatePromptText?: Parameters<typeof createSchoolOnboardingHost>[0]["generatePromptText"];
} = {}) {
  resetData();
  const dataDir = mkdtempSync(join(tmpdir(), "omb-school-host-"));
  cleanupDirs.push(dataDir);
  let enabled = opts.enabled ?? true;
  let usableModel = opts.usableModel ?? true;
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
  const maus = store.createBot({ name: "MausBot", visibility: "everyone" }, { seedMessages: false });
  (maus as { defaultBot?: unknown }).defaultBot = {};

  let createsSeen = 0;
  const origCreateBot = store.createBot.bind(store);
  if (opts.failOnBotCreate !== undefined) {
    store.createBot = ((profile, options) => {
      createsSeen += 1;
      if (createsSeen === opts.failOnBotCreate) throw new Error("Simulated bot creation failure");
      return origCreateBot(profile, options);
    }) as typeof store.createBot;
  }

  const host = createSchoolOnboardingHost({
    dataDir,
    store,
    enabled: () => enabled,
    language: () => opts.language ?? "en",
    resolveUsableModel: async () => (usableModel ? { instanceId: "claude", model: "claude-sonnet-5" } : null),
    ...(opts.log ? { log: opts.log } : {}),
    ...(opts.generatePromptText ? { generatePromptText: opts.generatePromptText } : {}),
    maxBots: opts.maxBots ?? 25,
    ownerOrAdmin,
    creatorEmail: (auth) => (auth.kind === "session" && auth.session.membershipAuthority === "team" ? auth.session.email : undefined),
    sharedVisibility: (auth) => (!opts.shared ? undefined : auth.kind === "session" && auth.session.email ? { people: [auth.session.email] } : "admins"),
  });

  const press = async (messageId: string, actionType: string, optsPress: { values?: Record<string, string | boolean>; other?: Record<string, string>; payload?: Record<string, unknown>; auth?: RequestAuth; sendId?: string } = {}) => {
    const msg = store.messagesFor(maus.threadId).find((m) => m.id === messageId);
    const entry = msg?.widget?.root ? widgetActions(msg.widget.root).find((a) => a.action.type === actionType) : undefined;
    const action: WidgetAction = entry?.action ?? ({ type: actionType, ...(optsPress.payload ? { payload: optsPress.payload } : {}) } as WidgetAction);
    return host.serverPress(maus, maus.threadId, messageId, action, optsPress.auth ?? adminAuth, {
      ref: entry?.ref ?? "b1",
      rev: msg?.widget?.rev ?? 0,
      values: optsPress.values ?? {},
      ...(optsPress.other ? { other: optsPress.other } : {}),
      ...(optsPress.sendId ? { sendId: optsPress.sendId } : {}),
    });
  };

  const review = async ({ applied, auth }: { applied: NonNullable<ReturnType<typeof host.state>["applied"]>; auth: RequestAuth }) => {
    const started = await host.start({ threadId: maus.threadId, auth });
    if (!started.ok) return started;
    const id = started.message.id;
    const mode = host.state().status === "completed" ? "manage" : "setup";
    if (mode === "manage" && host.state().resumeStep === "subjects") await press(id, "school_back_context", { auth });
    if (!applied.country) {
      const shortcut = await press(id, "school_assistant_only", { auth });
      return shortcut && typeof shortcut === "object" && shortcut.kind === "handled" ? { ok: true as const, id } : shortcut;
    }
    const context = await press(id, "school_suggest_context", {
      auth,
      values: { country: applied.country, grade: applied.grade ?? "", schoolName: applied.schoolName ?? "", stateOrRegion: applied.stateOrRegion ?? "", language: applied.language ?? "" },
    });
    if (!context || typeof context !== "object" || context.kind !== "handled") return context;
    const reviewed = await press(id, "school_review", {
      auth,
      values: { schoolType: applied.schoolType ?? "", customSubjects: applied.subjects.join(", ") },
    });
    return reviewed && typeof reviewed === "object" && reviewed.kind === "handled" ? { ok: true as const, id } : reviewed;
  };

  const apply = async (input: Parameters<typeof review>[0]) => {
    const result = await review(input);
    if (!result || typeof result !== "object" || !("ok" in result) || !result.ok) {
      return result && typeof result === "object" ? { ...result, ok: false as const } : { ok: false as const };
    }
    const saved = await press(result.id, "school_apply", { auth: input.auth });
    return { ...(saved && typeof saved === "object" ? saved : {}), ok: Boolean(saved && typeof saved === "object" && saved.kind === "handled") };
  };

  return {
    dataDir,
    store,
    maus,
    host,
    apply,
    review,
    press,
    setEnabled: (v: boolean) => { enabled = v; },
    setUsableModel: (v: boolean) => { usableModel = v; },
  };
}

describe("school onboarding host", () => {
  it("keeps a full school review inside the widget limit", () => {
    const tutors = Array.from({ length: 20 }, (_, i) => ({
      subject: `${i}${"s".repeat(78)}`, subjectKey: `${i}`,
      displayName: `${i}${"n".repeat(58)}`, systemPrompt: "A helpful tutor for this subject.", icon: "PencilRuler",
    }));
    const applied = { country: "x".repeat(80), stateOrRegion: "x".repeat(80), schoolType: "x".repeat(80), schoolName: "x".repeat(120), language: "x".repeat(40), grade: "9", subjects: tutors.map((tutor) => tutor.subject) };
    const review = { reviewId: "safe", mode: "setup" as const, applied, assumptions: Array(10).fill("a".repeat(240)) as string[], tutors, usedFallback: false, createdAt: 0 };
    const { widget } = buildStep2Card(review, defaultSchoolState(), "en");
    expect(JSON.stringify(widget).length).toBeLessThan(WIDGET_LIMITS.bytes);
    expect(parseWidgetInput(widget)).toMatchObject({ ok: true });
    const oldTutors = tutors.map((tutor, i) => ({ id: `old-${i}`, threadId: `thread-${i}`, name: tutor.displayName, subject: tutor.subject, subjectKey: `old-${i}` }));
    const manage = buildStep2Card({ ...review, mode: "manage" }, { ...defaultSchoolState(), status: "completed", assistants: { tutors: oldTutors } }, "en").widget;
    expect(JSON.stringify(manage).length).toBeLessThan(WIDGET_LIMITS.bytes);
    expect(parseWidgetInput(manage)).toMatchObject({ ok: true });
  });

  it("stores each selected icon with the newly created tutor avatar", async () => {
    const s = setup({ generatePromptText: async ({ prompt }) => prompt.includes("[SCHOOL_SETUP]")
      ? JSON.stringify({ tutors: [
          { subject: "Mathematik", display_name: "Math", system_prompt: "A helpful tutor for mathematics.", icon: "Calculator" },
          { subject: "Chemie", display_name: "Chemistry", system_prompt: "A helpful tutor for chemistry.", icon: "FlaskConical" },
          { subject: "Unknown", display_name: "Unknown", system_prompt: "A helpful tutor for this subject.", icon: "not-a-real-icon" },
        ] })
      : JSON.stringify({ school_types: ["School"], subjects: ["Mathematik", "Chemie", "Unknown"] }) });
    const result = await s.review({ applied: { country: "Germany", subjects: ["Mathematik", "Chemie", "Unknown"] }, auth: adminAuth });
    expect(result).toMatchObject({ ok: true });
    if (!result || typeof result !== "object" || !("id" in result)) throw new Error("Review failed");
    const review = s.host.state().pendingReview!;
    expect(review.tutors.map((tutor) => tutor.icon)).toEqual(["Calculator", "FlaskConical", "BookOpen"]);
    const widget = s.store.messagesFor(s.maus.threadId).find((message) => message.id === result.id)?.widget;
    expect(JSON.stringify(widget)).not.toContain("png:");
    const saved = await s.press(result.id, "school_apply");
    expect(saved).toMatchObject({ kind: "handled" });
    for (const tutor of s.host.state().assistants.tutors) {
      const bot = s.store.bot(tutor.id)!;
      expect(bot.avatarCrop).toBe("circle");
      expect(bot.avatarUrl).toMatch(/^\/api\/attachments\/.*\.png$/);
      const imagePath = join(DATA_DIR, "attachments", bot.avatarUrl!.split("/").at(-1)!);
      expect(existsSync(imagePath)).toBe(true);
      const icon = review.tutors.find((preview) => preview.subject === tutor.subject)?.icon;
      expect(bot.lucideIcon).toBe(icon);
      expect(new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" })).bot(tutor.id)?.lucideIcon).toBe(icon);
      expect(readFileSync(imagePath)).toEqual(renderLucideAvatar(icon));
    }
  });

  it("persists initial not_started state and handles Do this later without creating bots", async () => {
    const s = setup();
    const initial = await s.host.statusView();
    expect(initial.state.status).toBe("not_started");
    expect(initial.aiReady).toBe(true);

    const started = await s.host.start({ threadId: s.maus.threadId, auth: adminAuth });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.message.serverCard).toBe(true);

    const deferred = await s.press(started.message.id, "school_defer", {
      values: { country: "DE", grade: "" },
    });
    expect(deferred && typeof deferred === "object" && "kind" in deferred ? deferred.kind : deferred).toBe("handled");

    const after = await s.host.statusView();
    expect(after.state.status).toBe("deferred");
    expect(s.host.state().draft).toEqual({ country: "DE", subjects: [] });
    expect(s.store.bots.filter((b) => !b.defaultBot)).toHaveLength(0);
    expect(s.store.sections).not.toContain("School");

    const msg = s.store.messagesFor(s.maus.threadId).find((m) => m.id === started.message.id);
    expect(msg?.widget?.settled?.label).toBe("Do this later");
  });

  it("refuses start and apply cleanly with 409 when no usable AI is available", async () => {
    const s = setup({ usableModel: false });
    expect((await s.host.statusView()).aiReady).toBe(false);
    const startRes = await s.host.start({ threadId: s.maus.threadId, auth: adminAuth });
    expect(startRes).toMatchObject({ ok: false, status: 409 });

    const applyRes = await s.apply({
      applied: { country: "DE", schoolType: "realschule", subjects: [] },
      auth: adminAuth,
    });
    expect(applyRes).toMatchObject({ ok: false, status: 409 });
    expect(s.store.bots.filter((b) => !b.defaultBot)).toHaveLength(0);
  });

  it("walks Step 1A -> Step 1B -> Review -> Back to edit -> Review -> Confirm without Mathematics and with zero subject selection", async () => {
    const s = setup({
      generatePromptText: async () => JSON.stringify({
        school_types: ["Elementary School", "Middle School"],
        subjects: ["English Language Arts", "Mathematics", "Science"],
      }),
    });
    const started = await s.host.start({ threadId: s.maus.threadId, auth: adminAuth });
    if (!started.ok) throw new Error("expected start to succeed");

    // Step 1A contains no hardcoded schoolType or subject presets, and no pre-selected Germany default.
    const step1aFields = widgetFields(started.message.widget!.root);
    expect(step1aFields.map((f) => f.name)).toEqual(["country", "grade", "stateOrRegion", "schoolName", "language"]);
    expect((step1aFields.find((f) => f.name === "country")?.node as { defaultValue?: string } | undefined)?.defaultValue).toBeUndefined();

    const suggested = await s.press(started.message.id, "school_suggest_context", {
      values: { country: "United States", grade: "Grade 3", schoolName: "" },
    });
    expect(suggested && typeof suggested === "object" && "kind" in suggested ? suggested.kind : suggested).toBe("handled");

    // Step 1B starts all suggested subjects unchecked.
    const step1bMsg = s.store.messagesFor(s.maus.threadId).find((m) => m.id === started.message.id)!;
    const step1bCheckboxes = widgetFields(step1bMsg.widget!.root).filter((f) => f.type === "Checkbox");
    expect(step1bCheckboxes).toHaveLength(3);
    for (const box of step1bCheckboxes) {
      expect((box.node as { defaultChecked?: boolean }).defaultChecked).toBeUndefined();
    }

    const reviewed = await s.press(started.message.id, "school_review", {
      values: { schoolType: "Elementary School", subject_0: false, subject_1: false, subject_2: false },
    });
    expect(reviewed && typeof reviewed === "object" && "kind" in reviewed ? reviewed.kind : reviewed).toBe("handled");
    expect(s.store.bots.filter((b) => !b.defaultBot)).toHaveLength(0);
    expect((await s.host.statusView()).state.status).toBe("not_started");

    const back = await s.press(started.message.id, "school_back");
    expect(back && typeof back === "object" && "kind" in back ? back.kind : back).toBe("handled");
    expect((await s.host.statusView()).state.status).toBe("not_started");

    const backContext = await s.press(started.message.id, "school_back_context", {
      values: { schoolType: "Elementary School" },
    });
    expect(backContext && typeof backContext === "object" && "kind" in backContext ? backContext.kind : backContext).toBe("handled");

    await s.press(started.message.id, "school_suggest_context", {
      values: { country: "United States", grade: "Grade 4", schoolName: "   " },
    });
    const reviewedAgain = await s.press(started.message.id, "school_review", {
      values: { schoolType: "Elementary School", subject_0: false },
    });
    expect(reviewedAgain && typeof reviewedAgain === "object" && "kind" in reviewedAgain ? reviewedAgain.kind : reviewedAgain).toBe("handled");

    const applied = await s.press(started.message.id, "school_apply", { sendId: "apply-1" });
    expect(applied && typeof applied === "object" && "kind" in applied ? applied.kind : applied).toBe("handled");

    const createdBots = s.store.bots.filter((b) => !b.defaultBot);
    expect(createdBots).toHaveLength(1);
    const schoolAssistant = createdBots[0]!;
    expect(schoolAssistant.name).toBe("School Assistant");
    expect(schoolAssistant.section).toBe("School");
    expect(schoolAssistant.approvalMode).toBe("ask");
    expect(schoolAssistant.computer).toBe("off");
    expect(schoolAssistant.composio).toBe(false);

    const msgs = s.store.messagesFor(schoolAssistant.threadId);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.text).toContain("not a real teacher");
    expect(msgs[0]!.setupOffer).toBeUndefined();

    const step3 = s.store.messagesFor(s.maus.threadId).find((m) => m.id === started.message.id);
    const actionLabels = widgetActions(step3!.widget!.root).map((a) => a.label);
    expect(actionLabels).toContain("Open School Assistant");
    expect(actionLabels).toContain("Manage school setup");
    expect(actionLabels).not.toContain("Open Mathematics Helper");
    expect(actionLabels.join(" ").toLowerCase()).not.toContain("review a test");
  });

  it("uses the school name without asking again for its type", async () => {
    const generatePromptText = vi.fn(async (_input: { prompt: string }) => JSON.stringify({
      school_types: ["Gymnasium", "Secondary School"],
      suggested_school_type: "Gymnasium",
      subjects: ["Mathematics"],
    }));
    const s = setup({ generatePromptText });
    const started = await s.host.start({ auth: adminAuth });
    if (!started.ok) throw new Error(started.error);
    expect(widgetFields(started.message.widget!.root).some((field) => field.name === "schoolName")).toBe(true);
    await s.press(started.message.id, "school_suggest_context", {
      values: { country: "Germany", schoolName: "Example Gymnasium", grade: "Grade 8" },
    });
    const card = s.store.messagesFor(s.maus.threadId).find((message) => message.id === started.message.id)!;
    expect(widgetFields(card.widget!.root).some((field) => field.name === "schoolType")).toBe(false);
    expect(s.host.state().draft?.schoolType).toBe("Gymnasium");
    expect(generatePromptText.mock.calls[0]?.[0].prompt).toContain("Example Gymnasium");
    await s.press(started.message.id, "school_defer", { values: { schoolType: "Gymnasium" } });
    expect(s.host.state().draft?.schoolName).toBe("Example Gymnasium");
    const resumed = await s.host.start({ auth: adminAuth });
    if (!resumed.ok) throw new Error(resumed.error);
    expect(widgetFields(resumed.message.widget!.root).some((field) => field.name === "schoolType")).toBe(false);
    expect(s.host.state().draft?.schoolType).toBe("Gymnasium");
  });

  it("retries unavailable suggestions while preserving manually entered subjects", async () => {
    const generatePromptText = vi.fn()
      .mockRejectedValueOnce(new Error("timeout"))
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce(JSON.stringify({ school_types: ["Gymnasium"], subjects: ["Mathematik", "Physik"] }));
    const s = setup({ generatePromptText });
    const started = await s.host.start({ auth: adminAuth });
    if (!started.ok) throw new Error(started.error);
    await s.press(started.message.id, "school_suggest_context", {
      values: { country: "Germany", schoolName: "Example Gymnasium", grade: "Grade 8" },
    });
    let card = s.store.messagesFor(s.maus.threadId).find((message) => message.id === started.message.id)!;
    expect(widgetActions(card.widget!.root).some((entry) => entry.action.type === "school_retry_suggestions")).toBe(true);
    await s.press(started.message.id, "school_retry_suggestions", { values: { customSubjects: "Kunst" } });
    card = s.store.messagesFor(s.maus.threadId).find((message) => message.id === started.message.id)!;
    const fields = widgetFields(card.widget!.root);
    expect(fields.find((field) => field.name === "subject_0")?.node.label).toBe("Mathematik");
    expect(fields.find((field) => field.name === "subject_2")?.node.defaultChecked).toBe(true);
    expect(s.host.state().draft?.subjects).toEqual(["Kunst"]);
  });

  it("reviews School Assistant alone without form fields or AI generation", async () => {
    const generatePromptText = vi.fn();
    const s = setup({ generatePromptText, language: "es" });
    const starting = await s.host.start({ auth: adminAuth });
    if (!starting.ok) throw new Error(starting.error);
    expect(await s.press(starting.message.id, "school_assistant_only")).toMatchObject({ kind: "handled" });
    expect(s.store.bots).toHaveLength(1);
    expect(await s.press(starting.message.id, "school_apply")).toMatchObject({ kind: "handled" });
    const school = s.host.state().assistants.school!;
    expect(s.host.systemPrompt(school.id)).toContain('"tutoringLanguage":"Spanish"');
    expect(s.host.state().assistants.tutors).toHaveLength(0);
    expect(generatePromptText).not.toHaveBeenCalled();
  });

  it("resumes subject choices and a pending review without running the provider again", async () => {
    const generatePromptText = vi.fn(async () => JSON.stringify({ school_types: ["Primary"], subjects: ["Math"] }));
    const s = setup({ generatePromptText });
    const starting = await s.host.start({ auth: adminAuth });
    if (!starting.ok) throw new Error(starting.error);
    await s.press(starting.message.id, "school_suggest_context", { values: { country: "Canada", grade: "Grade 3" } });
    await s.press(starting.message.id, "school_defer", { values: { subject_0: true } });
    const resumed = await s.host.start({ auth: adminAuth });
    if (!resumed.ok) throw new Error(resumed.error);
    expect(widgetFields(resumed.message.widget!.root).find((field) => field.name === "subject_0")?.node.defaultChecked).toBe(true);
    await s.press(resumed.message.id, "school_review", { values: { subject_0: true } });
    expect(s.host.state().pendingReview?.applied.schoolType).toBeUndefined();
    await s.press(resumed.message.id, "school_defer");
    const calls = generatePromptText.mock.calls.length;
    const resumedReview = await s.host.start({ auth: adminAuth });
    if (!resumedReview.ok) throw new Error(resumedReview.error);
    expect(widgetActions(resumedReview.message.widget!.root).some((entry) => entry.action.type === "school_apply")).toBe(true);
    expect(generatePromptText).toHaveBeenCalledTimes(calls);
  });

  it("restores existing tutors and their chats after a failed archive", async () => {
    const s = setup();
    expect((await s.apply({ applied: { country: "Germany", subjects: ["Mathematics"] }, auth: adminAuth })).ok).toBe(true);
    const tutor = s.host.state().assistants.tutors[0]!;
    s.store.appendMessage(tutor.threadId, { role: "user", kind: "text", text: "My notes" });
    const reviewed = await s.review({ applied: { country: "Germany", subjects: [] }, auth: adminAuth });
    if (!reviewed || typeof reviewed !== "object" || !("id" in reviewed)) throw new Error("expected review");
    const patchProfile = s.store.patchBotProfile.bind(s.store);
    vi.spyOn(s.store, "patchBotProfile").mockImplementationOnce((id, patch) => {
      patchProfile(id, patch);
      throw new Error("Simulated interruption after archiving");
    });
    expect(await s.press(reviewed.id, "school_apply")).toMatchObject({ kind: "error", status: 500 });
    expect(s.store.bot(tutor.id)?.hidden).toBeFalsy();
    expect(s.host.state().applied?.subjects).toEqual(["Mathematics"]);
    expect(s.store.messagesFor(tutor.threadId).some((message) => message.text === "My notes")).toBe(true);
    expect(await s.press(reviewed.id, "school_apply")).toMatchObject({ kind: "handled" });
    expect(s.store.bot(tutor.id)?.hidden).toBe(true);
    expect((await s.apply({ applied: { country: "Germany", subjects: ["Mathematics"] }, auth: adminAuth })).ok).toBe(true);
    expect(s.host.state().assistants.tutors[0]?.id).toBe(tutor.id);
    expect(s.store.bot(tutor.id)?.hidden).toBe(false);
  });

  it("supports Manage school setup, Cancel discarding edits, and adding/removing tutors with busy & idempotency guards", async () => {
    const s = setup();
    const first = await s.apply({
      applied: { country: "Germany", schoolType: "Gymnasium", grade: "6", subjects: ["Mathematics"] },
      auth: adminAuth,
    });
    expect(first.ok).toBe(true);
    const mathId = s.host.state().assistants.tutors.find((t) => t.subjectKey === "mathematics")!.id;
    const schoolId = s.host.state().assistants.school!.id;

    // Open Manage wizard and Cancel -> preserves applied state untouched
    const started = await s.host.start({ threadId: s.maus.threadId, mode: "manage", auth: adminAuth });
    if (!started.ok) throw new Error("expected manage start");
    const cancelled = await s.press(started.message.id, "school_manage_cancel");
    expect(cancelled && typeof cancelled === "object" && "kind" in cancelled ? cancelled.kind : cancelled).toBe("handled");
    expect(s.host.state().applied?.grade).toBe("6");
    expect(s.store.bot(mathId)).toBeDefined();

    const reviewed = await s.review({ applied: { country: "Germany", schoolType: "Gymnasium", grade: "7", subjects: [] }, auth: adminAuth });
    if (!reviewed || typeof reviewed !== "object" || !("id" in reviewed)) throw new Error("expected review");
    const math = s.store.bot(mathId)!;
    s.store.appendMessage(math.threadId, { role: "user", kind: "text", text: "My notes" });
    s.store.patchBot(mathId, { busy: true });
    expect(await s.press(reviewed.id, "school_apply")).toMatchObject({ kind: "error", status: 409 });

    s.store.patchBot(mathId, { busy: false });
    expect(await s.press(reviewed.id, "school_apply")).toMatchObject({ kind: "handled" });
    expect(s.store.bot(mathId)?.hidden).toBe(true);
    expect(s.store.messagesFor(math.threadId).some((message) => message.text === "My notes")).toBe(true);
    expect(s.store.bot(schoolId)).toBeDefined();
    expect(s.host.state().applied?.grade).toBe("7");
    expect(s.host.state().applied?.subjects).toEqual([]);
  });

  it("keeps live learner context and tutoring rules scoped to school helpers", async () => {
    const s = setup();
    const res = await s.apply({
      applied: { country: "Canada", stateOrRegion: "Ontario", schoolType: "Secondary School", grade: "9", schoolName: "Humboldt Schule", subjects: ["Mathematics"] },
      auth: adminAuth,
    });
    expect(res.ok).toBe(true);
    const schoolId = s.host.state().assistants.school!.id;
    const mathId = s.host.state().assistants.tutors.find((t) => t.subjectKey === "mathematics")!.id;
    const otherSchoolBot = s.store.createBot({ name: "Other Bot", section: "School" }, { seedMessages: false });

    expect(s.host.systemPrompt(schoolId)).toContain("Humboldt Schule");
    expect(s.host.systemPrompt(mathId)).toContain("Humboldt Schule");
    expect(s.host.systemPrompt(mathId)).toContain("Never request identifying");
    expect(s.store.bot(mathId)?.soul).not.toContain("Humboldt Schule");
    expect(s.host.systemPrompt(s.maus.id)).toBe("");
    expect(s.host.systemPrompt(otherSchoolBot.id)).toBe("");

    s.setEnabled(false);
    expect(s.host.systemPrompt(schoolId)).toContain("Humboldt Schule");
    expect(s.host.systemPrompt(mathId)).toContain("Humboldt Schule");
    expect(s.store.bot(schoolId)).toBeDefined();
    expect(s.store.bot(mathId)).toBeDefined();
  });

  it("enforces serverCard, MausBot thread, and ownerOrAdmin checks on serverPress and sets Team Cloud visibility", async () => {
    const s = setup({ shared: true });
    // Fake non-serverCard widget created by bot model cannot run school_apply
    const fakeCard = createAgentCard({
      store: { groupByThread: () => undefined, messagesFor: (t) => s.store.messagesFor(t), patchMessage: (t, m, p) => s.store.patchMessage(t, m, p), appendMessage: (t, m) => s.store.appendMessage(t, m as never) },
      bot: { id: s.maus.id, name: s.maus.name, color: s.maus.color },
      threadId: s.maus.threadId,
      input: {
        tool: "show_widget",
        widget: { type: "Card", children: [{ type: "Button", label: "Run", onClickAction: { type: "school_apply", payload: { draft: { country: "DE", schoolType: "gymnasium", subjects: [] } } } }] },
        fallback_text: "fake",
      },
    });
    expect(fakeCard.ok).toBe(true);
    if (!fakeCard.ok) return;
    const spoofed = await s.press(fakeCard.messageId, "school_apply", { auth: teamAdminAuth });
    expect(spoofed).toMatchObject({ kind: "error", status: 403 });

    // Non-admin member cannot press real school card
    const real = await s.host.start({ threadId: s.maus.threadId, auth: teamAdminAuth });
    if (!real.ok) throw new Error("expected start");
    const nonAdmin = await s.press(real.message.id, "school_review", {
      auth: memberAuth,
      values: { country: "DE", schoolType: "gymnasium", grade: "", schoolName: "", subjectMathematics: false },
    });
    expect(nonAdmin).toBe("refused");

    // Team admin apply sets creator-scoped visibility
    const teamApplied = await s.apply({
      applied: { country: "DE", schoolType: "gymnasium", subjects: [] },
      auth: teamAdminAuth,
    });
    expect(teamApplied.ok).toBe(true);
    const created = s.store.bot(s.host.state().assistants.school!.id);
    expect(created?.visibility).toEqual({ people: ["parent@example.com"] });
  });

  it("enforces capacity pre-check without partial creations", async () => {
    const cap = setup({ maxBots: 1 });
    const atCap = await cap.apply({
      applied: { country: "DE", schoolType: "gymnasium", subjects: [] },
      auth: adminAuth,
    });
    expect(atCap).toMatchObject({ ok: false, status: 409 });
    expect(cap.store.bots.filter((b) => !b.defaultBot)).toHaveLength(0);
  });

  it("rolls back newly created assistants and empty School section on partial failure without marking completed", async () => {
    const partial = setup({ failOnBotCreate: 2 }); // 1 = School Assistant, 2 = Mathematics Helper throws
    const rolled = await partial.apply({
      applied: { country: "DE", schoolType: "gymnasium", subjects: ["mathematics"] },
      auth: adminAuth,
    });
    expect(rolled.ok).toBe(false);
    expect(partial.store.bots.filter((b) => !b.defaultBot)).toHaveLength(0);
    expect(partial.store.sections).not.toContain("School");
    expect(partial.host.state().status).toBe("not_started");
    const stateFile = join(partial.dataDir, "school-onboarding.json");
    if (existsSync(stateFile)) {
      const disk = JSON.parse(readFileSync(stateFile, "utf8") || "{}") as { status?: string };
      expect(disk.status).not.toBe("completed");
    } else {
      expect(existsSync(stateFile)).toBe(false);
    }
  });

  it("isolates Team Cloud personal MausBots on start, serverPress, and statusView", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "omb-school-team-host-"));
    cleanupDirs.push(dataDir);
    const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
    const adminAMaus = store.createBot({ name: "MausBot", visibility: { people: ["parent@example.com"] } }, { seedMessages: false });
    (adminAMaus as { defaultBot?: unknown }).defaultBot = { person: "parent@example.com" };
    // Simulate Team Cloud `store.bots.unshift`: another member's personal MausBot sits before the caller's.
    const memberMaus = store.createBot({ name: "MausBot", visibility: { people: ["member@example.com"] } }, { seedMessages: false });
    (memberMaus as { defaultBot?: unknown }).defaultBot = { person: "member@example.com" };
    store.bots = [memberMaus, adminAMaus];

    const host = createSchoolOnboardingHost({
      dataDir,
      store,
      enabled: () => true,
      language: () => "en",
      resolveUsableModel: async () => ({ instanceId: "claude", model: "claude-sonnet-5" }),
      maxBots: 25,
      ownerOrAdmin,
    });

    const started = await host.start({ auth: teamAdminAuth });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.state.startedThreadId).toBe(adminAMaus.threadId);
    expect(started.state.startedWidgetId).toBe(started.message.id);
    expect(store.messagesFor(memberMaus.threadId)).toHaveLength(0);
    expect(store.messagesFor(adminAMaus.threadId).map((m) => m.id)).toContain(started.message.id);

    // Explicitly passing another member's private MausBot thread fails closed with 403.
    const crossStart = await host.start({ threadId: memberMaus.threadId, auth: teamAdminAuth });
    expect(crossStart).toMatchObject({ ok: false, status: 403 });
    expect(store.messagesFor(memberMaus.threadId)).toHaveLength(0);

    // Admin without their own personal MausBot (and no shared place MausBot) fails closed rather than targeting memberMaus.
    const otherAdminAuth: RequestAuth = {
      kind: "session",
      via: "cookie",
      scopes: ["admin", "client"],
      session: { id: "s3", tokenHash: "h3", label: "CoAdmin", scopes: ["admin", "client"], createdAt: 0, lastSeenAt: 0, expiresAt: 1e12, email: "coadmin@example.com", membershipAuthority: "team" },
    };
    const noOwnMaus = await host.start({ auth: otherAdminAuth });
    expect(noOwnMaus).toMatchObject({ ok: false, status: 403 });

    // statusView omits another member's private startedThreadId/startedWidgetId.
    const coAdminStatus = await host.statusView(otherAdminAuth);
    expect(coAdminStatus.state.startedThreadId).toBeUndefined();
    expect(coAdminStatus.state.startedWidgetId).toBeUndefined();
    const ownStatus = await host.statusView(teamAdminAuth);
    expect(ownStatus.state.startedThreadId).toBe(adminAMaus.threadId);
    expect(ownStatus.state.startedWidgetId).toBe(started.message.id);

    // Direct serverPress against another person's personal MausBot is rejected with 403.
    const memberCard = createAgentCard({
      store: {
        groupByThread: () => undefined,
        messagesFor: (tid) => store.messagesFor(tid),
        patchMessage: (tid, mid, patch) => store.patchMessage(tid, mid, patch),
        appendMessage: (tid, msg) => store.appendMessage(tid, msg as Parameters<typeof store.appendMessage>[1]),
      },
      bot: { id: memberMaus.id, name: memberMaus.name, color: memberMaus.color },
      threadId: memberMaus.threadId,
      serverCard: true,
      input: {
        tool: "show_widget",
        widget: { type: "Card", children: [{ type: "Button", label: "Run", onClickAction: { type: "school_review", payload: {} } }] },
        fallback_text: "test",
      },
    });
    expect(memberCard.ok).toBe(true);
    if (!memberCard.ok) return;
    const crossPress = await host.serverPress(
      memberMaus,
      memberMaus.threadId,
      memberCard.messageId,
      { type: "school_review", payload: {} },
      teamAdminAuth,
      { ref: "n1", rev: 0, values: { country: "DE", schoolType: "gymnasium", grade: "", schoolName: "", subjectMathematics: false } },
    );
    expect(crossPress).toMatchObject({ kind: "error", status: 403 });
  });

  it("generates AI suggestions for Step 1B and one structured AI review call, keeps review payloads under 2KB, persists SOUL.md and schoolStarter, and builds Step 3 buttons", async () => {
    const generatePromptText = vi.fn(async ({ prompt }: { prompt: string }) => {
      if (prompt.includes('"school_types"')) {
        return JSON.stringify({
          school_types: ["Gymnasium", "Realschule", "Gesamtschule"],
          subjects: ["Mathematics", "Deutsch", "English", "History"],
        });
      }
      return JSON.stringify({
        assumptions: ["Using general Bavarian Gymnasium grade 9 level."],
        tutors: [
          {
            subject: "Mathematics",
            display_name: "Mathe Coach",
            system_prompt: "You are Mathe Coach, an AI tutor for Mathematics (not a real teacher) in Bavaria Gymnasium grade 9.",
          },
          {
            subject: "Biology",
            display_name: "Bio Coach",
            system_prompt: "You are Bio Coach, an AI tutor for Biology (not a real teacher) in Bavaria Gymnasium grade 9.",
          },
          {
            subject: "Art History",
            display_name: "Art History Coach",
            system_prompt: "You are Art History Coach, an AI tutor for Art History (not a real teacher) in Bavaria Gymnasium grade 9.",
          },
        ],
      });
    });

    const s = setup({ generatePromptText });
    const started = await s.host.start({ threadId: s.maus.threadId, auth: adminAuth });
    if (!started.ok) throw new Error("expected setup start");

    const step1aWidget = started.message.widget!;
    const fields1a = widgetFields(step1aWidget.root);
    expect(fields1a.length).toBeLessThanOrEqual(WIDGET_LIMITS.fields);
    for (const key of ["country", "stateOrRegion", "grade", "language"]) {
      const f = fields1a.find((field) => field.name === key) as { allowOther?: boolean } | undefined;
      expect(f).toBeDefined();
      if ("allowOther" in (f ?? {}) && f?.allowOther !== undefined) {
        expect(f.allowOther).toBe(true);
      }
    }

    await s.press(started.message.id, "school_suggest_context", {
      values: {
        country: "Germany",
        stateOrRegion: "Bavaria",
        grade: "Grade 9",
        schoolName: "Schiller Gymnasium",
        language: "Deutsch",
      },
    });
    expect(generatePromptText).toHaveBeenCalledTimes(1);
    const step1bMsg = s.store.messagesFor(s.maus.threadId).find((m) => m.id === started.message.id)!;
    const fields1b = widgetFields(step1bMsg.widget!.root);
    expect(fields1b.length).toBeLessThanOrEqual(WIDGET_LIMITS.fields);
    expect(fields1b.some((field) => field.name === "schoolType")).toBe(false);

    const review = await s.press(started.message.id, "school_review", {
      values: {
        schoolType: "Gymnasium",
        subject_0: true,
        customSubjects: "Biology, Art History, mathematics",
      },
    });
    expect(review && typeof review === "object" && "kind" in review ? review.kind : review).toBe("handled");
    expect(generatePromptText).toHaveBeenCalledTimes(2);

    const reviewedMsg = s.store.messagesFor(s.maus.threadId).find((m) => m.id === started.message.id)!;
    const reviewActions = widgetActions(reviewedMsg.widget!.root);
    for (const actionEntry of reviewActions) {
      if (actionEntry.action.payload !== undefined) {
        const bytes = Buffer.byteLength(JSON.stringify(actionEntry.action.payload), "utf8");
        expect(bytes).toBeLessThanOrEqual(WIDGET_LIMITS.actionPayloadBytes);
      }
    }
    expect(s.host.state().pendingReview?.tutors).toHaveLength(3);

    const confirmed = await s.press(started.message.id, "school_apply", { sendId: "confirm-generated" });
    expect(confirmed && typeof confirmed === "object" && "kind" in confirmed ? confirmed.kind : confirmed).toBe("handled");
    // Confirming from pendingReview does not call the LLM again.
    expect(generatePromptText).toHaveBeenCalledTimes(2);

    const state = s.host.state();
    expect(state.pendingReview).toBeUndefined();
    expect(state.applied?.subjects).toEqual(["Mathematics", "Biology", "Art History"]);
    expect(state.assistants.tutors).toHaveLength(3);

    const schoolBot = s.store.bot(state.assistants.school!.id)!;
    expect(schoolBot.approvalMode).toBe("ask");
    expect(schoolBot.autoApprove).toBe(false);
    expect(schoolBot.computer).toBe("off");
    expect(schoolBot.composio).toBe(false);
    expect(s.store.messagesFor(schoolBot.threadId)[0]?.schoolStarter).toBeUndefined();

    for (const tutorRef of state.assistants.tutors) {
      const bot = s.store.bot(tutorRef.id)!;
      expect(bot.section).toBe("School");
      expect(bot.approvalMode).toBe("ask");
      expect(bot.autoApprove).toBe(false);
      expect(bot.computer).toBe("off");
      expect(bot.composio).toBe(false);
      expect(bot.soul).toContain("Bavaria Gymnasium grade 9");
      const soulFile = readFileSync(join(botFolder(bot.id), "SOUL.md"), "utf8");
      expect(soulFile).toContain("Bavaria Gymnasium grade 9");
      expect(s.host.systemPrompt(bot.id)).toContain('"grade":"Grade 9"');
      const greeting = s.store.messagesFor(bot.threadId)[0]!;
      expect(greeting.schoolStarter).toEqual({ subject: tutorRef.subject });
    }

    const step3Msg = s.store.messagesFor(s.maus.threadId).find((m) => m.id === started.message.id)!;
    const step3Buttons = widgetActions(step3Msg.widget!.root);
    const openBotIds = step3Buttons
      .filter((a) => a.action.type === "open_thread")
      .map((a) => (a.action.payload as { botId?: string } | undefined)?.botId);
    expect(new Set(openBotIds).size).toBe(4);
  });

  it("falls back to deterministic templates on AI error and skips AI calls when no new subjects are selected", async () => {
    const failingGen = vi.fn(async () => {
      throw new Error("provider failure");
    });
    const s = setup({ generatePromptText: failingGen, language: "de" });
    const started = await s.host.start({ threadId: s.maus.threadId, auth: adminAuth });
    if (!started.ok) throw new Error("expected setup start");

    await s.press(started.message.id, "school_suggest_context", {
      values: { country: "Deutschland", grade: "Grade 8" },
    });
    expect(failingGen).toHaveBeenCalledTimes(2);
    expect(s.host.state().pendingSuggestions?.usedFallback).toBe(true);
    expect(s.host.state().pendingSuggestions?.subjects).toEqual([]);
    expect(s.host.state().pendingSuggestions?.schoolTypes).not.toContain("Gymnasium");

    failingGen.mockClear();
    await s.press(started.message.id, "school_review", {
      values: { schoolType: "Öffentliche Schule", customSubjects: "Physik" },
    });
    // Fails twice -> falls back deterministically.
    expect(failingGen).toHaveBeenCalledTimes(2);
    expect(s.host.state().pendingReview?.usedFallback).toBe(true);
    expect(s.host.state().pendingReview?.tutors[0]?.systemPrompt).toContain("keine echte Lehrkraft");

    await s.press(started.message.id, "school_apply", { sendId: "confirm-fallback" });
    expect(s.host.state().assistants.tutors).toHaveLength(1);

    // Opening Manage and reviewing with zero new subjects makes zero LLM calls.
    failingGen.mockClear();
    const manageStarted = await s.host.start({ threadId: s.maus.threadId, mode: "manage", auth: adminAuth });
    if (!manageStarted.ok) throw new Error("expected manage start");
    expect(failingGen).not.toHaveBeenCalled();
    await s.press(manageStarted.message.id, "school_review", {
      values: { schoolType: "Öffentliche Schule", customSubjects: "Physik" },
    });
    expect(failingGen).not.toHaveBeenCalled();
  });

  it("preserves customized tutor soul, name, and thread messages across Manage updates while generating only for new subjects", async () => {
    const generatePromptText = vi.fn<NonNullable<Parameters<typeof createSchoolOnboardingHost>[0]["generatePromptText"]>>(async () =>
      JSON.stringify({
        assumptions: [],
        tutors: [
          { subject: "Chemistry", display_name: "Chemistry Tutor", system_prompt: "You are Chemistry Tutor, an AI chemistry tutor (not a real teacher) for Gymnasium." },
        ],
      }),
    );
    const s = setup({ generatePromptText });
    await s.apply({
      applied: { country: "Germany", schoolType: "Gymnasium", subjects: ["Mathematics", "Biology"] },
      auth: adminAuth,
    });

    const bioRef = s.host.state().assistants.tutors.find((t) => t.subjectKey === "biology")!;
    const mathRef = s.host.state().assistants.tutors.find((t) => t.subjectKey === "mathematics")!;
    s.store.patchBot(bioRef.id, { name: "My Custom Bio", soul: "User-edited soul rules" });
    const noteMsg = s.store.appendMessage(bioRef.threadId, { role: "user", kind: "text", text: "Keep this thread note" });
    generatePromptText.mockClear();

    const manage = await s.host.start({ threadId: s.maus.threadId, mode: "manage", auth: adminAuth });
    if (!manage.ok) throw new Error("expected manage start");
    await s.press(manage.message.id, "school_review", {
      values: { schoolType: "Gymnasium", subject_0: false, subject_1: true, customSubjects: "Chemistry" },
    });
    expect(generatePromptText).toHaveBeenCalledTimes(1);
    const calledPrompt = generatePromptText.mock.calls[0]?.[0]?.prompt ?? "";
    expect(calledPrompt).toContain("Chemistry");
    expect(calledPrompt).not.toContain('"Biology"');

    await s.press(manage.message.id, "school_apply", { sendId: "manage-save" });
    expect(s.store.bot(mathRef.id)?.hidden).toBe(true);
    const keptBio = s.store.bot(bioRef.id)!;
    expect(keptBio.name).toBe("My Custom Bio");
    expect(keptBio.soul).toBe("User-edited soul rules");
    expect(s.store.messagesFor(bioRef.threadId).some((m) => m.id === noteMsg.id)).toBe(true);
    const chemRef = s.host.state().assistants.tutors.find((t) => t.subjectKey === "chemistry")!;
    expect(s.store.bot(chemRef.id)?.soul).toContain("AI chemistry tutor");
  });

  it("accepts allowOther custom fields across Step 1A, Step 1B, Back to edit, and Manage, and clears stale schoolType when country changes", async () => {
    const s = setup({
      generatePromptText: async ({ prompt }) => {
        if (prompt.includes('"school_types"')) {
          if (prompt.includes("Japan")) {
            return JSON.stringify({ school_types: ["Koutou Gakkou", "Chugakkou"], subjects: ["Physics", "Japanese"] });
          }
          return JSON.stringify({ school_types: ["Elementary School"], subjects: ["Math"] });
        }
        return JSON.stringify({
          assumptions: [],
          tutors: [{ subject: "Physics", display_name: "Physics Tutor", system_prompt: "You are Physics Tutor, an AI tutor (not a real teacher) in Japan." }],
        });
      },
    });
    const started = await s.host.start({ threadId: s.maus.threadId, auth: adminAuth });
    if (!started.ok) throw new Error("expected start");

    await s.press(started.message.id, "school_suggest_context", {
      values: { country: "", grade: "", language: "" },
      other: { country: "Japan", grade: "11th", language: "Japanese" },
    });
    await s.press(started.message.id, "school_review", {
      values: { schoolType: "", subject_0: true },
      other: { schoolType: "High School" },
    });
    expect(s.host.state().pendingReview?.applied).toEqual({
      country: "Japan",
      schoolType: "High School",
      grade: "11th",
      language: "Japanese",
      subjects: ["Physics"],
    });

    const selectDefault = (fields: ReturnType<typeof widgetFields>, name: string) => {
      const f = fields.find((field) => field.name === name);
      const node = f?.node as { defaultValue?: string } | undefined;
      return {
        options: f ? widgetFieldOptions(f.node).map((o) => o.value) : [],
        defaultValue: node?.defaultValue,
      };
    };

    // Back from Step 2 returns to Step 1B preserving custom schoolType.
    await s.press(started.message.id, "school_back");
    const back1BMsg = s.store.messagesFor(s.maus.threadId).find((m) => m.id === started.message.id)!;
    const back1BFields = widgetFields(back1BMsg.widget!.root);
    expect(selectDefault(back1BFields, "schoolType").defaultValue).toBe("High School");
    expect(selectDefault(back1BFields, "schoolType").options).toContain("High School");

    // Back from Step 1B returns to Step 1A preserving custom country/grade/language.
    await s.press(started.message.id, "school_back_context", {
      values: { schoolType: "", subject_0: true },
      other: { schoolType: "High School" },
    });
    const back1AMsg = s.store.messagesFor(s.maus.threadId).find((m) => m.id === started.message.id)!;
    const back1AFields = widgetFields(back1AMsg.widget!.root);
    expect(selectDefault(back1AFields, "country").defaultValue).toBe("Japan");
    expect(selectDefault(back1AFields, "country").options).toContain("Japan");
    expect(selectDefault(back1AFields, "grade").defaultValue).toBe("11th");
    expect(selectDefault(back1AFields, "grade").options).toContain("11th");
    expect(selectDefault(back1AFields, "language").defaultValue).toBe("Japanese");
    expect(selectDefault(back1AFields, "language").options).toContain("Japanese");

    // Changing country + grade clears stale schoolType in Step 1B, then reverting back restores Japan.
    await s.press(started.message.id, "school_suggest_context", {
      values: { country: "United States", grade: "Grade 4" },
    });
    const changed1BMsg = s.store.messagesFor(s.maus.threadId).find((m) => m.id === started.message.id)!;
    expect(selectDefault(widgetFields(changed1BMsg.widget!.root), "schoolType").defaultValue).toBeUndefined();

    await s.press(started.message.id, "school_back_context");
    await s.press(started.message.id, "school_suggest_context", {
      values: { country: "", grade: "", language: "" },
      other: { country: "Japan", grade: "11th", language: "Japanese" },
    });
    await s.press(started.message.id, "school_review", {
      values: { schoolType: "", subject_0: true },
      other: { schoolType: "High School" },
    });
    await s.press(started.message.id, "school_apply", { sendId: "custom-options-confirm" });

    const manage = await s.host.start({ threadId: s.maus.threadId, mode: "manage", auth: adminAuth });
    if (!manage.ok) throw new Error("expected manage start");
    expect(selectDefault(widgetFields(manage.message.widget!.root), "schoolType").defaultValue).toBe("High School");
    await s.press(manage.message.id, "school_back_context");
    const manage1AMsg = s.store.messagesFor(s.maus.threadId).find((m) => m.id === manage.message.id)!;
    const manage1AFields = widgetFields(manage1AMsg.widget!.root);
    for (const [name, expected] of [["country", "Japan"], ["grade", "11th"], ["language", "Japanese"]] as const) {
      expect(selectDefault(manage1AFields, name).defaultValue).toBe(expected);
      expect(selectDefault(manage1AFields, name).options).toContain(expected);
    }
  });

  it("logs redacted fallback reasons with model context when AI prompt generation fails", async () => {
    const log = vi.fn();
    const s = setup({
      log,
      generatePromptText: async () => {
        throw new Error("Codex background call timed out");
      },
    });
    const started = await s.host.start({ threadId: s.maus.threadId, auth: adminAuth });
    if (!started.ok) throw new Error("expected start");

    await s.press(started.message.id, "school_suggest_context", {
      values: { country: "Germany", grade: "Grade 8" },
    });
    await s.press(started.message.id, "school_review", {
      values: { schoolType: "Secondary School", customSubjects: "Mathematics, Physics" },
    });
    expect(s.host.state().pendingReview?.usedFallback).toBe(true);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("[model=claude/claude-sonnet-5]"));
    expect(log).toHaveBeenCalledWith(expect.stringContaining("Codex background call timed out"));
  });
});
