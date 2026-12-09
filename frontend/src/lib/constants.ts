import { clientEnv } from "@/lib/env/client";

/** Storage bucket that holds the original uploaded videos. */
export const VIDEO_STORAGE_BUCKET = clientEnv.NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET;

/**
 * Accepted source video formats.
 *
 * Keep this list in sync with:
 * - the bucket `allowed_mime_types` in `supabase/sql/001_storage_bucket.sql`
 * - the `<input accept>` in the upload dropzone
 */
export const VIDEO_MIME_TYPES = [
  "video/mp4",
  "video/quicktime",
  "video/webm",
] as const;

export type VideoMimeType = (typeof VIDEO_MIME_TYPES)[number];

export const VIDEO_EXTENSIONS: Record<VideoMimeType, string> = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};

export const MAX_VIDEO_SIZE_MB = clientEnv.NEXT_PUBLIC_MAX_VIDEO_SIZE_MB;
export const MAX_VIDEO_SIZE_BYTES = MAX_VIDEO_SIZE_MB * 1024 * 1024;

/** Signed URL lifetime (seconds) for previewing / downloading a source video. */
export const SIGNED_URL_TTL_SECONDS = 60 * 60;

export function isSupportedVideoMimeType(
  mimeType: string,
): mimeType is VideoMimeType {
  return (VIDEO_MIME_TYPES as readonly string[]).includes(mimeType);
}
