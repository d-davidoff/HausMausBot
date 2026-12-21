// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { NotebookCanvas } from "./NotebookCanvas";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("keeps pen drafts separate between members and ignores touch", async () => {
  localStorage.clear();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const props = { memberId: "one", exerciseId: "math", title: "Math", exercise: "Example", onExport: vi.fn() };
  await act(async () => { root.render(createElement(NotebookCanvas, props)); });
  const page = host.querySelector("svg")!;
  expect(page.parentElement?.querySelector("p")?.textContent).toBe("Example");
  expect(page.parentElement?.firstElementChild?.tagName).toBe("P");
  page.setPointerCapture = () => {};
  page.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 800 }) as DOMRect;
  await act(async () => {
    page.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1, pointerType: "touch", clientX: 100, clientY: 100 }));
    page.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, pointerType: "touch", clientX: 100, clientY: 100 }));
  });
  expect(page.querySelectorAll("circle")).toHaveLength(0);
  await act(async () => {
    page.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 2, pointerType: "pen", clientX: 100, clientY: 100 }));
    page.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 2, pointerType: "pen", clientX: 100, clientY: 100 }));
  });
  expect(page.querySelectorAll("circle")).toHaveLength(1);
  await act(async () => { root.render(createElement(NotebookCanvas, { ...props, memberId: "two" })); });
  expect(host.querySelectorAll("circle")).toHaveLength(0);
  await act(async () => { root.render(createElement(NotebookCanvas, props)); });
  expect(host.querySelectorAll("circle")).toHaveLength(1);
  expect(host.querySelector("circle")?.getAttribute("cy")).toBe("200");
  await act(async () => { root.unmount(); });
  host.remove();
});

it("restores a draft, undoes drawing, clears the page, and prevents empty exports", async () => {
  localStorage.clear();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onExport = vi.fn();
  const props = { memberId: "one", exerciseId: "latin", title: "Latin", exercise: "Amare", onExport };
  await act(async () => { root.render(createElement(NotebookCanvas, props)); });
  const getButton = (label: string) => Array.from(host.querySelectorAll("button")).find((button) => button.textContent === label)!;
  expect(host.querySelector("[role=toolbar]")?.getAttribute("aria-label")).toBe("Writing tools");
  expect(host.querySelector("svg")?.getAttribute("aria-label")).toContain("Writing page");
  expect(getButton("Check my work").disabled).toBe(true);
  expect(getButton("Undo").disabled).toBe(true);

  const page = host.querySelector("svg")!;
  page.setPointerCapture = () => {};
  page.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 800 }) as DOMRect;
  const draw = async (id: number, x: number) => {
    await act(async () => {
      page.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: id, pointerType: "pen", clientX: x, clientY: 100 }));
      page.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: id, pointerType: "pen", clientX: x + 20, clientY: 120 }));
      page.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: id, pointerType: "pen", clientX: x + 20, clientY: 120 }));
    });
  };
  await draw(1, 100);
  await draw(2, 200);
  expect(host.querySelectorAll("polyline")).toHaveLength(2);
  expect(getButton("Check my work").disabled).toBe(false);
  await act(async () => { getButton("Undo").click(); });
  expect(host.querySelectorAll("polyline")).toHaveLength(1);
  await act(async () => { root.unmount(); });

  const reopened = createRoot(host);
  await act(async () => { reopened.render(createElement(NotebookCanvas, props)); });
  expect(host.querySelectorAll("polyline")).toHaveLength(1);
  await act(async () => { getButton("Clear page").click(); });
  expect(host.querySelectorAll("polyline")).toHaveLength(0);
  expect(getButton("Check my work").disabled).toBe(true);
  await act(async () => { getButton("Check my work").click(); });
  expect(onExport).not.toHaveBeenCalled();
  await act(async () => { getButton("Undo").click(); });
  expect(host.querySelectorAll("polyline")).toHaveLength(1);
  await act(async () => { reopened.unmount(); });
  host.remove();
});

it("reports unreadable saved work and does not overwrite it before discard", async () => {
  localStorage.clear();
  const { draftKey } = await import("./drawing");
  const key = draftKey("one", "math");
  localStorage.setItem(key, "invalid");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => { root.render(createElement(NotebookCanvas, { memberId: "one", exerciseId: "math", title: "Math", exercise: "Example" })); });
  expect(host.querySelector("[role=alert]")?.textContent).toContain("Could not open");
  expect(localStorage.getItem(key)).toBe("invalid");
  const discard = Array.from(host.querySelectorAll("button")).find((button) => button.textContent === "Discard unreadable page")!;
  await act(async () => { discard.click(); });
  expect(localStorage.getItem(key)).toBeNull();
  expect(host.querySelector("[role=alert]")).toBeNull();
  await act(async () => { root.unmount(); });
  host.remove();
});
