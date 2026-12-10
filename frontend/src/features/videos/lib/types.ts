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

/** Speech-to-text output shown on the detail page. */
export type TranscriptDTO = {
  text: string;
  language: string | null;
  totalChunks: number;
  updatedAt: string;
};

export type TranscriptState = "none" | "pending" | "ready" | "empty";

/**
 * Result of one live poll: the freshest video state plus (when available) the
 * transcript. `transcriptState` lets the UI distinguish "still working" from
 * "finished but there was no speech".
 */
export type PipelineSnapshot = {
  video: VideoDTO;
  transcript: TranscriptDTO | null;
  transcriptState: TranscriptState;
};

/**
 * Polling result. `retryable` is true for worker cold starts / network errors,
 * false for ownership or validation failures.
 */
export type PipelineTickResult =
  | { ok: true; data: PipelineSnapshot }
  | { ok: false; error: string; retryable: boolean };
