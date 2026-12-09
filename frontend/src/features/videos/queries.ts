import "server-only";

import { VideoStatus } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db/prisma";

import { toVideoDTO } from "./lib/dto";
import type { DashboardSummary, VideoDTO } from "./lib/types";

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
