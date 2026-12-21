// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { NotebookSubmission } from "./NotebookSubmission";
import { draftKey } from "./drawing";

vi.mock("@/lib/i18n", async () => {
  const { default: en } = await import("../locales/en.json");
  return { t: (key: keyof typeof en) => en[key] ?? key };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const exercise = { botId: "bot", threadId: "math", messageId: "exercise", label: "Math", preview: "2 + 2" };
const notebook = { id: "session-one", memberId: "member", exercise, expiresAt: Date.now() + 100000 };
const exerciseId = JSON.stringify([exercise.botId, exercise.threadId, exercise.messageId]);
const original = [[{ x: 10, y: 20 }]];
const receipt = () => new Response(JSON.stringify({ ok: true, threadId: "math", message: { id: "reply", replyToId: "exercise" } }), { status: 202 });
const wait = () => new Promise((resolve) => setTimeout(resolve, 30));
function button(host: HTMLElement, label: string) { return Array.from(host.querySelectorAll("button")).find((item) => item.textContent === label)!; }
function setupCanvas() {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect() {}, fillText() {}, measureText: (text: string) => ({ width: text.length * 20 }), beginPath() {}, arc() {}, fill() {}, moveTo() {}, lineTo() {}, stroke() {} } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => callback(new Blob(["first-png"], { type: "image/png" })));
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

it("retains an in-flight image across refresh, retries it for the original exercise, and sends corrections separately", async () => {
  setupCanvas();
  localStorage.setItem(draftKey("member", exerciseId), JSON.stringify(original));
  let rejectFirst: (error: Error) => void = () => {};
  const fetcher = vi.fn()
    .mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectFirst = reject; }))
    .mockImplementation(() => Promise.resolve(receipt()));
  vi.stubGlobal("fetch", fetcher);
  const host = document.createElement("div"); document.body.append(host);
  let root = createRoot(host);
  await act(async () => { root.render(createElement(NotebookSubmission, { notebook })); });
  await act(async () => { button(host, "Check my work").click(); await wait(); });
  expect(host.textContent).toContain("Sending your work");
  expect(button(host, "Retry sending").disabled).toBe(true);
  await act(async () => { button(host, "Retry sending").click(); });
  expect(fetcher).toHaveBeenCalledTimes(1);
  const firstUrl = fetcher.mock.calls[0]![0] as string;
  const firstBytes = Array.from(fetcher.mock.calls[0]![1].body as Uint8Array);

  const page = host.querySelector("svg")!;
  page.setPointerCapture = () => {};
  page.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 800 }) as DOMRect;
  await act(async () => {
    page.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1, pointerType: "pen", clientX: 100, clientY: 100 }));
    page.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, pointerType: "pen", clientX: 100, clientY: 100 }));
  });
  await act(async () => { root.unmount(); rejectFirst(new Error("offline")); await wait(); });
  root = createRoot(host);
  await act(async () => { root.render(createElement(NotebookSubmission, { notebook: { ...notebook, id: "renewed-session" } })); });
  expect(host.querySelectorAll("circle")).toHaveLength(2);
  expect(host.textContent).toContain("ready to retry");
  await act(async () => { button(host, "Retry sending").click(); await wait(); });
  const retryUrl = fetcher.mock.calls[1]![0] as string;
  expect(retryUrl).toContain("renewed-session");
  expect(retryUrl.split("/").at(-1)).toBe(firstUrl.split("/").at(-1));
  expect(Array.from(fetcher.mock.calls[1]![1].body as Uint8Array)).toEqual(firstBytes);
  expect(host.textContent).toContain("Your work was sent");
  expect(button(host, "Check my work").disabled).toBe(false);
  await act(async () => { button(host, "Check my work").click(); await wait(); });
  const correctionUrl = fetcher.mock.calls[2]![0] as string;
  expect(correctionUrl.split("/").at(-1)).not.toBe(firstUrl.split("/").at(-1));
  expect(button(host, "Check my work").disabled).toBe(true);
  await act(async () => { root.unmount(); });
  root = createRoot(host);
  await act(async () => { root.render(createElement(NotebookSubmission, { notebook })); });
  expect(button(host, "Check my work").disabled).toBe(true);
  await act(async () => { root.unmount(); }); host.remove();
});

it("keeps a newer pending correction if an earlier response arrives late", async () => {
  setupCanvas();
  localStorage.setItem(draftKey("member", exerciseId), JSON.stringify(original));
  let finishFirst: (response: Response) => void = () => {};
  let finishCorrection: (response: Response) => void = () => {};
  const fetcher = vi.fn()
    .mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve; }))
    .mockImplementationOnce(() => Promise.resolve(receipt()))
    .mockImplementationOnce(() => new Promise((resolve) => { finishCorrection = resolve; }));
  vi.stubGlobal("fetch", fetcher);
  const host = document.createElement("div"); document.body.append(host);
  let root = createRoot(host);
  await act(async () => { root.render(createElement(NotebookSubmission, { notebook })); });
  await act(async () => { button(host, "Check my work").click(); await wait(); });
  await act(async () => { root.unmount(); });
  root = createRoot(host);
  await act(async () => { root.render(createElement(NotebookSubmission, { notebook })); });
  await act(async () => { button(host, "Retry sending").click(); await wait(); });
  const page = host.querySelector("svg")!;
  page.setPointerCapture = () => {};
  page.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 800 }) as DOMRect;
  await act(async () => {
    page.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1, pointerType: "pen", clientX: 100, clientY: 100 }));
    page.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, pointerType: "pen", clientX: 100, clientY: 100 }));
  });
  await act(async () => { button(host, "Check my work").click(); await wait(); });
  const correctionUrl = fetcher.mock.calls[2]![0] as string;
  await act(async () => { finishFirst(receipt()); await wait(); });
  await act(async () => { root.unmount(); });
  root = createRoot(host);
  await act(async () => { root.render(createElement(NotebookSubmission, { notebook })); });
  expect(button(host, "Retry sending")).toBeTruthy();
  await act(async () => { finishCorrection(receipt()); await wait(); });
  const saved = JSON.parse(localStorage.getItem(`notebook-submission:${JSON.stringify(["member", exerciseId])}`)!);
  expect(saved.pending).toBeNull();
  expect(correctionUrl.split("/").at(-1)).not.toBe((fetcher.mock.calls[0]![0] as string).split("/").at(-1));
  await act(async () => { root.unmount(); }); host.remove();
});

it("does not send if the retry snapshot cannot be saved", async () => {
  setupCanvas();
  localStorage.setItem(draftKey("member", exerciseId), JSON.stringify(original));
  const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
  const storage = localStorage;
  vi.stubGlobal("localStorage", { getItem: storage.getItem.bind(storage), setItem: () => { throw new Error("storage full"); } });
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  await act(async () => { root.render(createElement(NotebookSubmission, { notebook })); });
  await act(async () => { button(host, "Check my work").click(); await wait(); });
  expect(fetcher).not.toHaveBeenCalled();
  expect(host.textContent).toContain("Could not save your work for retry");
  expect(host.querySelectorAll("circle")).toHaveLength(1);
  await act(async () => { root.unmount(); }); host.remove();
});

it("explains when the AI cannot receive images and preserves the pending attempt", async () => {
  setupCanvas();
  localStorage.setItem(draftKey("member", exerciseId), JSON.stringify(original));
  const fetcher = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ code: "image_unsupported" }), { status: 409 }))
    .mockResolvedValueOnce(receipt());
  vi.stubGlobal("fetch", fetcher);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  await act(async () => { root.render(createElement(NotebookSubmission, { notebook })); });
  await act(async () => { button(host, "Check my work").click(); await wait(); });
  expect(host.textContent).toContain("This AI cannot receive images");
  await act(async () => { button(host, "Retry sending").click(); await wait(); });
  expect(fetcher.mock.calls[1]![0]).toBe(fetcher.mock.calls[0]![0]);
  expect(host.textContent).toContain("Your work was sent");
  await act(async () => { root.unmount(); }); host.remove();
});

it("does not redirect a pending attempt when a different exercise opens", async () => {
  setupCanvas();
  localStorage.setItem(draftKey("member", exerciseId), JSON.stringify(original));
  const fetcher = vi.fn().mockRejectedValue(new Error("offline")); vi.stubGlobal("fetch", fetcher);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  await act(async () => { root.render(createElement(NotebookSubmission, { notebook })); });
  await act(async () => { button(host, "Check my work").click(); await wait(); });
  expect(host.textContent).toContain("Could not send");
  const other = { ...notebook, id: "other-session", exercise: { ...exercise, threadId: "latin", messageId: "other", preview: "amare" } };
  await act(async () => { root.render(createElement(NotebookSubmission, { notebook: other })); });
  expect(button(host, "Check my work").disabled).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await act(async () => { root.render(createElement(NotebookSubmission, { notebook })); });
  expect(button(host, "Retry sending")).toBeTruthy();
  await act(async () => { root.unmount(); }); host.remove();
});
