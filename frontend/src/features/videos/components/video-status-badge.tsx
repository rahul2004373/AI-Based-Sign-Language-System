import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { UploadStageStatus, VideoStatus } from "@/generated/prisma/enums";

const VIDEO_BADGE_STYLES: Record<
  VideoStatus,
  { label: string; className: string; dotClassName?: string }
> = {
  UPLOADED: {
    label: "Uploaded",
    className: "border-border bg-muted text-muted-foreground",
  },
  PROCESSING: {
    label: "Processing",
    className:
      "border-blue-500/25 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    dotClassName: "bg-blue-500 animate-pulse",
  },
  COMPLETED: {
    label: "Completed",
    className:
      "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  FAILED: {
    label: "Failed",
    className:
      "border-destructive/25 bg-destructive/10 text-destructive",
  },
};

export function VideoStatusBadge({
  status,
  className,
}: {
  status: VideoStatus;
  className?: string;
}) {
  const style = VIDEO_BADGE_STYLES[status];

  return (
    <Badge
      variant="outline"
      className={cn("gap-1.5 font-normal", style.className, className)}
    >
      <span
        aria-hidden
        className={cn("size-1.5 rounded-full bg-current", style.dotClassName)}
      />
      {style.label}
    </Badge>
  );
}

const STAGE_LABELS: Record<UploadStageStatus, string> = {
  PENDING: "Pending",
  RUNNING: "Running",
  COMPLETED: "Done",
  FAILED: "Failed",
};

const STAGE_CLASSES: Record<UploadStageStatus, string> = {
  PENDING: "border-border bg-muted/60 text-muted-foreground",
  RUNNING:
    "border-blue-500/25 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  COMPLETED:
    "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  FAILED: "border-destructive/25 bg-destructive/10 text-destructive",
};

export function StageStatusBadge({ status }: { status: UploadStageStatus }) {
  return (
    <span
      className={cn(
        "rounded-full border px-2 py-0.5 text-[11px] font-medium",
        STAGE_CLASSES[status],
      )}
    >
      {STAGE_LABELS[status]}
    </span>
  );
}
