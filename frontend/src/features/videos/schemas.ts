import { z } from "zod";

import { MAX_VIDEO_SIZE_BYTES, VIDEO_MIME_TYPES } from "@/lib/constants";

export const MAX_TITLE_LENGTH = 180;
export const MAX_DESCRIPTION_LENGTH = 1000;

const titleSchema = z
  .string()
  .trim()
  .min(1, "Give your video a title.")
  .max(MAX_TITLE_LENGTH, `Titles are limited to ${MAX_TITLE_LENGTH} characters.`);

const descriptionSchema = z
  .string()
  .trim()
  .max(
    MAX_DESCRIPTION_LENGTH,
    `Descriptions are limited to ${MAX_DESCRIPTION_LENGTH} characters.`,
  )
  .optional();

export const createUploadTargetSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.enum(VIDEO_MIME_TYPES, {
    message: "Only MP4, MOV and WebM videos are supported.",
  }),
  sizeBytes: z
    .number()
    .int()
    .positive("The selected file is empty.")
    .max(
      MAX_VIDEO_SIZE_BYTES,
      `The file is larger than the ${MAX_VIDEO_SIZE_BYTES / 1024 / 1024} MB limit.`,
    ),
});

export const finalizeUploadSchema = z.object({
  videoId: z.string().uuid(),
  storagePath: z.string().min(1).max(1024),
  originalFilename: z.string().trim().min(1).max(255),
  mimeType: z.enum(VIDEO_MIME_TYPES),
  sizeBytes: z.number().int().positive().max(MAX_VIDEO_SIZE_BYTES),
  title: titleSchema,
  description: descriptionSchema,
});

export const updateVideoSchema = z.object({
  videoId: z.string().uuid(),
  title: titleSchema,
  description: descriptionSchema,
});

export const videoIdSchema = z.object({
  videoId: z.string().uuid(),
});

export type CreateUploadTargetInput = z.infer<typeof createUploadTargetSchema>;
export type FinalizeUploadInput = z.infer<typeof finalizeUploadSchema>;
export type UpdateVideoInput = z.infer<typeof updateVideoSchema>;
