/**
 * Supabase Storage upload over XHR.
 *
 * `@supabase/storage-js` uploadToSignedUrl does the same PUT internally, but
 * only fetch is exposed in the browser, which has no upload-progress events.
 * Mirroring the request gives us a real progress bar.
 */
export class UploadAbortError extends Error {
  constructor() {
    super("Upload cancelled.");
    this.name = "UploadAbortError";
  }
}

function parseStorageError(xhr: XMLHttpRequest) {
  try {
    const payload = JSON.parse(xhr.responseText) as {
      message?: string;
      error?: string;
    };
    return payload.message ?? payload.error ?? `Upload failed (${xhr.status}).`;
  } catch {
    return `Upload failed (${xhr.status}).`;
  }
}

export function uploadFileToSignedUrl({
  signedUrl,
  file,
  signal,
  onProgress,
}: {
  signedUrl: string;
  file: File;
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new UploadAbortError());
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open("PUT", signedUrl, true);
    xhr.setRequestHeader("cache-control", "max-age=3600");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.setRequestHeader(
      "content-type",
      file.type || "application/octet-stream",
    );

    const handleAbort = () => xhr.abort();

    signal?.addEventListener("abort", handleAbort, { once: true });

    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable || !onProgress) return;
      onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
    };

    xhr.onload = () => {
      signal?.removeEventListener("abort", handleAbort);

      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
        return;
      }

      reject(new Error(parseStorageError(xhr)));
    };

    xhr.onerror = () => {
      signal?.removeEventListener("abort", handleAbort);
      reject(
        new Error(
          "Could not reach storage. Check your connection and try again.",
        ),
      );
    };

    xhr.onabort = () => {
      signal?.removeEventListener("abort", handleAbort);
      reject(new UploadAbortError());
    };

    xhr.send(file);
  });
}
