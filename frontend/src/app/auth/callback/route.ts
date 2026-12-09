import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";

import { ensureUserRecord, mapSupabaseUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/**
 * OAuth / email-link callback.
 *
 * Handles both shapes Supabase can send:
 * - `?code=...`       (PKCE: OAuth sign-in, password recovery)
 * - `?token_hash=...` (email templates that use {{ .TokenHash }})
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);

  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const errorDescription = searchParams.get("error_description");

  const nextParam = searchParams.get("next");
  const next =
    nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//")
      ? nextParam
      : "/upload";

  if (errorDescription) {
    return NextResponse.redirect(
      new URL(`/login?error=${encodeURIComponent(errorDescription)}`, origin),
    );
  }

  if (!code && !(tokenHash && type)) {
    return NextResponse.redirect(
      new URL(
        "/login?error=This%20link%20is%20missing%20its%20verification%20code.",
        origin,
      ),
    );
  }

  const supabase = await createClient();

  const { error } = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : await supabase.auth.verifyOtp({ token_hash: tokenHash!, type: type! });

  if (error) {
    return NextResponse.redirect(
      new URL(
        `/login?error=${encodeURIComponent(error.message)}`,
        origin,
      ),
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    try {
      await ensureUserRecord(mapSupabaseUser(user));
    } catch (syncError) {
      console.error("[auth] Failed to sync user record:", syncError);
    }
  }

  return NextResponse.redirect(new URL(next, origin));
}
