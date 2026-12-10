"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { tickPipelineAction } from "@/features/videos/actions";
import type {
  PipelineSnapshot,
  TranscriptDTO,
  TranscriptState,
  VideoDTO,
} from "@/features/videos/lib/types";

const POLL_INTERVAL_MS = 3000;
const MAX_BACKOFF_MS = 12_000;
const MAX_CONSECUTIVE_FAILURES = 5;

function isLiveStatus(status: VideoDTO["status"]) {
  return status === "PROCESSING" || status === "UPLOADED";
}

/**
 * Polls `tickPipelineAction` while the worker is busy.
 *
 * - retryable failures (cold Render instance, network) back off and keep going;
 * - auth / ownership failures stop immediately with a notice;
 * - a terminal status stops the loop and refreshes the route once.
 *
 * The parent server component should key the panel by `updatedAt` so a
 * "Reprocess" (or any server-side status change) remounts with fresh props.
 */
export function usePipelinePolling({
  video: initialVideo,
  transcript: initialTranscript = null,
  transcriptState: initialTranscriptState = "none",
  autoStart = true,
}: {
  video: VideoDTO;
  transcript?: TranscriptDTO | null;
  transcriptState?: TranscriptState;
  autoStart?: boolean;
}) {
  const router = useRouter();

  const [video, setVideo] = useState(initialVideo);
  const [transcript, setTranscript] = useState(initialTranscript);
  const [transcriptState, setTranscriptState] =
    useState<TranscriptState>(initialTranscriptState);
  const [notice, setNotice] = useState<string | null>(null);
  const [isLive, setIsLive] = useState(isLiveStatus(initialVideo.status));
  const [generation, setGeneration] = useState(0);

  const announcedRef = useRef(false);
  const statusRef = useRef(initialVideo.status);

  useEffect(() => {
    statusRef.current = video.status;
  }, [video.status]);

  const applySnapshot = useCallback((snapshot: PipelineSnapshot) => {
    setVideo(snapshot.video);
    setTranscript(snapshot.transcript);
    setTranscriptState(snapshot.transcriptState);
    setNotice(null);
    setIsLive(isLiveStatus(snapshot.video.status));
  }, []);

  useEffect(() => {
    if (!autoStart) return;
    if (!isLiveStatus(statusRef.current)) return;

    let cancelled = false;
    let running = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;

    function clearTimer() {
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
    }

    function schedule(delay: number) {
      if (cancelled) return;
      clearTimer();
      timer = setTimeout(() => {
        void tick();
      }, delay);
    }

    function handleFailure(message: string) {
      failures += 1;

      if (failures < MAX_CONSECUTIVE_FAILURES) {
        schedule(
          Math.min(POLL_INTERVAL_MS * 2 ** (failures - 1), MAX_BACKOFF_MS),
        );
        return;
      }

      setNotice(message);
      setIsLive(false);
    }

    async function tick() {
      // A poll can overlap with the visibility handler; skip the extra call.
      if (cancelled || running) return;
      running = true;

      try {
        const result = await tickPipelineAction({ videoId: initialVideo.id });
        if (cancelled) return;

        if (!result.ok) {
          if (result.retryable) {
            handleFailure(result.error);
            return;
          }

          setNotice(result.error);
          setIsLive(false);
          return;
        }

        failures = 0;
        applySnapshot(result.data);

        if (result.data.video.status === "COMPLETED") {
          setIsLive(false);

          if (!announcedRef.current) {
            announcedRef.current = true;
            toast.success("Pipeline complete", {
              description: "Your transcript is ready.",
            });
          }

          router.refresh();
          return;
        }

        if (result.data.video.status === "FAILED") {
          setIsLive(false);
          toast.error("Pipeline failed", {
            description: "Check the step details for the error.",
          });
          router.refresh();
          return;
        }

        schedule(POLL_INTERVAL_MS);
      } catch {
        // A thrown server action (dev-server restart, 500, dropped request)
        // must not kill the loop silently: back off, then offer Retry.
        if (!cancelled) {
          handleFailure("Could not reach the server. Check your connection.");
        }
      } finally {
        running = false;
      }
    }

    // Catch up immediately when the tab becomes visible again (mobile sleep,
    // laptop resume, or a long background period).
    function handleVisibility() {
      if (document.visibilityState === "visible") {
        schedule(0);
      }
    }

    document.addEventListener("visibilitychange", handleVisibility);
    schedule(0);

    return () => {
      cancelled = true;
      clearTimer();
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [applySnapshot, autoStart, generation, initialVideo.id, router]);

  const retry = useCallback(() => {
    setNotice(null);
    setIsLive(true);
    setGeneration((value) => value + 1);
  }, []);

  return {
    video,
    transcript,
    transcriptState,
    notice,
    isLive,
    retry,
  };
}
