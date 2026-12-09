import { redirect } from "next/navigation";

/**
 * The app has no marketing page yet: send everyone to sign in. Signed-in users
 * are immediately bounced to `/upload` by `proxy.ts` (which redirects away
 * from `/login`).
 */
export default function HomePage() {
  redirect("/login");
}
