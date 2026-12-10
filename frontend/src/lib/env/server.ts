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
  SUPABASE_AUDIO_BUCKET: z.string().min(1).default("user-audio"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cached: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (cached) return cached;

  const parsed = serverEnvSchema.safeParse({
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    DATABASE_URL: process.env.DATABASE_URL,
    SUPABASE_AUDIO_BUCKET: process.env.SUPABASE_AUDIO_BUCKET,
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

/**
 * FastAPI worker configuration.
 *
 * Kept separate from `getServerEnv` so build-time modules (Prisma, Supabase
 * admin) do not require a worker URL to be configured.
 */
const backendEnvSchema = z.object({
  FASTAPI_BASE_URL: z
    .string()
    .url("FASTAPI_BASE_URL must be a valid URL (e.g. https://worker.onrender.com)"),
  FASTAPI_REQUEST_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(120_000)
    .default(30_000),
});

export type BackendEnv = z.infer<typeof backendEnvSchema>;

let cachedBackend: BackendEnv | null = null;

export function getBackendEnv(): BackendEnv {
  if (cachedBackend) return cachedBackend;

  const parsed = backendEnvSchema.safeParse({
    FASTAPI_BASE_URL: process.env.FASTAPI_BASE_URL,
    FASTAPI_REQUEST_TIMEOUT_MS: process.env.FASTAPI_REQUEST_TIMEOUT_MS,
  });

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `- ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");

    throw new Error(
      `Missing FastAPI worker configuration:\n${details}\n\n` +
        "Set FASTAPI_BASE_URL in .env.local (see docs/PIPELINE.md).",
    );
  }

  cachedBackend = parsed.data;
  return cachedBackend;
}
