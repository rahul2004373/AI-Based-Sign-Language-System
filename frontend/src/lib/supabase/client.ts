"use client";

import { createBrowserClient } from "@supabase/ssr";

import { clientEnv } from "@/lib/env/client";

/**
 * Supabase client for Client Components.
 *
 * Sessions are stored in cookies (via @supabase/ssr) so the server can read
 * them too. A new client is created per call — createBrowserClient already
 * reuses the underlying instance.
 */
export function createClient() {
  return createBrowserClient(
    clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    clientEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}
