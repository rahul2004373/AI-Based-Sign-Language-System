import { Hand } from "lucide-react";

import { APP_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";

export function BrandMark({
  className,
  showName = true,
}: {
  className?: string;
  showName?: boolean;
}) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <Hand className="size-4" aria-hidden />
      </div>
      {showName ? (
        <span className="text-sm font-semibold tracking-tight">{APP_NAME}</span>
      ) : null}
    </div>
  );
}
