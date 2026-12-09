import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";

import { clientEnv } from "@/lib/env/client";
import { getServerEnv } from "@/lib/env/server";

/**
 * Privileged Supabase client (service role).
 *
 * Used only for storage operations that must be trusted (signed upload URLs,
 * object metadata, deletion). It bypasses RLS, so it must never be imported
 * into client code.
 */
export function createAdminClient() {
  return createSupabaseClient(
    clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    getServerEnv().SUPABASE_SERVICE_ROLE_KEY,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    },
  );
}
