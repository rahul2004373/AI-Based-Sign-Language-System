import "server-only";

import {
  UploadStageKey,
  UploadStageStatus,
  VideoStatus,
} from "@/generated/prisma/enums";
import { prisma } from "@/lib/db/prisma";

import { toVideoDTO } from "./lib/dto";
import type { DashboardSummary, TranscriptDTO, VideoDTO } from "./lib/types";

const withStages = {
  stages: { orderBy: { stageOrder: "asc" } },
} as const;

/** All videos for a user, newest first. */
export async function listVideosForUser(userId: string): Promise<VideoDTO[]> {
  const videos = await prisma.video.findMany({
    where: { userId },
    include: withStages,
    orderBy: { createdAt: "desc" },
  });

  return videos.map(toVideoDTO);
}

/** A single video, scoped to its owner. */
export async function getVideoForUser(
  userId: string,
  videoId: string,
): Promise<VideoDTO | null> {
  const video = await prisma.video.findFirst({
    where: { id: videoId, userId },
    include: withStages,
  });

  return video ? toVideoDTO(video) : null;
}

type TranscriptRow = {
  transcript_text: string | null;
  transcript_language: string | null;
  total_chunks: number | null;
  updated_at: Date;
};

/**
 * Reads the worker-owned transcript columns for the detail page's first paint.
 *
 * `prisma/schema.prisma` is the authoritative, user-supplied contract and does
 * not model the audio/transcript columns the FastAPI worker adds, so this uses
 * one documented raw query instead of changing the schema. Live updates still
 * come from the worker through `tickPipelineAction`.
 */
export async function getTranscriptForUser(
  userId: string,
  videoId: string,
): Promise<TranscriptDTO | null> {
  const video = await prisma.video.findFirst({
    where: { id: videoId, userId },
    select: { id: true },
  });

  if (!video) return null;

  const sttStage = await prisma.videoUploadStage.findUnique({
    where: {
      videoId_stageKey: {
        videoId,
        stageKey: UploadStageKey.SPEECH_TO_TEXT,
      },
    },
    select: { status: true },
  });

  // A stale transcript from a previous run must not leak while reprocessing.
  if (sttStage?.status !== UploadStageStatus.COMPLETED) return null;

  try {
    const rows = await prisma.$queryRaw<TranscriptRow[]>`
      SELECT transcript_text,
             transcript_language,
             COALESCE(jsonb_array_length(transcript_chunks), 0) AS total_chunks,
             updated_at
      FROM "videos"
      WHERE id = ${videoId}::uuid AND user_id = ${userId}::uuid
      LIMIT 1
    `;

    const row = rows[0];

    if (!row?.transcript_text?.trim()) return null;

    return {
      text: row.transcript_text,
      language: row.transcript_language,
      totalChunks: Number(row.total_chunks ?? 0),
      updatedAt: row.updated_at.toISOString(),
    };
  } catch (error) {
    console.error("[videos] could not read transcript columns:", error);
    return null;
  }
}

/** Aggregate counters + the most recent uploads for the dashboard. */
export async function getDashboardData(
  userId: string,
  recentLimit = 5,
): Promise<{ summary: DashboardSummary; recent: VideoDTO[] }> {
  const [grouped, recent] = await Promise.all([
    prisma.video.groupBy({
      by: ["status"],
      where: { userId },
      _count: { _all: true },
      _sum: { sizeBytes: true },
    }),
    prisma.video.findMany({
      where: { userId },
      include: withStages,
      orderBy: { createdAt: "desc" },
      take: recentLimit,
    }),
  ]);

  const summary: DashboardSummary = {
    total: 0,
    completed: 0,
    processing: 0,
    failed: 0,
    uploaded: 0,
    totalBytes: "0",
  };

  let totalBytes = 0;

  for (const group of grouped) {
    const count = group._count._all;
    summary.total += count;
    totalBytes += Number(group._sum.sizeBytes ?? BigInt(0));

    if (group.status === VideoStatus.COMPLETED) summary.completed = count;
    if (group.status === VideoStatus.PROCESSING) summary.processing = count;
    if (group.status === VideoStatus.FAILED) summary.failed = count;
    if (group.status === VideoStatus.UPLOADED) summary.uploaded = count;
  }

  summary.totalBytes = totalBytes.toString();

  return { summary, recent: recent.map(toVideoDTO) };
}
