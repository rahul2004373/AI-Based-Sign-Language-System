import type {
  Video as VideoModel,
  VideoUploadStage as VideoUploadStageModel,
} from "@/generated/prisma/client";

import { isActivePipelineStage } from "@/features/videos/lib/stages";
import type { VideoDTO, VideoStageDTO } from "@/features/videos/lib/types";

type VideoWithStages = VideoModel & {
  stages: VideoUploadStageModel[];
};

function toStageDTO(stage: VideoUploadStageModel): VideoStageDTO {
  return {
    id: stage.id,
    key: stage.stageKey,
    label: stage.label,
    order: stage.stageOrder,
    status: stage.status,
    progress: stage.progress,
    message: stage.message,
    errorMessage: stage.errorMessage,
    startedAt: stage.startedAt?.toISOString() ?? null,
    completedAt: stage.completedAt?.toISOString() ?? null,
  };
}

/** Maps a Prisma row (BigInt + Date) to a client-safe DTO. */
export function toVideoDTO(video: VideoWithStages): VideoDTO {
  return {
    id: video.id,
    title: video.title,
    description: video.description,
    originalFilename: video.originalFilename,
    storagePath: video.storagePath,
    storageBucket: video.storageBucket,
    mimeType: video.mimeType,
    sizeBytes: video.sizeBytes.toString(),
    status: video.status,
    createdAt: video.createdAt.toISOString(),
    updatedAt: video.updatedAt.toISOString(),
    stages: [...video.stages]
      .filter((stage) => isActivePipelineStage(stage.stageKey))
      .sort((a, b) => a.stageOrder - b.stageOrder)
      .map(toStageDTO),
  };
}
