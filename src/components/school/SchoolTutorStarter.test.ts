// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "../../lib/i18n";
import type { AppState, Bot, Message } from "../../state/store";

const storage = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, String(value)); },
    removeItem: (key: string) => { storage.delete(key); },
    clear: () => { storage.clear(); },
  },
});

const f = vi.hoisted(() => ({
  experience: "school" as "school" | "default",
  dispatch: vi.fn(),
  returnFocus: vi.fn(),
  appendDraft: vi.fn(),
}));

vi.mock("../../state/store-select", () => ({
  useStoreSelector: <T,>(selector: (state: AppState) => T) =>
    selector({ config: { features: { experience: f.experience } } } as unknown as AppState),
  useStoreDispatch: () => f.dispatch,
}));

vi.mock("../AskCard", async () => {
  const actual = await vi.importActual<typeof import("../AskCard")>("../AskCard");
  return {
    ...actual,
    returnFocusToComposer: () => { f.returnFocus(); },
  };
});

vi.mock("../../lib/drafts", async () => {
  const actual = await vi.importActual<typeof import("../../lib/drafts")>("../../lib/drafts");
  return {
    ...actual,
    appendComposerDraft: (id: string, text: string) => { f.appendDraft(id, text); },
  };
});

const { SchoolTutorStarter } = await import("./SchoolTutorStarter");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeBot(extra: Partial<Bot> = {}): Bot {
  return {
    id: "tutor-math",
    name: "Mathematics Tutor",
    threadId: "thread-math-1",
    hidden: false,
    ...extra,
  } as Bot;
}

function greetingMessage(subject = "Mathematics", role: Message["role"] = "bot"): Message {
  return {
    id: "m-greeting",
    role,
    kind: "text",
    at: 1000,
    text: "Hello, I am your tutor.",
    schoolStarter: { subject },
  };
}

let host: HTMLDivElement;
let root: Root;

async function renderStarter(props: { bot?: Bot; messages?: Message[]; canWrite?: boolean } = {}) {
  await act(async () => {
    root.render(
      createElement(SchoolTutorStarter, {
        bot: props.bot ?? makeBot(),
        messages: props.messages ?? [greetingMessage()],
        canWrite: props.canWrite ?? true,
      }),
    );
  });
}

beforeEach(() => {
  setLocale("en");
  storage.clear();
  f.experience = "school";
  f.dispatch.mockReset();
  f.returnFocus.mockReset();
  f.appendDraft.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("SchoolTutorStarter", () => {
  it("renders three starter chips and a dismiss button for a fresh tutor greeting in EN and DE", async () => {
    await renderStarter({ messages: [greetingMessage("Biology")] });
    const buttons = [...host.querySelectorAll("button")];
    expect(buttons).toHaveLength(4);
    expect(buttons.every((btn) => btn.type === "button")).toBe(true);
    expect(buttons[0]?.getAttribute("aria-label")).toBe("Dismiss starter suggestions");
    expect(buttons.slice(1).map((b) => b.textContent)).toEqual([
      "Add knowledge source",
      "Share current topic or upcoming test",
      "Start a quick practice question",
    ]);
    const dirAutoNodes = [...host.querySelectorAll('[dir="auto"]')];
    expect(dirAutoNodes.length).toBeGreaterThanOrEqual(4);
    expect(host.textContent).toContain("Biology Tutor is ready");

    setLocale("de");
    await renderStarter({ messages: [greetingMessage("Biologie")] });
    const deButtons = [...host.querySelectorAll("button")];
    expect(deButtons[0]?.getAttribute("aria-label")).toBe("Starthilfen ausblenden");
    expect(deButtons.slice(1).map((b) => b.textContent)).toEqual([
      "Lernmaterial hinzufügen",
      "Aktuelles Thema oder Klassenarbeit teilen",
      "Kurze Übungsaufgabe starten",
    ]);
  });

  it("populates the composer draft, focuses composer, and hides chips on knowledge/topic clicks, and sends immediately on practice click", async () => {
    await renderStarter({ bot: makeBot({ id: "t-know", threadId: "thread-know" }), messages: [greetingMessage("Chemistry")] });
    const knowledgeBtn = [...host.querySelectorAll("button")].find((b) => b.textContent === "Add knowledge source")!;
    await act(async () => { knowledgeBtn.click(); });
    expect(f.appendDraft).toHaveBeenCalledWith(
      "bot:t-know:thread-know",
      expect.stringContaining("Chemistry"),
    );
    expect(f.returnFocus).toHaveBeenCalledTimes(1);
    expect(f.dispatch).not.toHaveBeenCalled();
    expect(host.innerHTML).toBe("");

    await renderStarter({ bot: makeBot({ id: "t-topic", threadId: "thread-topic" }), messages: [greetingMessage("Physics")] });
    const topicBtn = [...host.querySelectorAll("button")].find((b) => b.textContent === "Share current topic or upcoming test")!;
    await act(async () => { topicBtn.click(); });
    expect(f.appendDraft).toHaveBeenLastCalledWith(
      "bot:t-topic:thread-topic",
      expect.stringContaining("Physics"),
    );
    expect(f.returnFocus).toHaveBeenCalledTimes(2);
    expect(host.innerHTML).toBe("");

    await renderStarter({ bot: makeBot({ id: "t-prac", threadId: "thread-prac" }), messages: [greetingMessage("History")] });
    const practiceBtn = [...host.querySelectorAll("button")].find((b) => b.textContent === "Start a quick practice question")!;
    await act(async () => { practiceBtn.click(); });
    expect(f.dispatch).toHaveBeenCalledWith({
      type: "send",
      botId: "t-prac",
      threadId: "thread-prac",
      text: expect.stringContaining("History"),
    });
    expect(host.innerHTML).toBe("");
  });

  it("persists dismissal per thread across unmount/remount while keeping other threads visible", async () => {
    await renderStarter({ bot: makeBot({ id: "t1", threadId: "thread-a" }), messages: [greetingMessage("Physics")] });
    const dismissBtn = host.querySelector('button[aria-label="Dismiss starter suggestions"]') as HTMLButtonElement;
    expect(dismissBtn).not.toBeNull();

    await act(async () => { dismissBtn.click(); });
    expect(host.innerHTML).toBe("");
    expect(f.returnFocus).toHaveBeenCalledTimes(1);

    // Other thread remains un-dismissed.
    await renderStarter({ bot: makeBot({ id: "t2", threadId: "thread-b" }), messages: [greetingMessage("History")] });
    expect(host.textContent).toContain("History Tutor is ready");

    // Switching back or remounting thread-a stays dismissed.
    await act(async () => root.unmount());
    root = createRoot(host);
    await renderStarter({ bot: makeBot({ id: "t1", threadId: "thread-a" }), messages: [greetingMessage("Physics")] });
    expect(host.innerHTML).toBe("");
  });

  it("hides when school experience is off, on School Assistant/MausBot/New thread/read-only, or after a user turn", async () => {
    // User already sent a turn
    await renderStarter({
      messages: [
        greetingMessage("Mathematics"),
        { id: "m-user", role: "user", kind: "text", at: 1001, text: "Hi" },
      ],
    });
    expect(host.innerHTML).toBe("");

    // New empty thread on the same tutor
    await renderStarter({ messages: [] });
    expect(host.innerHTML).toBe("");

    // School Assistant greeting (no schoolStarter marker)
    await renderStarter({
      bot: makeBot({ id: "school-assistant", name: "School Assistant", threadId: "t-school" }),
      messages: [{ id: "m-sa", role: "bot", kind: "text", at: 1000, text: "School Assistant greeting" }],
    });
    expect(host.innerHTML).toBe("");

    // MausBot default bot
    await renderStarter({
      bot: makeBot({ id: "maus", name: "MausBot", defaultBot: {}, threadId: "t-maus" }),
      messages: [greetingMessage("Mathematics")],
    });
    expect(host.innerHTML).toBe("");

    // Read-only viewer
    await renderStarter({ canWrite: false });
    expect(host.innerHTML).toBe("");

    // Default experience
    f.experience = "default";
    await renderStarter();
    expect(host.innerHTML).toBe("");
  });

  it("follows DESIGN.md tokens, elevated card recipe, RTL-safe alignment, and reduced motion rules", async () => {
    await renderStarter({ messages: [greetingMessage("Chemistry")] });
    const section = host.querySelector("section");
    const heading = section?.querySelector("h3");
    expect(section).not.toBeNull();
    expect(heading).not.toBeNull();
    expect(section?.getAttribute("aria-labelledby")).toBe(heading?.getAttribute("id"));

    const html = host.innerHTML;
    expect(html).not.toContain("text-ink-soft");
    expect(html).not.toContain("shadow-xs");
    expect(html).not.toContain("text-left");
    expect(html).not.toContain("mx-auto");
    expect(html).toContain("max-w-[560px]");
    expect(html).toContain("text-ink-secondary");
    expect(html).toContain("text-ink-tertiary");
    expect(html).toContain("text-start");
    expect(html).toContain("rounded-full");
    expect(html).toContain("motion-reduce:transition-none");
  });
});
