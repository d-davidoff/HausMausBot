import { expect, it } from "vitest";
import { requireNotebookImageInput } from "./notebook-image-route.ts";
import type { ImageRouteTurnHost } from "./image-route-turn.ts";

it("requires image input from the selected engine", () => {
  const selection = { instanceId: "model", model: "test" };
  const bot = { modelSelection: selection };
  const host = (images: boolean, available = true): ImageRouteTurnHost => ({
    engine: () => ({ driverKind: "claudeAgent", capabilities: { sessionModelSwitch: "unsupported", images, nativeImageInput: images }, available }),
    changing: () => false,
    refusal: () => null,
  });
  expect(() => requireNotebookImageInput(bot, {}, host(true), "ask")).not.toThrow();
  expect(() => requireNotebookImageInput(bot, {}, host(false), "ask")).toThrow(/cannot receive images/);
  expect(() => requireNotebookImageInput(bot, {}, host(true, false), "ask")).toThrow(/cannot receive images/);
});
