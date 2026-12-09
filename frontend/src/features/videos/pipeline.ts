import "server-only";

import {
  UploadStageKey,
  UploadStageStatus,
  VideoStatus,
} from "@/generated/prisma/enums";
import { prisma } from "@/lib/db/prisma";
import { getServerEnv } from "@/lib/env/server";

import { toVideoDTO } from "./lib/dto";
import type { VideoDTO } from "./lib/types";

/**
 * ---------------------------------------------------------------------------
 * MOCK PIPELINE ("worker thread" stand-in)
 * ---------------------------------------------------------------------------
 * The FastAPI worker will eventually write these same `video_upload_stages`
 * rows. Until then we derive every stage's state from the clock:
 *
 *   stage 1 (upload)  -> completed at the moment the upload was finalised
 *   stage 2..5        -> `PIPELINE_MOCK_STAGE_SECONDS` each, back to back
 *
 * Because the state is a pure function of `now`, ticks are idempotent and no
 * timers/background jobs are needed. See docs/PIPELINE_MOCK.md for the swap.
 * ---------------------------------------------------------------------------
 */

type StageState = {
  status: UploadStageStatus;
  progress: number;
  startedAt: Date | null;
  completedAt: Date | null;
  message: string | null;
};

const DONE_MESSAGE = "Completed successfully.";

function computeStageState(
  stageIndex: number,
  anchorMs: number,
  nowMs: number,
  durationMs: number,
): StageState {
  // Stage 1 is the upload itself and is already complete when the row is created.
  if (stageIndex === 0) {
    const at = new Date(anchorMs);
    return {
      status: UploadStageStatus.COMPLETED,
      progress: 100,
      startedAt: at,
      completedAt: at,
      message: DONE_MESSAGE,
    };
  }

  const startedAtMs = anchorMs + (stageIndex - 1) * durationMs;
  const completedAtMs = startedAtMs + durationMs;

  if (nowMs >= completedAtMs) {
    return {
      status: UploadStageStatus.COMPLETED,
      progress: 100,
      startedAt: new Date(startedAtMs),
      completedAt: new Date(completedAtMs),
      message: DONE_MESSAGE,
    };
  }

  if (nowMs >= startedAtMs) {
    const ratio = (nowMs - startedAtMs) / durationMs;

    return {
      status: UploadStageStatus.RUNNING,
      progress: Math.min(99, Math.max(1, Math.round(ratio * 100))),
      startedAt: new Date(startedAtMs),
      completedAt: null,
      message: null,
    };
  }

  return {
    status: UploadStageStatus.PENDING,
    progress: 0,
    startedAt: null,
    completedAt: null,
    message: null,
  };
}

function deriveVideoStatus(states: UploadStageStatus[]): VideoStatus {
  if (states.includes(UploadStageStatus.FAILED)) return VideoStatus.FAILED;
  if (states.every((state) => state === UploadStageStatus.COMPLETED)) {
    return VideoStatus.COMPLETED;
  }
  if (
    states.includes(UploadStageStatus.RUNNING) ||
    states.includes(UploadStageStatus.COMPLETED)
  ) {
    return VideoStatus.PROCESSING;
  }
  return VideoStatus.UPLOADED;
}

function hasChanged(
  current: {
    status: UploadStageStatus;
    progress: number;
    startedAt: Date | null;
    completedAt: Date | null;
    message: string | null;
  },
  next: StageState,
) {
  return (
    current.status !== next.status ||
    current.progress !== next.progress ||
    current.startedAt?.getTime() !== next.startedAt?.getTime() ||
    current.completedAt?.getTime() !== next.completedAt?.getTime() ||
    current.message !== next.message
  );
}

/**
 * Advances the mocked pipeline for one video and returns the fresh DTO.
 * Returns null when the video does not exist or belongs to another user.
 */
export async function advanceVideoPipeline(
  videoId: string,
  userId: string,
): Promise<VideoDTO | null> {
  const video = await prisma.video.findFirst({
    where: { id: videoId, userId },
    include: { stages: { orderBy: { stageOrder: "asc" } } },
  });

  if (!video) return null;

  // Terminal states are owned by the worker / user, not the mock.
  if (
    video.status === VideoStatus.COMPLETED ||
    video.status === VideoStatus.FAILED ||
    video.stages.length === 0
  ) {
    return toVideoDTO(video);
  }

  const durationMs =
    Math.max(1, getServerEnv().PIPELINE_MOCK_STAGE_SECONDS) * 1000;
  const anchorMs = (
    video.stages[0].startedAt ?? video.stages[0].createdAt
  ).getTime();
  const nowMs = Date.now();

  const updates: Array<{
    id: string;
    data: StageState;
  }> = [];

  const nextStatuses: UploadStageStatus[] = [];

  for (const stage of video.stages) {
    const stageIndex = stage.stageOrder - 1;
    const nextState = computeStageState(
      stageIndex,
      anchorMs,
      nowMs,
      durationMs,
    );

    // Never overwrite a failure reported by the real worker.
    if (stage.status === UploadStageStatus.FAILED) {
      nextStatuses.push(stage.status);
      continue;
    }

    nextStatuses.push(nextState.status);

    if (hasChanged(stage, nextState)) {
      updates.push({ id: stage.id, data: nextState });
    }
  }

  const nextVideoStatus = deriveVideoStatus(nextStatuses);

  if (updates.length === 0 && nextVideoStatus === video.status) {
    return toVideoDTO(video);
  }

  await prisma.$transaction([
    ...updates.map(({ id, data }) =>
      prisma.videoUploadStage.update({
        where: { id },
        data: {
          status: data.status,
          progress: data.progress,
          startedAt: data.startedAt,
          completedAt: data.completedAt,
          message: data.message,
        },
      }),
    ),
    prisma.video.update({
      where: { id: video.id },
      data: { status: nextVideoStatus },
    }),
  ]);

  const refreshed = await prisma.video.findUnique({
    where: { id: video.id },
    include: { stages: { orderBy: { stageOrder: "asc" } } },
  });

  return refreshed ? toVideoDTO(refreshed) : null;
}

/**
 * Resets every stage to PENDING (keeping the upload) and restarts the clock.
 * Used by the "Run again" action on the video detail page.
 */
export async function restartVideoPipeline(
  videoId: string,
  userId: string,
): Promise<VideoDTO | null> {
  const video = await prisma.video.findFirst({
    where: { id: videoId, userId },
    select: { id: true },
  });

  if (!video) return null;

  const now = new Date();

  await prisma.$transaction([
    prisma.videoUploadStage.updateMany({
      where: { videoId },
      data: {
        status: UploadStageStatus.PENDING,
        progress: 0,
        startedAt: null,
        completedAt: null,
        message: null,
        errorMessage: null,
      },
    }),
    prisma.videoUploadStage.update({
      where: {
        videoId_stageKey: {
          videoId,
          stageKey: UploadStageKey.UPLOAD_SUCCESSFUL,
        },
      },
      data: {
        status: UploadStageStatus.COMPLETED,
        progress: 100,
        startedAt: now,
        completedAt: now,
        message: DONE_MESSAGE,
      },
    }),
    prisma.video.update({
      where: { id: videoId },
      data: { status: VideoStatus.PROCESSING },
    }),
  ]);

  const refreshed = await prisma.video.findUnique({
    where: { id: videoId },
    include: { stages: { orderBy: { stageOrder: "asc" } } },
  });

  return refreshed ? toVideoDTO(refreshed) : null;
}
