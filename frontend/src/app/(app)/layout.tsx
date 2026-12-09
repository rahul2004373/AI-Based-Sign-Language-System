import type { ReactNode } from "react";
import { connection } from "next/server";

import { AppSidebar } from "@/components/app/app-sidebar";
import { SiteHeader } from "@/components/app/site-header";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { requireUser } from "@/lib/auth";

// Auth-gated shell: there is no useful static shell to ship before the session
// is known, so this segment is allowed to render per-request (Next 16
// `instant` route config, required with cacheComponents enabled).
export const instant = false;

export default async function AppLayout({
  children,
}: {
  children: ReactNode;
}) {
  // Stop prerendering before the session is read. Supabase's `getUser()` reads
  // the clock internally (token expiry), which otherwise trips Next 16's
  // "unstable value Date.now() while prerendering" error.
  await connection();

  const user = await requireUser();

  return (
    <SidebarProvider>
      <AppSidebar user={user} />
      <SidebarInset>
        <SiteHeader />
        <div className="flex flex-1 flex-col gap-6 p-4 md:p-6">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  );
}
