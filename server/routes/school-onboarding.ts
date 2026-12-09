import { z } from "zod";
import { ownerOrAdmin } from "../request-auth.ts";
import type { SchoolOnboardingHost } from "../host/school-onboarding.ts";
import { PASS, type RouteHandler } from "./table.ts";

const startBodySchema = z.object({
  threadId: z.string().min(1).max(120).optional(),
  mode: z.enum(["setup", "manage"]).optional(),
}).strict();

export function createSchoolOnboardingRoutes(host: SchoolOnboardingHost): RouteHandler {
  return async ({ method, path, req, res, auth, json, readBody }) => {
    if (path !== "/api/school-onboarding" && !path.startsWith("/api/school-onboarding/")) return PASS;

    if (!host.ownerOrAdmin(auth) || !ownerOrAdmin(auth)) {
      return json(res, 403, { error: "Only an owner or admin can manage school setup." });
    }
    if (!host.enabled()) {
      return json(res, 404, { error: "Not found" });
    }

    if (method === "GET" && path === "/api/school-onboarding") {
      return json(res, 200, await host.statusView(auth));
    }

    if (method === "POST" && path === "/api/school-onboarding/start") {
      let raw: unknown;
      try {
        raw = await readBody(req);
      } catch {
        return json(res, 400, { error: "Invalid request body" });
      }
      const parsed = startBodySchema.safeParse(raw ?? {});
      if (!parsed.success) return json(res, 400, { error: "Invalid school setup request." });
      const started = await host.start({ ...parsed.data, auth });
      if (!started.ok) return json(res, started.status, { error: started.error });
      return json(res, 200, { ok: true, message: started.message, state: started.state });
    }

    return json(res, 404, { error: "Not found" });
  };
}
