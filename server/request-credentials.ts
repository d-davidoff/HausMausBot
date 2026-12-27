import { timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";

export function parseCookies(header: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (!header) return out;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const name = part.slice(0, eq).trim();
    if (!name) continue;
    out.set(name, part.slice(eq + 1).trim());
  }
  return out;
}

// Platform credentials must never inherit the local app's ambient owner authority.
export const platformBearer = (token?: string) => !!token && /^om(?:p|s|w|mon)_/.test(token);

/** `GET /api/license` carrying a licence-state proof (license-source.ts licenseStateProof): passed on to the route, which
 * checks the proof. Without the header, or with anything but a digest in it, the request is a bot shell's like any other. */
export function connectorLicenseRead(method: string, path: string, proof: string | undefined): boolean {
  return method.toUpperCase() === "GET" && path === "/api/license" && typeof proof === "string" && /^[0-9a-f]{64}$/.test(proof.trim());
}

export function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** The companion's own id for the phone that authenticated, never one the phone chose. */
export function companionDeviceId(headers: IncomingHttpHeaders | undefined): string | undefined {
  const device = headerValue(headers?.["x-openmausbot-companion-device"]);
  return device !== undefined && /^[\w-]{1,128}$/.test(device) ? device : undefined;
}

export function secureTokenMatch(actual: string | undefined, expected: string): boolean {
  if (!actual || !expected) return false;
  const left = Buffer.from(actual);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}
