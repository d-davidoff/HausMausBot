/** Accepts an IANA zone the runtime knows, or UTC. Offsets and abbreviations are excluded. */
export function knownTimeZone(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 64 || (value !== "UTC" && !/^[A-Za-z][\w+-]*(\/[\w+-]+){1,2}$/.test(value))) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return value;
  } catch {
    return null;
  }
}
