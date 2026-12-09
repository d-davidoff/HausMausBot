// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import { resetSchoolOnboardingStateForTests } from "@/lib/school-onboarding-state";
import type { Bot, InstanceInfo, Message } from "@/state/store";

const f = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  dispatch: vi.fn(),
  ownerOrAdmin: true as boolean | null,
  statusResponse: {
    state: { version: 2, status: "not_started", department: "School", assistants: { tutors: [] }, updatedAt: 0 },
    aiReady: true,
  } as unknown,
  startCalls: [] as Array<Record<string, unknown>>,
  startError: null as Error | null,
}));

vi.mock("@/state/store", () => ({
  useStore: () => ({ state: f.state, dispatch: f.dispatch }),
  api: async (path: string, init?: { body?: string }) => {
    if (path === "/api/school-onboarding") return f.statusResponse;
    if (path === "/api/school-onboarding/start") {
      if (f.startError) throw f.startError;
      const body = JSON.parse(init?.body ?? "{}") as Record<string, unknown>;
      f.startCalls.push(body);
      return {
        ok: true,
        state: { version: 2, status: "not_started", department: "School", assistants: { tutors: [] }, startedThreadId: body.threadId, startedWidgetId: "w1", updatedAt: 1 },
        message: { id: "w1", role: "bot", kind: "widget", serverCard: true, text: "School setup", at: 1 },
      };
    }
    return {};
  },
}));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => f.ownerOrAdmin }));
vi.mock("../onboarding/ConnectAi", async () => {
  const { createElement: h } = await import("react");
  return { ConnectAiDialog: ({ onClose }: { onClose: () => void }) => h("div", { "data-connect-ai": "", onClick: onClose }) };
});
vi.mock("../onboarding/welcome-ai", () => ({ useWelcomeAi: () => null }));

const { SchoolOnboardingEntry } = await import("./SchoolOnboardingEntry");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const readyClaude = (extra: Partial<InstanceInfo> = {}): InstanceInfo => ({
  instanceId: "claude",
  driverKind: "claudeAgent",
  displayName: "Claude",
  snapshot: { state: "available", authenticated: true, ...extra.snapshot },
  models: { default: "claude-sonnet-5", options: [] },
  ...extra,
});

const maus = (): Bot => ({
  id: "maus",
  threadId: "t-maus",
  name: "MausBot",
  title: "",
  description: "",
  notifications: true,
  color: "chrome",
  unread: false,
  modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
  messages: [],
  defaultBot: {},
});

const otherBot = (): Bot => ({
  id: "scout",
  threadId: "t-scout",
  name: "Scout",
  title: "",
  description: "",
  notifications: true,
  color: "chrome",
  unread: false,
  modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
  messages: [],
});

let host: HTMLDivElement;
let root: Root;

const settle = async () => {
  for (let i = 0; i < 4; i++) await act(async () => {});
};

const renderEntry = async (bot: Bot = maus(), messages: Message[] = []) => {
  await act(async () => {
    root.render(createElement(SchoolOnboardingEntry, { bot, messages }));
  });
  await settle();
};

beforeEach(() => {
  setLocale("en");
  resetSchoolOnboardingStateForTests();
  f.dispatch.mockReset();
  f.startCalls.length = 0;
  f.startError = null;
  f.ownerOrAdmin = true;
  f.statusResponse = {
    state: { version: 2, status: "not_started", department: "School", assistants: { tutors: [] }, updatedAt: 0 },
    aiReady: true,
  };
  f.state = {
    bots: [maus()],
    instances: [readyClaude()],
    config: { features: { experience: "school" } },
  };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
});

describe("SchoolOnboardingEntry", () => {
  it("shows Set up school, Resume school setup, and Manage school setup according to persisted status", async () => {
    await renderEntry();
    expect(host.querySelector('[data-school-onboarding-entry="not_started"]')?.textContent).toContain(t("schoolOnboarding.entry.startAction"));

    f.statusResponse = {
      state: { version: 2, status: "deferred", department: "School", draft: { country: "Germany", subjects: [] }, assistants: { tutors: [] }, updatedAt: 2 },
      aiReady: true,
    };
    resetSchoolOnboardingStateForTests();
    await renderEntry();
    expect(host.querySelector('[data-school-onboarding-entry="deferred"]')?.textContent).toContain(t("schoolOnboarding.entry.resumeAction"));

    f.statusResponse = {
      state: { version: 2, status: "completed", department: "School", applied: { country: "Germany", schoolType: "Gymnasium", subjects: [] }, assistants: { tutors: [] }, updatedAt: 3 },
      aiReady: true,
    };
    resetSchoolOnboardingStateForTests();
    await renderEntry();
    expect(host.querySelector('[data-school-onboarding-entry="completed"]')?.textContent).toContain(t("schoolOnboarding.entry.manageAction"));
  });

  it("hides for non-MausBot threads, non-admins, default experience, and open live school widgets", async () => {
    await renderEntry(otherBot());
    expect(host.querySelector("[data-school-onboarding-entry]")).toBeNull();

    f.ownerOrAdmin = false;
    await renderEntry(maus());
    expect(host.querySelector("[data-school-onboarding-entry]")).toBeNull();

    f.ownerOrAdmin = true;
    f.state = { ...f.state, config: { features: { experience: "default" } } };
    await renderEntry(maus());
    expect(host.querySelector("[data-school-onboarding-entry]")).toBeNull();

    f.state = { ...f.state, config: { features: { experience: "school" } } };
    const openSchoolWidget: Message = {
      id: "w1",
      role: "bot",
      kind: "widget",
      at: 1,
      serverCard: true,
      widget: {
        v: 1,
        root: {
          id: "n0",
          type: "Card",
          children: [{ id: "n1", type: "Button", label: "Review", onClickAction: { type: "school_review", payload: {} } }],
        },
      },
    };
    await renderEntry(maus(), [openSchoolWidget]);
    expect(host.querySelector("[data-school-onboarding-entry]")).toBeNull();

    // Settled card (Do this later) reveals Resume school setup again
    f.statusResponse = {
      state: { version: 2, status: "deferred", department: "School", draft: { country: "Germany", subjects: [] }, assistants: { tutors: [] }, updatedAt: 2 },
      aiReady: true,
    };
    resetSchoolOnboardingStateForTests();
    await renderEntry(maus(), [{ ...openSchoolWidget, widget: { ...openSchoolWidget.widget!, settled: { ref: "n2", label: "Do this later", tone: "cancel", at: 2 } } }]);
    expect(host.querySelector('[data-school-onboarding-entry="deferred"]')).not.toBeNull();
  });

  it("steers to ConnectAiDialog when no usable AI exists (empty, freeFallback, disabled, or failed test)", async () => {
    for (const bad of [
      [],
      [readyClaude({ snapshot: { state: "available", authenticated: true, freeFallback: true } })],
      [readyClaude({ snapshot: { state: "unavailable", authenticated: true } })],
      [readyClaude({ aiTest: "failed" })],
    ]) {
      f.state = { ...f.state, instances: bad };
      await renderEntry();
      expect(host.querySelector('[data-school-onboarding-entry="ai-required"]')).not.toBeNull();
      expect(host.querySelector("[data-school-entry-action]")).toBeNull();
    }

    const connectBtn = host.querySelector<HTMLButtonElement>("[data-school-connect-ai]")!;
    await act(async () => { connectBtn.click(); });
    await settle();
    expect(host.querySelector("[data-connect-ai]")).not.toBeNull();

    // Hides duplicate entry (both when aiReady and when !aiReady) while live helperIntro already renders intro chips.
    const liveIntroMsg: Message = { id: "intro-1", role: "bot", kind: "text", text: "Hey! I'm MausBot.", helperIntro: true, at: 1 };
    f.statusResponse = {
      state: { version: 2, status: "not_started", department: "School", assistants: { tutors: [] }, updatedAt: 0 },
      aiReady: false,
    };
    resetSchoolOnboardingStateForTests();
    await renderEntry(maus(), [liveIntroMsg]);
    expect(host.querySelector("[data-school-onboarding-entry]")).toBeNull();

    f.state = { ...f.state, instances: [readyClaude()] };
    f.statusResponse = {
      state: { version: 2, status: "not_started", department: "School", assistants: { tutors: [] }, updatedAt: 0 },
      aiReady: true,
    };
    resetSchoolOnboardingStateForTests();
    await renderEntry(maus(), [liveIntroMsg]);
    expect(host.querySelector("[data-school-onboarding-entry]")).toBeNull();
  });

  it("starts school onboarding inline in MausBot thread on click", async () => {
    await renderEntry();
    const startBtn = host.querySelector<HTMLButtonElement>('[data-school-entry-action="setup"]')!;
    await act(async () => { startBtn.click(); });
    await settle();
    expect(f.startCalls).toEqual([{ threadId: "t-maus", mode: "setup" }]);
    expect(f.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "messageAdded", threadId: "t-maus" }));
  });

  it("materializes blank new-chat threads via makeNewChat before calling start", async () => {
    f.dispatch.mockImplementation((action: { type?: string; onMade?: (threadId: string) => void }) => {
      if (action.type === "makeNewChat") action.onMade?.("t-real-new");
    });
    f.statusResponse = {
      state: { version: 2, status: "completed", department: "School", applied: { country: "Germany", schoolType: "Gymnasium", subjects: [] }, assistants: { tutors: [] }, updatedAt: 3 },
      aiReady: true,
    };
    resetSchoolOnboardingStateForTests();
    await renderEntry({ ...maus(), threadId: "new-chat-maus" });
    const manageBtn = host.querySelector<HTMLButtonElement>('[data-school-entry-action="manage"]')!;
    await act(async () => { manageBtn.click(); });
    await settle();
    expect(f.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "makeNewChat", botId: "maus", threadId: "new-chat-maus" }));
    expect(f.startCalls).toEqual([{ threadId: "t-real-new", mode: "manage" }]);
  });

  it("follows DESIGN.md tokens, distinct aria-labelledby names, bare icons, and localized error messages", async () => {
    await renderEntry();
    const card = host.querySelector<HTMLElement>("[data-school-onboarding-entry='not_started']")!;
    const heading = card.querySelector("h3")!;
    const btn = card.querySelector<HTMLButtonElement>("[data-school-entry-action='setup']")!;
    expect(card.getAttribute("aria-labelledby")).toBe(heading.id);
    expect(card.hasAttribute("aria-label")).toBe(false);
    expect(heading.textContent).toBe(t("schoolOnboarding.entry.startTitle"));
    expect(btn.textContent).toBe(t("schoolOnboarding.entry.startAction"));
    expect(heading.textContent).not.toBe(btn.textContent);
    expect(card.className).toContain("rounded-4xl");
    expect(card.className).toContain("bg-composer");
    expect(card.querySelector("[class*='bg-accent/15']")).toBeNull();
    expect(btn.className).toContain("ui-button");
    expect(btn.className).toContain("ui-button-lg");
    expect(btn.className).toContain("ui-button-pill");
    expect(btn.className).toContain("ui-button-primary");

    // Secondary button in manage mode omits ui-button-primary.
    f.statusResponse = {
      state: { version: 2, status: "completed", department: "School", applied: { country: "Germany", schoolType: "Gymnasium", subjects: [] }, assistants: { tutors: [] }, updatedAt: 3 },
      aiReady: true,
    };
    resetSchoolOnboardingStateForTests();
    await renderEntry();
    const manageCard = host.querySelector<HTMLElement>("[data-school-onboarding-entry='completed']")!;
    const manageBtn = manageCard.querySelector<HTMLButtonElement>("[data-school-entry-action='manage']")!;
    expect(manageCard.querySelector("h3")!.textContent).toBe(t("schoolOnboarding.entry.manageTitle"));
    expect(manageCard.querySelector("h3")!.textContent).not.toBe(manageBtn.textContent);
    expect(manageBtn.className).toContain("ui-button-pill");
    expect(manageBtn.className).not.toContain("ui-button-primary");

    // Localized newThreadError when makeNewChat fails.
    f.dispatch.mockImplementation((action: { type?: string; onError?: () => void }) => {
      if (action.type === "makeNewChat") action.onError?.();
    });
    await renderEntry({ ...maus(), threadId: "new-chat-maus" });
    await act(async () => { host.querySelector<HTMLButtonElement>("[data-school-entry-action='manage']")!.click(); });
    await settle();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(t("schoolOnboarding.entry.newThreadError"));

    // Localized startError when startSchoolOnboarding rejects without a custom Error.
    f.startError = new Error("");
    await renderEntry(maus());
    await act(async () => { host.querySelector<HTMLButtonElement>("[data-school-entry-action='manage']")!.click(); });
    await settle();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(t("schoolOnboarding.entry.startError"));
  });
});
