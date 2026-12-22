// @vitest-environment happy-dom
import { act, createElement, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { NotebookCompanion } from "./NotebookCompanion";

vi.mock("@/lib/i18n", async () => {
  const { default: en } = await import("../locales/en.json");
  return { t: (key: keyof typeof en) => en[key] ?? key };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const exercise = { id: "session-one", memberId: "member-one", exercise: { botId: "bot", threadId: "math", messageId: "m1", label: "Math", preview: "2/3 + 1/4" }, expiresAt: Date.now() + 100000 };
const member = { kind: "session" as const, id: "device-one", label: "iPad", email: "child@example.org", scopes: [], expiresAt: 0 };
afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); history.replaceState(null, "", "/"); });

it("redeems once, removes the invitation and restores the selected exercise", async () => {
  history.replaceState(null, "", "/notebook#invite=single-use-token");
  const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(exercise), { status: 200, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetcher);
  const host = document.createElement("div"); document.body.append(host);
  let root = createRoot(host);
  await act(async () => { root.render(createElement(StrictMode, null, createElement(NotebookCompanion, { session: member }))); await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(host.textContent).toContain("2/3 + 1/4");
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  expect(location.hash).toBe("");
  expect(sessionStorage.getItem("omb.notebook.session")).toBe("session-one");
  await act(async () => root.unmount());
  root = createRoot(host);
  await act(async () => { root.render(createElement(NotebookCompanion, { session: member })); await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(host.textContent).toContain("2/3 + 1/4");
  expect(fetcher.mock.calls.some(([url]) => url === "/api/notebook/sessions/session-one")).toBe(true);
  await act(async () => root.unmount()); host.remove();
});

it("does not redeem before member sign-in", async () => {
  history.replaceState(null, "", "/notebook#invite=unpaired-token");
  const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  await act(async () => root.render(createElement(NotebookCompanion, { session: { kind: "unauthenticated", error: "" } })));
  expect(fetcher).not.toHaveBeenCalled();
  expect(host.querySelector('a[href="/pair"]')).not.toBeNull();
  expect(host.querySelector("svg")).toBeNull();
  await act(async () => root.unmount()); host.remove();
});

it("hides an exercise immediately when the signed-in member changes", async () => {
  history.replaceState(null, "", "/notebook#invite=member-change-token");
  const fetcher = vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST"
    ? new Response(JSON.stringify(exercise), { status: 200 })
    : new Response("{}", { status: 404 }));
  vi.stubGlobal("fetch", fetcher);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  await act(async () => { root.render(createElement(NotebookCompanion, { session: member })); await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(host.textContent).toContain("2/3 + 1/4");
  await act(async () => { root.render(createElement(NotebookCompanion, { session: { ...member, email: "other@example.org" } })); });
  expect(host.textContent).not.toContain("2/3 + 1/4");
  await act(async () => root.unmount()); host.remove();
});

it("redeems a notebook for a paired device without an email address", async () => {
  history.replaceState(null, "", "/notebook#invite=paired-device-token");
  const fetcher = vi.fn(async () => new Response(JSON.stringify(exercise), { status: 200 }));
  vi.stubGlobal("fetch", fetcher);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const paired = { ...member, id: "paired-ipad", email: undefined, scopes: ["client", "admin"] };
  await act(async () => { root.render(createElement(NotebookCompanion, { session: paired })); await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(host.textContent).toContain("2/3 + 1/4");
  expect(fetcher).toHaveBeenCalledOnce();
  await act(async () => root.unmount()); host.remove();
});

it("opens another exercise without overwriting the first exercise draft", async () => {
  const { draftKey } = await import("./drawing");
  const mathKey = draftKey("member-one", JSON.stringify(["bot", "math", "m1"]));
  localStorage.setItem(mathKey, JSON.stringify([[{ x: 12, y: 13 }]]));
  history.replaceState(null, "", "/notebook#invite=latin-exercise-token");
  const latin = { ...exercise, id: "latin-session", exercise: { ...exercise.exercise, threadId: "latin", messageId: "l1", label: "Latin", preview: "amare" } };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(latin), { status: 200 })));
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  await act(async () => { root.render(createElement(NotebookCompanion, { session: member })); await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(host.textContent).toContain("amare");
  expect(host.querySelectorAll("circle")).toHaveLength(0);
  expect(localStorage.getItem(mathKey)).toBe(JSON.stringify([[{ x: 12, y: 13 }]]));
  await act(async () => root.unmount()); host.remove();
});

it("switches invitations in the same tab and does not replay a consumed invitation", async () => {
  history.replaceState(null, "", "/notebook#invite=first-tab-invitation");
  const latin = { ...exercise, id: "latin-session", exercise: { ...exercise.exercise, threadId: "latin", messageId: "l1", label: "Latin", preview: "amare" } };
  let firstUses = 0;
  let finishLatin: (response: Response) => void = () => {};
  const fetcher = vi.fn((_url: string, init?: RequestInit) => {
    if (_url !== "/api/notebook/sessions/redeem") return Promise.resolve(new Response(JSON.stringify(_url.includes("latin-session") ? latin : exercise), { status: 200 }));
    const invitation = JSON.parse(String(init?.body)).invitation;
    if (invitation === "first-tab-invitation") return Promise.resolve(firstUses++ === 0 ? new Response(JSON.stringify(exercise), { status: 200 }) : new Response("{}", { status: 404 }));
    return new Promise<Response>((resolve) => { finishLatin = resolve; });
  });
  vi.stubGlobal("fetch", fetcher);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  await act(async () => { root.render(createElement(NotebookCompanion, { session: member })); await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(host.textContent).toContain("2/3 + 1/4");
  await act(async () => { history.replaceState(null, "", "/notebook#invite=second-tab-invitation"); window.dispatchEvent(new HashChangeEvent("hashchange", { newURL: location.href })); });
  expect(host.textContent).not.toContain("2/3 + 1/4");
  await act(async () => { finishLatin(new Response(JSON.stringify(latin), { status: 200 })); await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(host.textContent).toContain("amare");
  await act(async () => { history.replaceState(null, "", "/notebook#invite=first-tab-invitation"); window.dispatchEvent(new HashChangeEvent("hashchange", { newURL: location.href })); await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(host.textContent).not.toContain("amare");
  expect(host.textContent).toContain("expired");
  expect(firstUses).toBe(2);
  await act(async () => root.unmount()); host.remove();
});

it("keeps the newer notebook when an older invitation finishes late", async () => {
  history.replaceState(null, "", "/notebook#invite=slow-invitation");
  const latin = { ...exercise, id: "latin-session", exercise: { ...exercise.exercise, threadId: "latin", messageId: "l1", label: "Latin", preview: "amare" } };
  let finishSlow: (response: Response) => void = () => {};
  const fetcher = vi.fn((_url: string, init?: RequestInit) => {
    if (_url !== "/api/notebook/sessions/redeem") return Promise.resolve(new Response(JSON.stringify(latin), { status: 200 }));
    return JSON.parse(String(init?.body)).invitation === "slow-invitation"
      ? new Promise<Response>((resolve) => { finishSlow = resolve; })
      : Promise.resolve(new Response(JSON.stringify(latin), { status: 200 }));
  });
  vi.stubGlobal("fetch", fetcher);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  await act(async () => { root.render(createElement(NotebookCompanion, { session: member })); });
  await act(async () => { history.replaceState(null, "", "/notebook#invite=new-invitation"); window.dispatchEvent(new HashChangeEvent("hashchange", { newURL: location.href })); await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(host.textContent).toContain("amare");
  expect(sessionStorage.getItem("omb.notebook.session")).toBe("latin-session");
  await act(async () => { finishSlow(new Response(JSON.stringify(exercise), { status: 200 })); await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(host.textContent).toContain("amare");
  expect(sessionStorage.getItem("omb.notebook.session")).toBe("latin-session");
  await act(async () => root.unmount()); host.remove();
});
