import "server-only";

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
