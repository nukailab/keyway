import { z } from "zod";

const heading = z.string().trim().min(1).max(100);
export const guideContent = z
  .string()
  .max(96_000)
  .transform((raw, ctx): unknown => {
    try {
      return JSON.parse(raw);
    } catch {
      ctx.addIssue({ code: "custom", message: "Invalid guide JSON" });
      return z.NEVER;
    }
  })
  .pipe(
    z
      .array(
        z.strictObject({
          slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
          title: heading,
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
          sections: z
            .array(z.strictObject({ title: heading, body: z.string().trim().min(1).max(8000) }))
            .min(1)
            .max(32),
        }),
      )
      .max(64)
      .refine(
        (items) => new Set(items.map((item) => item.slug)).size === items.length,
        "Duplicate guide slug",
      ),
  );
