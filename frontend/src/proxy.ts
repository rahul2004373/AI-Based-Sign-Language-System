import { type NextRequest } from "next/server";

import {
  redirectWithCookies,
  updateSession,
} from "@/lib/supabase/session";
/**
 * Route guard. Next.js 16 renamed the `middleware` file convention to `proxy`.
 *
 * This is a UX redirect only — every Server Action and page re-checks the
 * session with Supabase before touching data.
 */
const PROTECTED_PREFIXES = [
  "/dashboard",
  "/upload",
  "/library",
  "/profile",
  "/dictionary",
];

const AUTH_PAGES = ["/login", "/signup", "/forgot-password"];

export async function proxy(request: NextRequest) {
  const { response, userId } = await updateSession(request);
  const { pathname } = request.nextUrl;

  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  if (!userId && isProtected) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set(
      "next",
      `${pathname}${request.nextUrl.search}`,
    );

    return redirectWithCookies(response, loginUrl);
  }

  if (userId && AUTH_PAGES.includes(pathname)) {
    return redirectWithCookies(
      response,
      new URL("/upload", request.url),
    );
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
