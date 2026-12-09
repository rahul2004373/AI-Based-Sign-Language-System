import { z } from "zod";

/**
 * Public (browser) environment.
 *
 * These values are inlined into the client bundle at build time, which is why
 * they are read with literal `process.env.NEXT_PUBLIC_*` access.
 */
const clientEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z
    .string()
    .url("NEXT_PUBLIC_SUPABASE_URL must be a valid URL (e.g. https://xyz.supabase.co)"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z
    .string()
    .min(1, "NEXT_PUBLIC_SUPABASE_ANON_KEY is required"),
  NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET: z
    .string()
    .min(1, "NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET is required")
    .default("user-videos"),
  NEXT_PUBLIC_MAX_VIDEO_SIZE_MB: z.coerce.number().int().positive().default(200),
  NEXT_PUBLIC_APP_URL: z.string().url().optional(),
});

const parsed = clientEnvSchema.safeParse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET:
    process.env.NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET,
  NEXT_PUBLIC_MAX_VIDEO_SIZE_MB: process.env.NEXT_PUBLIC_MAX_VIDEO_SIZE_MB,
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
});

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `- ${issue.path.join(".")}: ${issue.message}`)
    .join("\n");

  throw new Error(
    `Invalid public environment variables:\n${details}\n\n` +
      "Copy .env.example to .env.local and fill in your Supabase project values.",
  );
}

export const clientEnv = parsed.data;
