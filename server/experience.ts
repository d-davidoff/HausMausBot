import { resolveExperience, type ExperienceId } from "../shared/experience.ts";
import type { AppConfig } from "./config.ts";

export function activeExperience(cfg?: Pick<AppConfig, "features"> | null, env: NodeJS.ProcessEnv = process.env): ExperienceId {
  return resolveExperience(cfg?.features?.experience, env.OMB_EXPERIENCE);
}

export function schoolExperienceEnabled(cfg?: Pick<AppConfig, "features"> | null, env: NodeJS.ProcessEnv = process.env): boolean {
  return activeExperience(cfg, env) === "school";
}
