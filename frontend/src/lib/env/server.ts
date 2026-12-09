import "server-only";

import { z } from "zod";

/**
 * Server-only environment.
 *
 * Validation is intentionally lazy (on first use) so `next build` succeeds
 * with placeholder values while a missing configuration produces a clear,
 * actionable error at runtime instead of a stack trace.
 */
const serverEnvSchema = z.object({
  SUPABASE_SERVICE_ROLE_KEY: z
    .string()
    .min(1, "SUPABASE_SERVICE_ROLE_KEY is required for storage management"),
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required (Supabase pooler connection string)"),
  PIPELINE_MOCK_STAGE_SECONDS: z.coerce.number().positive().default(4),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cached: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (cached) return cached;

  const parsed = serverEnvSchema.safeParse({
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    DATABASE_URL: process.env.DATABASE_URL,
    PIPELINE_MOCK_STAGE_SECONDS: process.env.PIPELINE_MOCK_STAGE_SECONDS,
  });

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `- ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");

    throw new Error(
      `Missing server configuration:\n${details}\n\n` +
        "See docs/SUPABASE_SETUP.md for the required values.",
    );
  }

  cached = parsed.data;
  return cached;
}
