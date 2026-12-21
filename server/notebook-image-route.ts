import { chooseImageRoute, type ImageRouteTurnHost } from "./image-route-turn.ts";

type Bot = Parameters<typeof chooseImageRoute>[0];
type Task = Parameters<typeof chooseImageRoute>[1];
type ApprovalMode = Parameters<typeof chooseImageRoute>[4];

export function requireNotebookImageInput(bot: Bot, task: Task, host: ImageRouteTurnHost, approval: ApprovalMode): void {
  const selection = chooseImageRoute(bot, task, 1, host, approval).selection;
  const engine = host.engine(selection.instanceId);
  if (!engine || engine.available === false || !engine.capabilities.images || !engine.capabilities.nativeImageInput) {
    throw Object.assign(new Error("The selected AI cannot receive images. Choose an image-capable AI."), { status: 409, code: "image_unsupported" });
  }
}
