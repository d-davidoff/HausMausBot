// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { NotebookInvitationDialog } from "./NotebookInvitationDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("@/hooks/use-modal-dialog", () => ({ useModalDialog: () => {} }));
vi.mock("qrcode.react", () => ({ QRCodeSVG: ({ value }: { value: string }) => createElement("svg", { "data-value": value }) }));
afterEach(() => vi.unstubAllGlobals());

it("binds the selected message and puts the invitation in the link fragment", async () => {
  const fetcher = vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST"
    ? new Response(JSON.stringify({ sessionId: "id", invitation: "secret", expiresAt: Date.now() + 300000 }), { status: 200 })
    : new Response("{}", { status: 404 }));
  vi.stubGlobal("fetch", fetcher);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  await act(async () => { root.render(createElement(NotebookInvitationDialog, { botId: "bot", threadId: "math", messageId: "m1", onClose: () => {} })); await new Promise((resolve) => setTimeout(resolve, 0)); });
  const request = fetcher.mock.calls.find(([, init]) => init?.method === "POST")!;
  expect(JSON.parse(String(request[1]?.body))).toEqual({ botId: "bot", threadId: "math", messageId: "m1" });
  expect(document.body.textContent).toContain("Waiting for the iPad");
  const link = new URL(document.body.querySelector("svg")!.getAttribute("data-value")!);
  expect(link.pathname).toBe("/notebook");
  expect(link.search).toBe("");
  expect(link.hash).toBe("#invite=secret");
  expect(document.body.textContent).toContain("Copy link");
  await act(async () => root.unmount()); host.remove();
});
