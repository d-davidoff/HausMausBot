// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "./App.tsx";
import { videos } from "./videos.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

it("catches up the timer after the device sleeps and opens the selected catalog URL", async () => {
  vi.useFakeTimers();
  const open = vi.fn().mockResolvedValue(undefined);
  window.mausbot = { open } as unknown as NonNullable<Window["mausbot"]>;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(App)));
  const button = (name: string) => [...container.querySelectorAll("button")].find((item) => item.textContent?.includes(name))!;
  await act(async () => button("2 min").click());
  await act(async () => button("Start").click());
  await act(async () => {
    vi.setSystemTime(Date.now() + 121_000);
    window.dispatchEvent(new Event("focus"));
  });
  expect(container.querySelector('[role="timer"]')?.textContent).toBe("00:00");
  expect(container.textContent).toContain("Session complete");
  await act(async () => button(videos[0]!.title).click());
  expect(open).toHaveBeenCalledWith(videos[0]!.url);
  await act(async () => root.unmount());
  delete window.mausbot;
});
