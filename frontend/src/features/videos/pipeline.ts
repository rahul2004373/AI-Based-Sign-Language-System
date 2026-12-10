import "server-only";

import {
  UploadStageKey,
  UploadStageStatus,
  VideoStatus,
} from "@/generated/prisma/enums";
import { prisma } from "@/lib/db/prisma";

import {
  BackendApiError,
  getTranscript,
  getVideoStatus,
  startMp3Conversion,
  startSpeechToText,
} from "./backend/client";
import type {
  BackendTranscript,
  BackendVideoStage,
  BackendVideoStatus,
} from "./backend/types";
import { toVideoDTO as toVideoDTOFromPrisma } from "./lib/dto";
import { ACTIVE_PIPELINE_STAGE_KEYS } from "./lib/stages";
import type {
  PipelineSnapshot,
  TranscriptDTO,
  TranscriptState,
  VideoDTO,
  VideoStageDTO,
} from "./lib/types";

function isActiveStage(stage: BackendVideoStage) {
  return ACTIVE_PIPELINE_STAGE_KEYS.has(stage.stage_key);
}

function findStage(status: BackendVideoStatus, key: UploadStageKey) {
  return status.stages.find((stage) => stage.stage_key === key);
}

function toStageDTO(stage: BackendVideoStage): VideoStageDTO {
  return {
    id: stage.id,
    key: stage.stage_key,
    label: stage.label,
    order: stage.stage_order,
    status: stage.status,
    progress: stage.progress,
    message: stage.message ?? null,
    errorMessage: stage.error_message ?? null,
    startedAt: stage.started_at ?? null,
    completedAt: stage.completed_at ?? null,
  };
}

/** Maps the worker's status payload onto the client-safe DTO. */
function toVideoDTO(status: BackendVideoStatus): VideoDTO {
  return {
    id: status.id,
    title: status.title,
    description: status.description ?? null,
    originalFilename: status.original_filename,
    storagePath: status.storage_path,
    storageBucket: status.storage_bucket,
    mimeType: status.mime_type,
    sizeBytes: String(status.size_bytes),
    status: status.status,
    createdAt: status.created_at,
    updatedAt: status.updated_at,
    stages: status.stages
      .filter(isActiveStage)
      .sort((a, b) => a.stage_order - b.stage_order)
      .map(toStageDTO),
  };
}

function toTranscriptDTO(transcript: BackendTranscript): TranscriptDTO {
  return {
    text: transcript.transcript_text?.trim() ?? "",
    language: transcript.transcript_language ?? null,
    totalChunks: transcript.total_chunks,
    updatedAt: transcript.updated_at,
  };
}

/**
 * Starts a worker job, tolerating the "already running" race between two
 * browser tabs. Returns whether a job was actually queued.
 */
async function queueJob(start: () => Promise<unknown>): Promise<boolean> {
  try {
    await start();
    return true;
  } catch (error) {
    if (error instanceof BackendApiError && error.status === 409) {
      return false;
    }

    throw error;
  }
}

/**
 * Drives the real FastAPI pipeline for one poll.
 *
 * The worker owns the stage rows; this function only:
 *   1. reads the current status,
 *   2. queues the next job when a stage is idle,
 *   3. removes the legacy dictionary/generated-video stages so the worker can
 *      settle the video as COMPLETED after speech-to-text,
 *   4. returns the freshest snapshot (including the transcript when ready).
 *
 * Returns null when the video does not exist or belongs to another user.
 */
export async function syncVideoPipeline(
  videoId: string,
  userId: string,
  accessToken: string,
): Promise<PipelineSnapshot | null> {
  let status: BackendVideoStatus;

  try {
    status = await getVideoStatus(videoId, accessToken);
  } catch (error) {
    if (
      error instanceof BackendApiError &&
      (error.status === 403 || error.status === 404)
    ) {
      return null;
    }

    throw error;
  }

  // Defense in depth: the worker already rejects cross-user access, but never
  // trust a payload for the wrong account.
  if (status.user_id !== userId) return null;

  // Legacy videos still carry MAPPED_DICTIONARY / GENERATING_VIDEO rows. They
  // are not part of this pipeline and would keep the worker from marking the
  // video COMPLETED once speech-to-text finishes.
  if (
    status.status === VideoStatus.PROCESSING ||
    status.status === VideoStatus.UPLOADED
  ) {
    const hasLegacyStages = status.stages.some((stage) => !isActiveStage(stage));

    if (hasLegacyStages) {
      await prisma.videoUploadStage.deleteMany({
        where: {
          videoId,
          stageKey: { notIn: [...ACTIVE_PIPELINE_STAGE_KEYS] },
        },
      });
      status = { ...status, stages: status.stages.filter(isActiveStage) };
    }
  }

  let mp3Stage = findStage(status, UploadStageKey.CONVERTED_TO_MP3);
  let sttStage = findStage(status, UploadStageKey.SPEECH_TO_TEXT);

  let queued = false;

  if (
    status.status !== VideoStatus.FAILED &&
    status.status !== VideoStatus.COMPLETED
  ) {
    if (!mp3Stage || mp3Stage.status === UploadStageStatus.PENDING) {
      queued = await queueJob(() => startMp3Conversion(videoId, accessToken));
    } else if (
      mp3Stage.status === UploadStageStatus.COMPLETED &&
      (!sttStage || sttStage.status === UploadStageStatus.PENDING)
    ) {
      queued = await queueJob(() => startSpeechToText(videoId, accessToken));
    }
  }

  if (queued) {
    // Re-read so the UI shows RUNNING immediately instead of waiting a cycle.
    status = await getVideoStatus(videoId, accessToken);
    mp3Stage = findStage(status, UploadStageKey.CONVERTED_TO_MP3);
    sttStage = findStage(status, UploadStageKey.SPEECH_TO_TEXT);
  }

  // If speech-to-text finished while legacy stages still existed, the worker
  // left the video PROCESSING. Now that they are gone, settle it.
  if (
    status.status === VideoStatus.PROCESSING &&
    sttStage?.status === UploadStageStatus.COMPLETED
  ) {
    await prisma.video.updateMany({
      where: { id: videoId, userId, status: VideoStatus.PROCESSING },
      data: { status: VideoStatus.COMPLETED },
    });

    status = { ...status, status: VideoStatus.COMPLETED };
  }

  let transcript: TranscriptDTO | null = null;
  let transcriptState: TranscriptState = "none";

  if (sttStage?.status === UploadStageStatus.COMPLETED) {
    if (status.has_transcript) {
      const data = await getTranscript(videoId, accessToken);
      const mapped = toTranscriptDTO(data);

      if (mapped.text) {
        transcript = mapped;
        transcriptState = "ready";
      } else {
        transcriptState = "empty";
      }
    } else {
      transcriptState = "empty";
    }
  } else if (status.status === VideoStatus.FAILED) {
    transcriptState = "none";
  } else if (status.status === VideoStatus.COMPLETED) {
    transcriptState = "empty";
  } else {
    transcriptState = "pending";
  }

  return {
    video: toVideoDTO(status),
    transcript,
    transcriptState,
  };
}

/**
 * Resets the pipeline to run again.
 *
 * Clears the worker-owned audio/transcript columns (they are not part of the
 * Prisma schema, so this uses one documented raw statement) and re-queues MP3
 * extraction from the caller.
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

  await prisma.$transaction(async (tx) => {
    await tx.videoUploadStage.deleteMany({
      where: {
        videoId,
        stageKey: { notIn: [...ACTIVE_PIPELINE_STAGE_KEYS] },
      },
    });

    await tx.videoUploadStage.updateMany({
      where: { videoId, stageKey: { not: UploadStageKey.UPLOAD_SUCCESSFUL } },
      data: {
        status: UploadStageStatus.PENDING,
        progress: 0,
        startedAt: null,
        completedAt: null,
        message: null,
        errorMessage: null,
      },
    });

    await tx.videoUploadStage.upsert({
      where: {
        videoId_stageKey: {
          videoId,
          stageKey: UploadStageKey.UPLOAD_SUCCESSFUL,
        },
      },
      create: {
        videoId,
        stageKey: UploadStageKey.UPLOAD_SUCCESSFUL,
        label: "Upload successful",
        stageOrder: 1,
        status: UploadStageStatus.COMPLETED,
        progress: 100,
        message: "Upload stored in Supabase Storage.",
        startedAt: now,
        completedAt: now,
      },
      update: {
        status: UploadStageStatus.COMPLETED,
        progress: 100,
        message: "Upload stored in Supabase Storage.",
        startedAt: now,
        completedAt: now,
        errorMessage: null,
      },
    });

    await tx.video.update({
      where: { id: videoId },
      data: { status: VideoStatus.PROCESSING },
    });
  });

  try {
    await prisma.$executeRaw`
      UPDATE "videos"
      SET audio_storage_bucket = NULL,
          audio_storage_path = NULL,
          audio_size_bytes = NULL,
          duration_seconds = NULL,
          transcript_text = NULL,
          transcript_language = NULL,
          transcript_chunks = NULL,
          updated_at = NOW()
      WHERE id = ${videoId}::uuid AND user_id = ${userId}::uuid
    `;
  } catch (error) {
    // The pipeline can still rerun; the old transcript stays hidden because
    // the SPEECH_TO_TEXT stage is PENDING again.
    console.error("[videos] could not clear worker-owned columns:", error);
  }

  const refreshed = await prisma.video.findUnique({
    where: { id: videoId },
    include: { stages: { orderBy: { stageOrder: "asc" } } },
  });

  return refreshed ? toVideoDTOFromPrisma(refreshed) : null;
}
