/** Supported UI and onboarding product experiences. */
export const EXPERIENCE_IDS = ["school", "default"] as const;

export type ExperienceId = (typeof EXPERIENCE_IDS)[number];

export const DEFAULT_EXPERIENCE: ExperienceId = "school";

export function normalizeExperience(value: unknown): ExperienceId | undefined {
  return value === "school" || value === "default" ? value : undefined;
}

export function resolveExperience(configured?: unknown, envValue?: unknown): ExperienceId {
  const fromEnv = typeof envValue === "string" ? normalizeExperience(envValue.trim().toLowerCase()) : undefined;
  return fromEnv ?? normalizeExperience(configured) ?? DEFAULT_EXPERIENCE;
}
