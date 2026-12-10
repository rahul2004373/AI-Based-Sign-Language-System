import "server-only";

import { prisma } from "@/lib/db/prisma";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  SIGNED_URL_TTL_SECONDS,
  VIDEO_STORAGE_BUCKET,
} from "@/lib/constants";

/** Short-lived signed URL used by the player on the detail page. */
export async function getSignedVideoUrl(video: {
  storageBucket: string;
  storagePath: string;
}): Promise<string | null> {
  const admin = createAdminClient();
  const { data, error } = await admin.storage
    .from(video.storageBucket || VIDEO_STORAGE_BUCKET)
    .createSignedUrl(video.storagePath, SIGNED_URL_TTL_SECONDS);

  if (error) return null;

  return data?.signedUrl ?? null;
}

/** Best-effort removal of the stored object (DB row is the source of truth). */
export async function removeVideoObject(video: {
  storageBucket: string;
  storagePath: string;
}) {
  const admin = createAdminClient();
  const { error } = await admin.storage
    .from(video.storageBucket || VIDEO_STORAGE_BUCKET)
    .remove([video.storagePath]);

  if (error) {
    console.error(
      `[storage] Failed to remove ${video.storagePath}:`,
      error.message,
    );
  }
}

/**
 * Best-effort removal of the MP3 the worker extracted into the audio bucket.
 *
 * The audio columns are worker-owned and not part of the Prisma schema, so the
 * lookup is one raw read guarded against a project that has not run the worker
 * migration yet.
 */
export async function removeVideoAudioObject(videoId: string) {
  let audio: { audio_storage_bucket: string | null; audio_storage_path: string | null } | undefined;

  try {
    const rows = await prisma.$queryRaw<
      { audio_storage_bucket: string | null; audio_storage_path: string | null }[]
    >`
      SELECT audio_storage_bucket, audio_storage_path
      FROM "videos"
      WHERE id = ${videoId}::uuid
      LIMIT 1
    `;

    audio = rows[0];
  } catch (error) {
    console.error("[storage] Could not read audio metadata:", error);
    return;
  }

  if (!audio?.audio_storage_bucket || !audio.audio_storage_path) return;

  const admin = createAdminClient();
  const { error } = await admin.storage
    .from(audio.audio_storage_bucket)
    .remove([audio.audio_storage_path]);

  if (error) {
    console.error(
      `[storage] Failed to remove ${audio.audio_storage_path}:`,
      error.message,
    );
  }
}
