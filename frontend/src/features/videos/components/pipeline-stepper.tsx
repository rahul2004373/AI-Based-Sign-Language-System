import { CircleCheck, CircleX, Loader2, Circle, Radio } from "lucide-react";

import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/format";
import { PIPELINE_STAGES } from "@/features/videos/lib/stages";
import type { VideoDTO, VideoStageDTO } from "@/features/videos/lib/types";
import type { UploadStageKey } from "@/generated/prisma/enums";
import {
  StageStatusBadge,
  VideoStatusBadge,
} from "@/features/videos/components/video-status-badge";

const DESCRIPTIONS = new Map<UploadStageKey, string>(
  PIPELINE_STAGES.map((stage) => [stage.key, stage.description]),
);

function StageIcon({ stage }: { stage: VideoStageDTO }) {
  if (stage.status === "COMPLETED") {
    return <CircleCheck className="size-5 text-emerald-500" aria-hidden />;
  }
  if (stage.status === "FAILED") {
    return <CircleX className="size-5 text-destructive" aria-hidden />;
  }
  if (stage.status === "RUNNING") {
    return <Loader2 className="size-5 animate-spin text-blue-500" aria-hidden />;
  }
  return <Circle className="size-5 text-muted-foreground/50" aria-hidden />;
}

function stageProgress(stage: VideoStageDTO) {
  if (stage.status === "COMPLETED") return 100;
  if (stage.status === "PENDING") return 0;
  return stage.progress;
}

/**
 * Presentational pipeline display. Polling lives in `usePipelinePolling`.
 */
export function PipelineStepper({
  video,
  isLive = false,
  className,
}: {
  video: VideoDTO;
  isLive?: boolean;
  className?: string;
}) {
  const completedCount = video.stages.filter(
    (stage) => stage.status === "COMPLETED",
  ).length;

  const overallProgress =
    video.stages.length === 0
      ? 0
      : Math.round(
          video.stages.reduce(
            (total, stage) => total + stageProgress(stage),
            0,
          ) / video.stages.length,
        );

  return (
    <div className={cn("space-y-5", className)}>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <VideoStatusBadge status={video.status} />
            <span className="text-xs text-muted-foreground">
              {completedCount} of {video.stages.length} steps complete
            </span>
          </div>
          {isLive ? (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Radio className="size-3 animate-pulse text-blue-500" />
              Live
            </span>
          ) : null}
        </div>
        <Progress value={overallProgress} className="h-1.5" />
      </div>

      <ol className="space-y-0">
        {video.stages.map((stage, index) => {
          const isLast = index === video.stages.length - 1;

          return (
            <li key={stage.id} className="relative flex gap-3 pb-6 last:pb-0">
              {!isLast ? (
                <span
                  aria-hidden
                  className={cn(
                    "absolute left-[11px] top-6 h-[calc(100%-1.5rem)] w-px",
                    stage.status === "COMPLETED"
                      ? "bg-emerald-500/40"
                      : "bg-border",
                  )}
                />
              ) : null}

              <div className="relative z-10 mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-background">
                <StageIcon stage={stage} />
              </div>

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p
                    className={cn(
                      "text-sm font-medium",
                      stage.status === "PENDING" && "text-muted-foreground",
                    )}
                  >
                    <span className="mr-1.5 text-xs text-muted-foreground">
                      {stage.order}.
                    </span>
                    {stage.label}
                  </p>
                  <StageStatusBadge status={stage.status} />
                </div>

                <p className="text-xs text-muted-foreground">
                  {DESCRIPTIONS.get(stage.key) ?? ""}
                </p>

                {stage.status === "RUNNING" ? (
                  <div className="space-y-1 pt-1">
                    <Progress value={stage.progress} className="h-1" />
                    <p className="text-[11px] text-muted-foreground">
                      {stage.message ?? `${stage.progress}%`}
                    </p>
                  </div>
                ) : null}

                {(stage.status === "COMPLETED" || stage.status === "FAILED") &&
                stage.message ? (
                  <p className="text-xs text-muted-foreground">
                    {stage.message}
                  </p>
                ) : null}

                {stage.errorMessage ? (
                  <p className="text-xs text-destructive">
                    {stage.errorMessage}
                  </p>
                ) : null}

                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                  {stage.startedAt ? (
                    <span>Started {formatDateTime(stage.startedAt)}</span>
                  ) : null}
                  {stage.completedAt ? (
                    <span>Finished {formatDateTime(stage.completedAt)}</span>
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
