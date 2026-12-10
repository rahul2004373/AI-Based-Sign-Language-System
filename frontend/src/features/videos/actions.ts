"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";

import { UploadStageKey, UploadStageStatus, VideoStatus } from "@/generated/prisma/enums";
import {
  fail,
  GENERIC_ERROR,
  ok,
  type ActionResult,
} from "@/lib/action-result";
import {
  ensureUserRecord,
  getOptionalUser,
  getSessionAccessToken,
} from "@/lib/auth";
import {
  MAX_VIDEO_SIZE_BYTES,
  VIDEO_EXTENSIONS,
  VIDEO_STORAGE_BUCKET,
  isSupportedVideoMimeType,
} from "@/lib/constants";
import { prisma } from "@/lib/db/prisma";
import { createAdminClient } from "@/lib/supabase/admin";
import { firstZodError } from "@/lib/validation";

import {
  BackendApiError,
  BackendUnavailableError,
  startMp3Conversion,
  warmUpWorker,
} from "./backend/client";
import { toVideoDTO } from "./lib/dto";
import { PIPELINE_STAGES } from "./lib/stages";
import type { PipelineTickResult, UploadTarget, VideoDTO } from "./lib/types";
import { getVideoForUser } from "./queries";
import { restartVideoPipeline, syncVideoPipeline } from "./pipeline";
import {
  createUploadTargetSchema,
  finalizeUploadSchema,
  updateVideoSchema,
  videoIdSchema,
} from "./schemas";
import { removeVideoAudioObject, removeVideoObject } from "./storage";

/**
 * Step 1 of an upload: authorise the client to write one object directly to
 * Supabase Storage.
 *
 * The file never passes through the Next.js server, so large videos are not
 * limited by serverless request body limits. The path is derived on the server
 * from the user id, so a client cannot write into another user's folder.
 */
export async function createUploadTargetAction(input: {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}): Promise<ActionResult<UploadTarget>> {
  const parsed = createUploadTargetSchema.safeParse(input);

  if (!parsed.success) {
    return fail(firstZodError(parsed.error));
  }

  const user = await getOptionalUser();
  if (!user) return fail("Your session expired. Please sign in again.");

  await ensureUserRecord(user);

  const extension = VIDEO_EXTENSIONS[parsed.data.mimeType];
  const videoId = crypto.randomUUID();
  const storagePath = `${user.id}/${videoId}/source.${extension}`;

  const admin = createAdminClient();

  const { data, error } = await admin.storage
    .from(VIDEO_STORAGE_BUCKET)
    .createSignedUploadUrl(storagePath, { upsert: false });

  if (error || !data) {
    return fail(
      error?.message ?? "Could not prepare the upload. Please try again.",
    );
  }

  return ok({
    videoId,
    bucket: VIDEO_STORAGE_BUCKET,
    storagePath,
    token: data.token,
    signedUrl: data.signedUrl,
  });
}

/**
 * Step 2 of an upload: the bytes are in Storage, so persist the video row and
 * create its three active pipeline stages in one transaction.
 */
export async function finalizeUploadAction(input: {
  videoId: string;
  storagePath: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  title: string;
  description?: string;
}): Promise<ActionResult<VideoDTO>> {
  const parsed = finalizeUploadSchema.safeParse(input);

  if (!parsed.success) {
    return fail(firstZodError(parsed.error));
  }

  const user = await getOptionalUser();
  if (!user) return fail("Your session expired. Please sign in again.");

  const accessToken = await getSessionAccessToken();

  const { videoId, storagePath, originalFilename, title } = parsed.data;

  // A client must not be able to attach someone else's object.
  if (!storagePath.startsWith(`${user.id}/${videoId}/`)) {
    return fail("That upload does not belong to your account.");
  }

  await ensureUserRecord(user);

  const admin = createAdminClient();
  const bucket = admin.storage.from(VIDEO_STORAGE_BUCKET);

  const { data: object, error: infoError } = await bucket.info(storagePath);

  if (infoError || !object) {
    return fail(
      "We could not find the uploaded file in storage. Please upload it again.",
    );
  }

  const sizeBytes = object.size ?? parsed.data.sizeBytes;
  // storage-js camelCases `content_type` in its types, but the raw API is
  // snake_case; accept either so a transform change cannot break uploads.
  const objectInfo = object as {
    contentType?: string;
    content_type?: string;
  };
  const mimeType =
    objectInfo.contentType ?? objectInfo.content_type ?? parsed.data.mimeType;

  if (!isSupportedVideoMimeType(mimeType) || sizeBytes > MAX_VIDEO_SIZE_BYTES) {
    await bucket.remove([storagePath]);
    return fail(
      "The uploaded file was rejected (unsupported format or too large).",
    );
  }

  const now = new Date();

  try {
    const created = await prisma.video.create({
      data: {
        id: videoId,
        userId: user.id,
        title,
        description: parsed.data.description || null,
        originalFilename,
        storagePath,
        storageBucket: VIDEO_STORAGE_BUCKET,
        mimeType,
        sizeBytes: BigInt(sizeBytes),
        status: VideoStatus.PROCESSING,
        stages: {
          create: PIPELINE_STAGES.map((stage) => ({
            stageKey: stage.key,
            label: stage.label,
            stageOrder: stage.order,
            status:
              stage.key === UploadStageKey.UPLOAD_SUCCESSFUL
                ? UploadStageStatus.COMPLETED
                : UploadStageStatus.PENDING,
            progress: stage.key === UploadStageKey.UPLOAD_SUCCESSFUL ? 100 : 0,
            message:
              stage.key === UploadStageKey.UPLOAD_SUCCESSFUL
                ? "Upload stored in Supabase Storage."
                : null,
            startedAt:
              stage.key === UploadStageKey.UPLOAD_SUCCESSFUL ? now : null,
            completedAt:
              stage.key === UploadStageKey.UPLOAD_SUCCESSFUL ? now : null,
          })),
        },
      },
      include: { stages: { orderBy: { stageOrder: "asc" } } },
    });

    // The row exists from here on. Bookkeeping and the worker kickoff are
    // best-effort: never let them delete the source object or fail the upload.
    try {
      revalidatePath("/library");
      revalidatePath("/dashboard");

      // Kick off MP3 extraction once the response is sent. Polling is the
      // safety net, so a cold worker or a transient failure here is not fatal.
      if (accessToken) {
        const createdId = created.id;

        after(async () => {
          await warmUpWorker();

          try {
            await startMp3Conversion(createdId, accessToken);
          } catch (error) {
            console.error("[videos] could not queue MP3 conversion:", error);
          }
        });
      }
    } catch (error) {
      console.error("[videos] post-finalize bookkeeping failed:", error);
    }

    return ok(toVideoDTO(created));
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") {
      // A retried finalize (for example, the first response was lost) should
      // recover the existing video instead of deleting its source object.
      const existing = await prisma.video.findFirst({
        where: { id: videoId, userId: user.id },
        include: { stages: { orderBy: { stageOrder: "asc" } } },
      });

      if (existing) {
        return ok(toVideoDTO(existing));
      }
    }

    // The row was not created, so the uploaded object is an orphan.
    await bucket.remove([storagePath]);

    console.error("[videos] finalizeUpload failed:", error);
    return fail(GENERIC_ERROR);
  }
}

export async function updateVideoAction(input: {
  videoId: string;
  title: string;
  description?: string;
}): Promise<ActionResult<VideoDTO>> {
  const parsed = updateVideoSchema.safeParse(input);

  if (!parsed.success) {
    return fail(firstZodError(parsed.error));
  }

  const user = await getOptionalUser();
  if (!user) return fail("Your session expired. Please sign in again.");

  const { count } = await prisma.video.updateMany({
    where: { id: parsed.data.videoId, userId: user.id },
    data: {
      title: parsed.data.title,
      description: parsed.data.description || null,
    },
  });

  if (count === 0) {
    return fail("Video not found.");
  }

  revalidatePath("/library");
  revalidatePath(`/library/${parsed.data.videoId}`);
  revalidatePath("/dashboard");

  const updated = await getVideoForUser(user.id, parsed.data.videoId);

  return updated ? ok(updated) : fail("Video not found.");
}

export async function deleteVideoAction(input: {
  videoId: string;
}): Promise<ActionResult<undefined>> {
  const parsed = videoIdSchema.safeParse(input);

  if (!parsed.success) {
    return fail(firstZodError(parsed.error));
  }

  const user = await getOptionalUser();
  if (!user) return fail("Your session expired. Please sign in again.");

  const video = await prisma.video.findFirst({
    where: { id: parsed.data.videoId, userId: user.id },
    select: { id: true, storageBucket: true, storagePath: true },
  });

  if (!video) return fail("Video not found.");

  await removeVideoObject(video);
  await removeVideoAudioObject(video.id);

  await prisma.video.delete({ where: { id: video.id } });

  revalidatePath("/library");
  revalidatePath("/dashboard");

  return ok(undefined);
}

/**
 * One live poll against the FastAPI worker.
 *
 * Returns a snapshot (video + transcript) and tells the client whether a
 * failure is retryable, so the UI can distinguish a sleeping worker from an
 * expired session or a deleted video.
 */
export async function tickPipelineAction(input: {
  videoId: string;
}): Promise<PipelineTickResult> {
  const parsed = videoIdSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, error: firstZodError(parsed.error), retryable: false };
  }

  const user = await getOptionalUser();

  if (!user) {
    return {
      ok: false,
      error: "Your session expired. Please sign in again.",
      retryable: false,
    };
  }

  const accessToken = await getSessionAccessToken();

  if (!accessToken) {
    return {
      ok: false,
      error: "Your session expired. Please sign in again.",
      retryable: false,
    };
  }

  try {
    const snapshot = await syncVideoPipeline(
      parsed.data.videoId,
      user.id,
      accessToken,
    );

    if (!snapshot) {
      return {
        ok: false,
        error: "This video no longer exists.",
        retryable: false,
      };
    }

    return { ok: true, data: snapshot };
  } catch (error) {
    if (error instanceof BackendUnavailableError) {
      return { ok: false, error: error.message, retryable: true };
    }

    if (error instanceof BackendApiError) {
      if (error.status === 401 || error.status === 403) {
        return {
          ok: false,
          error: "Your session expired. Please sign in again.",
          retryable: false,
        };
      }

      if (error.status === 404) {
        return {
          ok: false,
          error: "This video no longer exists.",
          retryable: false,
        };
      }

      return {
        ok: false,
        error: error.message,
        retryable: error.status === 409 || error.status === 429 || error.status >= 500,
      };
    }

    console.error("[videos] pipeline poll failed:", error);

    return { ok: false, error: GENERIC_ERROR, retryable: true };
  }
}

export async function restartPipelineAction(input: {
  videoId: string;
}): Promise<ActionResult<VideoDTO>> {
  const parsed = videoIdSchema.safeParse(input);

  if (!parsed.success) {
    return fail(firstZodError(parsed.error));
  }

  const user = await getOptionalUser();
  if (!user) return fail("Your session expired. Please sign in again.");

  const video = await restartVideoPipeline(parsed.data.videoId, user.id);

  if (!video) return fail("Video not found.");

  // Queue the first job once the response is sent; polling retries if it fails.
  const accessToken = await getSessionAccessToken();

  if (accessToken) {
    const videoId = video.id;

    after(async () => {
      try {
        await startMp3Conversion(videoId, accessToken);
      } catch (error) {
        if (!(error instanceof BackendUnavailableError)) {
          console.error("[videos] could not queue MP3 conversion:", error);
        }
      }
    });
  }

  revalidatePath(`/library/${parsed.data.videoId}`);
  revalidatePath("/library");

  return ok(video);
}
