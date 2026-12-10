import { z } from "zod";

import {
  UploadStageKey,
  UploadStageStatus,
  VideoStatus,
} from "@/generated/prisma/enums";

/**
 * Zod contracts for the FastAPI worker (`backend/app/schemas/video.py`).
 *
 * Field names intentionally stay snake_case: this is the exact wire format.
 * Validate every response here so an upstream contract change fails in one
 * place instead of leaking malformed data into the UI.
 */

const videoStatusSchema = z.enum(
  Object.values(VideoStatus) as [VideoStatus, ...VideoStatus[]],
);

const stageKeySchema = z.enum(
  Object.values(UploadStageKey) as [UploadStageKey, ...UploadStageKey[]],
);

const stageStatusSchema = z.enum(
  Object.values(UploadStageStatus) as [
    UploadStageStatus,
    ...UploadStageStatus[],
  ],
);

export const backendStageSchema = z.object({
  id: z.string().uuid(),
  stage_key: stageKeySchema,
  label: z.string(),
  stage_order: z.number().int(),
  status: stageStatusSchema,
  progress: z.number().int(),
  message: z.string().nullable().optional(),
  error_message: z.string().nullable().optional(),
  started_at: z.string().nullable().optional(),
  completed_at: z.string().nullable().optional(),
  updated_at: z.string(),
});

export const backendVideoStatusSchema = z.object({
  id: z.string().uuid(),
  user_id: z.string().uuid(),
  title: z.string(),
  description: z.string().nullable().optional(),
  original_filename: z.string(),
  storage_bucket: z.string(),
  storage_path: z.string(),
  mime_type: z.string(),
  size_bytes: z.number().int(),
  status: videoStatusSchema,
  audio_storage_bucket: z.string().nullable().optional(),
  audio_storage_path: z.string().nullable().optional(),
  audio_size_bytes: z.number().int().nullable().optional(),
  duration_seconds: z.number().nullable().optional(),
  has_transcript: z.boolean().default(false),
  transcript_language: z.string().nullable().optional(),
  created_at: z.string(),
  updated_at: z.string(),
  stages: z.array(backendStageSchema).default([]),
});

export const backendTranscriptChunkSchema = z.object({
  chunk_index: z.number().int(),
  start_seconds: z.number(),
  end_seconds: z.number(),
  language_code: z.string().nullable().optional(),
  transcript: z.string(),
});

export const backendTranscriptSchema = z.object({
  video_id: z.string().uuid(),
  status: videoStatusSchema,
  stage_status: stageStatusSchema.nullable().optional(),
  transcript_language: z.string().nullable().optional(),
  transcript_text: z.string().nullable().optional(),
  total_chunks: z.number().int().default(0),
  chunks: z.array(backendTranscriptChunkSchema).default([]),
  updated_at: z.string(),
});

export const backendJobAcceptedSchema = z.object({
  video_id: z.string().uuid(),
  stage_key: stageKeySchema,
  status: stageStatusSchema,
  progress: z.number().int(),
  message: z.string(),
  status_url: z.string(),
});
