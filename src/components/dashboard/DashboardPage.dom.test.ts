// @vitest-environment happy-dom
import { act, createElement, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { DashboardShell } from "./DashboardPage";
import type { DashboardWidgetVisibility } from "../../../shared/wire";
import type { DashboardWidget, DashboardWidgetProps, WidgetSetup } from "./widget";

vi.mock("./clock/DateTimeDisplay", () => ({ DateTimeDisplay: () => createElement("p", null, "Clock widget") }));
vi.mock("./PhotoFramePlugin", () => ({
  DashboardPhotoBackground: () => createElement("p", null, "Photo background"),
  PhotoFrameConfiguration: () => createElement("p", null, "Photo frame settings"),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
afterEach(async () => { if (root) await act(async () => root.unmount()); document.body.innerHTML = ""; });

async function fixture(initial: WidgetSetup[], botId?: string, saved?: DashboardWidgetVisibility) {
  let mounts = 0;
  const reports: Array<(status: WidgetSetup) => void> = [];
  const registry: DashboardWidget[] = initial.map((status, index) => ({
    id: String(index), slot: (["agenda", "countdown", "tasks"] as const)[index]!, Component: function Widget({ view, onSetupChange }: DashboardWidgetProps) {
      useEffect(() => { mounts++; reports[index] = onSetupChange!; onSetupChange!(status); }, [onSetupChange]);
      return createElement("p", null, `${index}: ${view}`);
    },
  }));
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  function DashboardFixture() {
    const [visibility, setVisibility] = useState(saved);
    return createElement(DashboardShell, {
      registry,
      botId,
      visibility,
      onVisibilityChange: (widget, visible) => setVisibility((current) => ({ ...current, [widget]: visible })),
    });
  }
  await act(async () => root.render(createElement(DashboardFixture)));
  const configure = () => container.querySelector<HTMLButtonElement>('[aria-label="Configure dashboard"]');
  const view = () => container.querySelector("[data-dashboard-view]")?.getAttribute("data-dashboard-view");
  return { container, configure, view, reports, mounts: () => mounts };
}
it("opens configuration when every configurable widget needs setup", async () => {
  const { configure, view, container } = await fixture(["needs-setup", "needs-setup", "needs-setup"]);
  expect(view()).toBe("configuration");
  expect(configure()).toBeNull();
  expect(container.querySelector('nav [aria-current="page"]')?.textContent).toBe("Agenda");
  expect(container.querySelector("nav")?.textContent).not.toContain("Connected apps");
});

it("hides each widget independently while keeping its settings accessible", async () => {
  const { configure, container } = await fixture(["ready", "ready", "ready"], "family");
  const button = (label: string) => [...container.querySelectorAll("button")].find((item) => item.textContent?.trim() === label)!;
  const toggle = (label: string) => container.querySelector<HTMLButtonElement>(`[role="switch"][aria-label="${label}"]`)!;
  for (const [section, label, content] of [
    ["Agenda", "Show agenda", "0: presentation"],
    ["Countdowns", "Show countdowns", "1: presentation"],
    ["Tasks", "Show tasks", "2: presentation"],
    ["Photo frame", "Show photo frame", "Photo background"],
    ["Clock", "Show clock", "Clock widget"],
  ]) {
    expect(container.textContent).toContain(content!);
    await act(async () => configure()!.click());
    await act(async () => button(section!).click());
    expect(toggle(label!).getAttribute("aria-checked")).toBe("true");
    await act(async () => toggle(label!).click());
    expect(toggle(label!).getAttribute("aria-checked")).toBe("false");
    if (section === "Photo frame") expect(container.textContent).toContain("Photo frame settings");
    await act(async () => button("Done").click());
    expect(container.textContent).not.toContain(content!);
  }
  await act(async () => configure()!.click());
  await act(async () => button("Agenda").click());
  await act(async () => toggle("Show agenda").click());
  await act(async () => button("Done").click());
  expect(container.textContent).toContain("0: presentation");
  expect(container.textContent).not.toContain("Photo background");
});

it("opens presentation with the saved visibility when all widgets are hidden", async () => {
  const { view, configure, mounts, container } = await fixture(["checking", "checking", "checking"], "family", {
    agenda: false, countdown: false, tasks: false, clock: false, photos: false,
  });
  expect(view()).toBe("presentation");
  expect(mounts()).toBe(0);
  expect(container.textContent).not.toContain("Photo background");
  expect(configure()).not.toBeNull();
});
it.each(["needs-setup", "unavailable", "checking"] as WidgetSetup[])("opens presentation for ready-but-empty widgets alongside %s", async (status) => {
  const { configure, view } = await fixture(["ready", status]);
  expect(view()).toBe("presentation");
  expect(configure()?.textContent).toBe("");
});
it("switches settings sections and returns focus to the dashboard gear without remounting widgets", async () => {
  const { configure, view, container, reports, mounts } = await fixture(["checking", "checking"]);
  await act(async () => configure()!.click());
  const done = [...container.querySelectorAll("button")].find((button) => button.textContent === "Done")!;
  expect(document.activeElement).toBe(done);
  const countdowns = [...container.querySelectorAll<HTMLButtonElement>("nav button")].find((button) => button.textContent === "Countdowns")!;
  await act(async () => countdowns.click());
  await act(async () => { reports[0]!("ready"); reports[1]!("unavailable"); });
  expect(view()).toBe("configuration");
  expect(countdowns.getAttribute("aria-current")).toBe("page");
  const widgets = [...container.querySelectorAll("p")].filter((item) => item.textContent?.endsWith(": configuration"));
  expect(widgets[0]?.parentElement?.classList.contains("hidden")).toBe(true);
  expect(widgets[1]?.parentElement?.classList.contains("hidden")).toBe(false);
  expect(mounts()).toBe(2);
  await act(async () => done.click());
  await act(async () => reports[0]!("needs-setup"));
  expect(view()).toBe("presentation");
  expect(document.activeElement).toBe(configure());
  expect(mounts()).toBe(2);
});
it("shows configuration on lookup failures and recomputes entry after a fresh visit", async () => {
  const { view } = await fixture(["unavailable", "needs-setup"]);
  expect(view()).toBe("configuration");
  await act(async () => root.unmount());
  const next = await fixture(["ready", "ready"]);
  expect(next.view()).toBe("presentation");
});
