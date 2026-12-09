"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CircleCheck,
  CircleX,
  Loader2,
  Circle,
  Radio,
} from "lucide-react";
import { toast } from "sonner";

import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/format";
import { tickPipelineAction } from "@/features/videos/actions";
import { PIPELINE_STAGES } from "@/features/videos/lib/stages";
import type { VideoDTO, VideoStageDTO } from "@/features/videos/lib/types";
import {
  StageStatusBadge,
  VideoStatusBadge,
} from "@/features/videos/components/video-status-badge";

const POLL_INTERVAL_MS = 1200;
const MAX_TICK_FAILURES = 3;

const DESCRIPTIONS = new Map(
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

export function PipelineStepper({
  video: initialVideo,
  autoStart = true,
  className,
}: {
  video: VideoDTO;
  autoStart?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [video, setVideo] = useState(initialVideo);
  const announcedRef = useRef(false);

  const completedCount = video.stages.filter(
    (stage) => stage.status === "COMPLETED",
  ).length;

  const overallProgress = useMemo(() => {
    if (video.stages.length === 0) return 0;
    return Math.round(
      video.stages.reduce((total, stage) => total + stageProgress(stage), 0) /
        video.stages.length,
    );
  }, [video.stages]);

  useEffect(() => {
    if (!autoStart) return;
    if (video.status !== "PROCESSING" && video.status !== "UPLOADED") return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;

    const tick = async () => {
      const result = await tickPipelineAction({ videoId: video.id });
      if (cancelled) return;

      if (!result.ok) {
        failures += 1;

        if (failures >= MAX_TICK_FAILURES) {
          toast.error("Live updates paused", { description: result.error });
          return;
        }
      } else {
        failures = 0;
        setVideo(result.data);

        if (result.data.status === "COMPLETED") {
          if (!announcedRef.current) {
            announcedRef.current = true;
            toast.success("Pipeline complete", {
              description: "Your video finished processing.",
            });
            router.refresh();
          }
          return;
        }

        if (result.data.status === "FAILED") {
          toast.error("Pipeline failed", {
            description: "Check the step details for the error.",
          });
          router.refresh();
          return;
        }
      }

      timer = setTimeout(tick, POLL_INTERVAL_MS);
    };

    timer = setTimeout(tick, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [autoStart, router, video.id, video.status]);

  const isLive =
    video.status === "PROCESSING" || video.status === "UPLOADED";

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
                      {stage.progress}%
                    </p>
                  </div>
                ) : null}

                {stage.message && stage.status === "COMPLETED" ? (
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
