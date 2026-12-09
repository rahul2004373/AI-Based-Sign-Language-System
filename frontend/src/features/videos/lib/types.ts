import type {
  UploadStageKey,
  UploadStageStatus,
  VideoStatus,
} from "@/generated/prisma/enums";

/** Serialisable stage shape passed to Client Components. */
export type VideoStageDTO = {
  id: string;
  key: UploadStageKey;
  label: string;
  order: number;
  status: UploadStageStatus;
  progress: number;
  message: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
};

/**
 * Serialisable video shape.
 *
 * `sizeBytes` is a string because Prisma returns a BigInt, which cannot cross
 * the Server -> Client Component boundary or be JSON serialised.
 */
export type VideoDTO = {
  id: string;
  title: string;
  description: string | null;
  originalFilename: string;
  storagePath: string;
  storageBucket: string;
  mimeType: string;
  sizeBytes: string;
  status: VideoStatus;
  createdAt: string;
  updatedAt: string;
  stages: VideoStageDTO[];
};

/** Everything the browser needs to PUT a file straight into Supabase Storage. */
export type UploadTarget = {
  videoId: string;
  bucket: string;
  storagePath: string;
  token: string;
  signedUrl: string;
};

export type DashboardSummary = {
  total: number;
  completed: number;
  processing: number;
  failed: number;
  uploaded: number;
  totalBytes: string;
};
