// Tracker adapter factory: selects github, linear, or local based on FACTORY_TRACKER or config.json.

import { createGitHubTracker } from "./github.mjs";
import { createLinearTracker } from "./linear.mjs";
import { createLocalTracker } from "./local.mjs";

export function resolveTrackerType(config) {
  return process.env.FACTORY_TRACKER || config.tracker?.type || "github";
}

export function createTracker(ctx) {
  const type = resolveTrackerType(ctx.config);
  if (type === "github") return createGitHubTracker(ctx);
  if (type === "linear") return createLinearTracker(ctx);
  if (type === "local") return createLocalTracker(ctx);
  throw new Error(`unknown tracker type ${JSON.stringify(type)} (expected github, linear, or local)`);
}
