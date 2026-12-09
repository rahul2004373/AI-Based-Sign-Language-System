"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { z } from "zod";

import {
  fail,
  GENERIC_ERROR,
  ok,
  type ActionResult,
} from "@/lib/action-result";
import {
  ensureUserRecord,
  getOptionalUser,
  mapSupabaseUser,
  type SessionUser,
} from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { clientEnv } from "@/lib/env/client";
import { createClient } from "@/lib/supabase/server";
import { firstZodError } from "@/lib/validation";

const emailSchema = z
  .string()
  .trim()
  .min(1, "Email is required.")
  .email("Enter a valid email address.");

const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .max(72, "Password must be 72 characters or fewer.");

const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required."),
});

const signUpSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Tell us your name.")
    .max(120, "Name must be 120 characters or fewer."),
  email: emailSchema,
  password: passwordSchema,
});

const profileSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters.")
    .max(120, "Name must be 120 characters or fewer."),
});

/** Only allow same-origin, absolute paths as post-login destinations. */
function safeNextPath(next: string | undefined, fallback = "/upload") {
  if (!next || !next.startsWith("/") || next.startsWith("//")) {
    return fallback;
  }
  return next;
}

function getRequestOrigin(requestHeaders: Headers) {
  return (
    requestHeaders.get("origin") ??
    clientEnv.NEXT_PUBLIC_APP_URL ??
    "http://localhost:3000"
  );
}

function mapAuthError(message: string): string {
  const normalized = message.toLowerCase();

  if (normalized.includes("invalid login credentials")) {
    return "Incorrect email or password.";
  }
  if (normalized.includes("email not confirmed")) {
    return "Please confirm your email address before signing in.";
  }
  if (normalized.includes("already registered")) {
    return "An account with this email already exists. Try signing in.";
  }
  if (normalized.includes("weak password")) {
    return "That password is too weak. Use at least 8 characters.";
  }
  if (normalized.includes("rate limit")) {
    return "Too many attempts. Please wait a minute and try again.";
  }

  return message;
}

async function syncUser(user: SessionUser) {
  try {
    await ensureUserRecord(user);
  } catch (error) {
    // A missing migration / DB outage should not block sign-in; pages will
    // surface the configuration error with a clearer message.
    console.error("[auth] Failed to sync user record:", error);
  }
}

export async function signInAction(input: {
  email: string;
  password: string;
  next?: string;
}): Promise<ActionResult<{ redirectTo: string }>> {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) return fail(firstZodError(parsed.error));

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error || !data.user) {
    return fail(mapAuthError(error?.message ?? "Could not sign you in."));
  }

  await syncUser(mapSupabaseUser(data.user));
  revalidatePath("/", "layout");

  return ok({ redirectTo: safeNextPath(input.next) });
}

export async function signUpAction(input: {
  fullName: string;
  email: string;
  password: string;
}): Promise<
  ActionResult<{ redirectTo: string; requiresEmailConfirmation: boolean }>
> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) return fail(firstZodError(parsed.error));

  const requestHeaders = await headers();
  const origin = getRequestOrigin(requestHeaders);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.fullName },
      emailRedirectTo: `${origin}/auth/callback?next=/upload`,
    },
  });

  if (error) {
    return fail(mapAuthError(error.message));
  }

  revalidatePath("/", "layout");

  // Email confirmation disabled -> a session comes back and we can go straight
  // to the upload page. Otherwise the user must confirm first.
  if (data.session && data.user) {
    await syncUser(mapSupabaseUser(data.user));
    return ok({ redirectTo: "/upload", requiresEmailConfirmation: false });
  }

  return ok({ redirectTo: "/login", requiresEmailConfirmation: true });
}

export async function signOutAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/login");
}

export async function updateProfileAction(input: {
  fullName: string;
}): Promise<ActionResult<{ fullName: string }>> {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return fail(firstZodError(parsed.error));

  const user = await getOptionalUser();
  if (!user) return fail("Your session expired. Please sign in again.");

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({
    data: { full_name: parsed.data.fullName },
  });

  if (error) return fail(mapAuthError(error.message));

  // Upsert instead of update: the row may not exist yet if the DB trigger has
  // not been installed and this is the user's first profile edit.
  const email =
    user.email || `user-${user.id.slice(0, 8)}@users.noreply.local`;

  await prisma.user.upsert({
    where: { id: user.id },
    create: {
      id: user.id,
      email,
      fullName: parsed.data.fullName,
    },
    update: { email, fullName: parsed.data.fullName },
  });

  revalidatePath("/profile");
  revalidatePath("/dashboard");

  return ok({ fullName: parsed.data.fullName });
}

export async function requestPasswordResetAction(input: {
  email: string;
}): Promise<ActionResult<undefined>> {
  const parsed = z.object({ email: emailSchema }).safeParse(input);
  if (!parsed.success) return fail(firstZodError(parsed.error));

  const requestHeaders = await headers();
  const origin = getRequestOrigin(requestHeaders);

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(
    parsed.data.email,
    { redirectTo: `${origin}/auth/callback?next=/reset-password` },
  );

  if (error) {
    console.error("[auth] resetPasswordForEmail failed:", error.message);
  }

  // Always report success so the form cannot be used to enumerate accounts.
  return ok(undefined);
}

export async function updatePasswordAction(input: {
  password: string;
}): Promise<ActionResult<undefined>> {
  const parsed = z
    .object({ password: passwordSchema })
    .safeParse(input);

  if (!parsed.success) return fail(firstZodError(parsed.error));

  const user = await getOptionalUser();
  if (!user) {
    return fail("Your reset link has expired. Request a new one.");
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });

  if (error) {
    return fail(error.message || GENERIC_ERROR);
  }

  return ok(undefined);
}
