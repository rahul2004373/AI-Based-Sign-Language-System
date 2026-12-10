"use client";

import { RefreshCw } from "lucide-react";

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { PipelineStepper } from "@/features/videos/components/pipeline-stepper";
import { TranscriptCard } from "@/features/videos/components/transcript-card";
import { usePipelinePolling } from "@/features/videos/lib/use-pipeline-polling";
import type {
  TranscriptDTO,
  TranscriptState,
  VideoDTO,
} from "@/features/videos/lib/types";
import { cn } from "@/lib/utils";

/**
 * Owns live pipeline polling and renders the stepper, error states and the
 * transcript. Used by the upload success screen and the video detail page.
 */
export function ProcessingPanel({
  video: initialVideo,
  transcript: initialTranscript = null,
  transcriptState: initialTranscriptState = "none",
  description,
  autoStart = true,
  className,
}: {
  video: VideoDTO;
  transcript?: TranscriptDTO | null;
  transcriptState?: TranscriptState;
  description?: React.ReactNode;
  autoStart?: boolean;
  className?: string;
}) {
  const { video, transcript, transcriptState, notice, isLive, retry } =
    usePipelinePolling({
      video: initialVideo,
      transcript: initialTranscript,
      transcriptState: initialTranscriptState,
      autoStart,
    });

  const failedStage = video.stages.find(
    (stage) => stage.status === "FAILED" && stage.errorMessage,
  );

  const failureMessage =
    failedStage?.errorMessage ??
    (video.status === "FAILED"
      ? "The worker could not finish this step. Try reprocessing the video."
      : null);

  return (
    <div className={cn("space-y-6", className)}>
      <Card>
        <CardHeader>
          <CardTitle>Processing pipeline</CardTitle>
          <CardDescription>
            {description ??
              "Live status for each step. Updates arrive automatically."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <PipelineStepper video={video} isLive={isLive} />

          {failureMessage ? (
            <Alert variant="destructive">
              <AlertTitle>Pipeline failed</AlertTitle>
              <AlertDescription>{failureMessage}</AlertDescription>
            </Alert>
          ) : null}

          {notice ? (
            <Alert>
              <AlertTitle>Live updates paused</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
                <span>{notice}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={retry}
                >
                  <RefreshCw className="size-4" />
                  Retry
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      <TranscriptCard transcript={transcript} state={transcriptState} />
    </div>
  );
}
