import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import type { User as SupabaseUser } from "@supabase/supabase-js";

import { prisma } from "@/lib/db/prisma";
import { createClient } from "@/lib/supabase/server";

export type SessionUser = {
  id: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
};

function readMetadata(user: SupabaseUser) {
  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;

  const fullName =
    typeof metadata.full_name === "string" && metadata.full_name.trim()
      ? metadata.full_name.trim()
      : typeof metadata.name === "string" && metadata.name.trim()
        ? metadata.name.trim()
        : null;

  const avatarUrl =
    typeof metadata.avatar_url === "string"
      ? metadata.avatar_url
      : typeof metadata.picture === "string"
        ? metadata.picture
        : null;

  return { fullName, avatarUrl };
}

export function mapSupabaseUser(user: SupabaseUser): SessionUser {
  const { fullName, avatarUrl } = readMetadata(user);

  return {
    id: user.id,
    email: user.email ?? "",
    fullName,
    avatarUrl,
  };
}

/**
 * Returns the signed-in user, or null. Deduplicated per request with React
 * `cache` so pages and layouts do not verify the session repeatedly.
 */
export const getOptionalUser = cache(
  async (): Promise<SessionUser | null> => {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();

    if (error || !data.user) return null;

    return mapSupabaseUser(data.user);
  },
);

/**
 * Mirror the Supabase auth user into the `public.users` table.
 *
 * Idempotent: safe to call on every authenticated request. The SQL trigger in
 * `supabase/sql/003_users_sync.sql` does the same thing at the database level;
 * this keeps the app working even if the trigger is not installed yet.
 */
export async function ensureUserRecord(user: SessionUser) {
  const email =
    user.email || `user-${user.id.slice(0, 8)}@users.noreply.local`;

  return prisma.user.upsert({
    where: { id: user.id },
    create: {
      id: user.id,
      email,
      fullName: user.fullName,
    },
    update: {
      email,
      fullName: user.fullName,
    },
  });
}

/**
 * Requires a signed-in user. Server Actions and pages must call this instead
 * of trusting `proxy.ts`, which only handles redirects.
 */
export async function requireUser(): Promise<SessionUser> {
  const user = await getOptionalUser();

  if (!user) {
    redirect("/login");
  }

  return user;
}
