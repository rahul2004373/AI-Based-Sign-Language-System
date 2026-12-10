import "server-only";

import type { ZodType } from "zod";

import { getBackendEnv } from "@/lib/env/server";

import {
  backendJobAcceptedSchema,
  backendTranscriptSchema,
  backendVideoStatusSchema,
} from "./schemas";
import type {
  BackendJobAccepted,
  BackendTranscript,
  BackendVideoStatus,
} from "./types";

const API_PREFIX = "/api/v1";

/** The worker answered, but with a non-2xx status. */
export class BackendApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "BackendApiError";
  }
}

/** The worker could not be reached, timed out, or returned malformed data. */
export class BackendUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackendUnavailableError";
  }
}

type RequestOptions = {
  method?: "GET" | "POST";
  token: string;
  timeoutMs?: number;
};

async function parseErrorMessage(response: Response): Promise<string> {
  const fallback = `Worker request failed with status ${response.status}.`;

  try {
    const payload = (await response.json()) as { detail?: unknown };
    const { detail } = payload;

    if (typeof detail === "string" && detail.trim()) {
      return detail.trim();
    }

    if (Array.isArray(detail)) {
      const messages = detail
        .map((item) => {
          if (item && typeof item === "object" && "msg" in item) {
            return String((item as { msg: unknown }).msg);
          }
          return null;
        })
        .filter((value): value is string => Boolean(value));

      if (messages.length > 0) return messages.join("; ");
    }
  } catch {
    // Non-JSON error body; keep the status-based fallback.
  }

  return fallback;
}

async function requestJson<T>(
  path: string,
  schema: ZodType<T>,
  { method = "GET", token, timeoutMs }: RequestOptions,
): Promise<T> {
  const env = getBackendEnv();
  const baseUrl = env.FASTAPI_BASE_URL.replace(/\/+$/, "");
  const timeout = timeoutMs ?? env.FASTAPI_REQUEST_TIMEOUT_MS;

  let response: Response;

  try {
    response = await fetch(`${baseUrl}${API_PREFIX}${path}`, {
      method,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    const timedOut =
      error instanceof DOMException &&
      (error.name === "TimeoutError" || error.name === "AbortError");

    throw new BackendUnavailableError(
      timedOut
        ? "The processing worker did not respond in time."
        : "The processing worker is unreachable.",
    );
  }

  if (!response.ok) {
    throw new BackendApiError(response.status, await parseErrorMessage(response));
  }

  let payload: unknown;

  try {
    payload = await response.json();
  } catch {
    throw new BackendUnavailableError(
      "The processing worker returned an unreadable response.",
    );
  }

  const parsed = schema.safeParse(payload);

  if (!parsed.success) {
    console.error(
      "[fastapi] Unexpected response shape:",
      parsed.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; "),
    );

    throw new BackendUnavailableError(
      "The processing worker returned an unexpected response.",
    );
  }

  return parsed.data;
}

/** Current video + ordered pipeline stages. */
export function getVideoStatus(
  videoId: string,
  token: string,
): Promise<BackendVideoStatus> {
  return requestJson(
    `/videos/${encodeURIComponent(videoId)}/status`,
    backendVideoStatusSchema,
    { token },
  );
}

/** Queue MP3 extraction. The worker fills in `audio_storage_*` when done. */
export function startMp3Conversion(
  videoId: string,
  token: string,
): Promise<BackendJobAccepted> {
  return requestJson(
    `/videos/${encodeURIComponent(videoId)}/convert-to-mp3`,
    backendJobAcceptedSchema,
    { method: "POST", token, timeoutMs: 45_000 },
  );
}

/** Queue Sarvam speech-to-text. Requires completed MP3 conversion. */
export function startSpeechToText(
  videoId: string,
  token: string,
): Promise<BackendJobAccepted> {
  return requestJson(
    `/videos/${encodeURIComponent(videoId)}/speech-to-text`,
    backendJobAcceptedSchema,
    { method: "POST", token, timeoutMs: 45_000 },
  );
}

/** Full transcript plus per-chunk metadata. */
export function getTranscript(
  videoId: string,
  token: string,
): Promise<BackendTranscript> {
  return requestJson(
    `/videos/${encodeURIComponent(videoId)}/transcript`,
    backendTranscriptSchema,
    { token },
  );
}

/**
 * Best-effort health check used to start a sleeping Render instance while the
 * upload response is being sent. Never throws.
 */
export async function warmUpWorker(): Promise<void> {
  const env = getBackendEnv();

  try {
    await fetch(`${env.FASTAPI_BASE_URL.replace(/\/+$/, "")}/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    // The polling loop retries the real call; warming up is optional.
  }
}
