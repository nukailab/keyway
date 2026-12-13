import { createRoute, z } from "@hono/zod-openapi";
import { errorSchema } from "../../http/contracts.ts";
import { json, type RouteContext } from "../../http/context.ts";
import { hasAdminRole } from "../../lib/security.ts";
import { canUseLabServices } from "../admin/app-access.ts";

const guideIndex = z
  .object({
    items: z.array(
      z.object({
        slug: z.string(),
        title: z.string(),
        adminOnly: z.boolean(),
        flow: z
          .array(
            z.strictObject({
              label: z.string().trim().min(1).max(8),
              detail: z.string().trim().min(1).max(400),
            }),
          )
          .min(3)
          .max(5)
          .optional(),
        checks: z.array(z.string().trim().min(1).max(140)).min(2).max(6).optional(),
        sections: z.array(z.object({ title: z.string(), body: z.string() })),
      }),
    ),
  })
  .openapi("GuideIndex");

export function registerGuideRoutes({ app, config, authenticateRequest }: RouteContext) {
  app.openapi(
    createRoute({
      method: "get",
      path: "/api/v1/guides",
      description: "Operational guides visible to the signed-in member.",
      responses: { 200: json(guideIndex), 401: json(errorSchema), 403: json(errorSchema) },
    }),
    async (c) => {
      c.header("Cache-Control", "private, no-store");
      const auth = await authenticateRequest(c);
      if (!auth) return c.json({ error: "unauthorized" }, 401);
      if (!canUseLabServices(auth)) return c.json({ error: "forbidden" }, 403);
      const admin = hasAdminRole(auth);
      const items = (config.KEYWAY_GUIDES_JSON ?? []).filter((item) => !item.adminOnly || admin);
      return c.json({ items }, 200);
    },
  );
}
