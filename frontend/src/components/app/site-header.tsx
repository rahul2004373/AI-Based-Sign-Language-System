"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";

import { ThemeToggle } from "./theme-toggle";

const ROUTE_LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  upload: "Upload Video",
  library: "My Library",
  dictionary: "Data Dictionary",
  profile: "Profile",
};

function buildTrail(pathname: string) {
  const segments = pathname.split("/").filter(Boolean);

  if (segments.length === 0) {
    return [{ label: "Dashboard", href: "/dashboard" }];
  }

  const trail = segments.map((segment, index) => {
    const isLast = index === segments.length - 1;
    const isVideoId = segments[0] === "library" && index === 1;

    return {
      label: isVideoId
        ? "Video details"
        : (ROUTE_LABELS[segment] ?? segment.replace(/-/g, " ")),
      href: isLast ? undefined : `/${segments.slice(0, index + 1).join("/")}`,
    };
  });

  return trail;
}

export function SiteHeader() {
  const pathname = usePathname();
  const trail = buildTrail(pathname);

  return (
    <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/60 md:px-4">
      <SidebarTrigger className="-ml-1" />
      <Separator
        orientation="vertical"
        className="mr-1 data-[orientation=vertical]:h-4"
      />

      <Breadcrumb>
        <BreadcrumbList>
          {trail.map((crumb, index) => {
            const isLast = index === trail.length - 1;

            return (
              <span key={`${crumb.label}-${index}`} className="contents">
                <BreadcrumbItem
                  className={index === 0 ? undefined : "hidden md:block"}
                >
                  {isLast || !crumb.href ? (
                    <BreadcrumbPage className="capitalize">
                      {crumb.label}
                    </BreadcrumbPage>
                  ) : (
                    <BreadcrumbLink asChild>
                      <Link href={crumb.href}>{crumb.label}</Link>
                    </BreadcrumbLink>
                  )}
                </BreadcrumbItem>
                {!isLast ? (
                  <BreadcrumbSeparator className="hidden md:block" />
                ) : null}
              </span>
            );
          })}
        </BreadcrumbList>
      </Breadcrumb>

      <div className="ml-auto flex items-center gap-1">
        <ThemeToggle />
      </div>
    </header>
  );
}
