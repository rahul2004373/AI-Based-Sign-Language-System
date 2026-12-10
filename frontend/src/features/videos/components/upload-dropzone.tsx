"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  CloudUpload,
  FileVideo,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import {
  createUploadTargetAction,
  finalizeUploadAction,
  tickPipelineAction,
} from "@/features/videos/actions";
import {
  UploadAbortError,
  uploadFileToSignedUrl,
} from "@/features/videos/lib/upload";
import type { VideoDTO } from "@/features/videos/lib/types";
import { MAX_TITLE_LENGTH } from "@/features/videos/schemas";
import {
  MAX_VIDEO_SIZE_BYTES,
  MAX_VIDEO_SIZE_MB,
  VIDEO_EXTENSIONS,
  VIDEO_MIME_TYPES,
  type VideoMimeType,
} from "@/lib/constants";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";

type Phase = "idle" | "selected" | "uploading" | "finalizing" | "done";

const ACCEPT = [...VIDEO_MIME_TYPES, ".mp4", ".mov", ".webm"].join(",");

function resolveMimeType(file: File): VideoMimeType | null {
  if ((VIDEO_MIME_TYPES as readonly string[]).includes(file.type)) {
    return file.type as VideoMimeType;
  }

  const extension = file.name.split(".").pop()?.toLowerCase();

  const match = (Object.entries(VIDEO_EXTENSIONS) as [VideoMimeType, string][]).find(
    ([, ext]) => ext === extension,
  );

  return match ? match[0] : null;
}

function titleFromFilename(name: string) {
  return name
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TITLE_LENGTH);
}

export function UploadDropzone() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [mimeType, setMimeType] = useState<VideoMimeType | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [video, setVideo] = useState<VideoDTO | null>(null);

  const isBusy = phase === "uploading" || phase === "finalizing";

  const acceptFile = useCallback((nextFile: File) => {
    const resolvedMime = resolveMimeType(nextFile);

    if (!resolvedMime) {
      toast.error("Unsupported file type", {
        description: "Upload an MP4, MOV or WebM video.",
      });
      return;
    }

    if (nextFile.size > MAX_VIDEO_SIZE_BYTES) {
      toast.error("File is too large", {
        description: `The limit is ${MAX_VIDEO_SIZE_MB} MB (this file is ${formatBytes(nextFile.size)}).`,
      });
      return;
    }

    setFile(nextFile);
    setMimeType(resolvedMime);
    setTitle(titleFromFilename(nextFile.name));
    setError(null);
    setTitleError(null);
    setPhase("selected");
  }, []);

  function handleInputChange(event: React.ChangeEvent<HTMLInputElement>) {
    const nextFile = event.target.files?.[0];
    if (nextFile) acceptFile(nextFile);
    event.target.value = "";
  }

  function handleDrop(event: React.DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setIsDragging(false);

    if (isBusy) return;

    const nextFile = event.dataTransfer.files?.[0];
    if (nextFile) acceptFile(nextFile);
  }

  function reset() {
    abortRef.current?.abort();
    abortRef.current = null;
    setFile(null);
    setMimeType(null);
    setTitle("");
    setDescription("");
    setProgress(0);
    setError(null);
    setTitleError(null);
    setVideo(null);
    setPhase("idle");
  }

  async function handleUpload() {
    if (!file || !mimeType) return;

    const trimmedTitle = title.trim();

    if (!trimmedTitle) {
      setTitleError("Give your video a title.");
      return;
    }

    setTitleError(null);
    setError(null);
    setProgress(0);
    setPhase("uploading");

    const controller = new AbortController();
    abortRef.current = controller;

    let targetVideoId: string | null = null;
    let uploaded = false;

    try {
      const target = await createUploadTargetAction({
        fileName: file.name,
        mimeType,
        sizeBytes: file.size,
      });

      if (!target.ok) throw new Error(target.error);

      targetVideoId = target.data.videoId;

      await uploadFileToSignedUrl({
        signedUrl: target.data.signedUrl,
        file,
        signal: controller.signal,
        onProgress: setProgress,
      });

      uploaded = true;

      if (controller.signal.aborted) throw new UploadAbortError();

      setPhase("finalizing");

      const finalized = await finalizeUploadAction({
        videoId: target.data.videoId,
        storagePath: target.data.storagePath,
        originalFilename: file.name,
        mimeType,
        sizeBytes: file.size,
        title: trimmedTitle,
        description: description.trim() || undefined,
      });

      if (!finalized.ok) throw new Error(finalized.error);

      setVideo(finalized.data);
      setPhase("done");
      toast.success("Upload complete", {
        description: "Continuing on the video page…",
      });
      router.replace(`/library/${finalized.data.id}`);
    } catch (uploadError) {
      if (uploadError instanceof UploadAbortError) {
        toast.info("Upload cancelled");
        setProgress(0);
        setPhase("selected");
        return;
      }

      // The bytes may already be stored and the row created even if the
      // finalize response was lost (server restart, dropped request). Check
      // for the video before showing an error and resume on its page.
      if (uploaded && targetVideoId) {
        const snapshot = await tickPipelineAction({
          videoId: targetVideoId,
        }).catch(() => null);

        if (snapshot?.ok) {
          setVideo(snapshot.data.video);
          setPhase("done");
          toast.success("Upload complete", {
            description: "Continuing processing on the video page.",
          });
          router.replace(`/library/${snapshot.data.video.id}`);
          return;
        }
      }

      const message =
        uploadError instanceof Error
          ? uploadError.message
          : "Upload failed. Please try again.";

      setError(message);
      setProgress(0);
      setPhase("selected");
      toast.error("Upload failed", { description: message });
    } finally {
      abortRef.current = null;
    }
  }

  const fileSizeLabel = useMemo(
    () => (file ? formatBytes(file.size) : ""),
    [file],
  );

  if (phase === "done" && video) {
    return (
      <Card>
        <CardContent className="flex flex-col items-start gap-3 p-6">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Upload complete — opening your video…
          </div>
          <p className="text-sm text-muted-foreground">{video.title}</p>
          <Button asChild variant="outline" size="sm">
            <Link href={`/library/${video.id}`}>
              Open video
              <ArrowRight className="size-4" />
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="space-y-5 p-5 sm:p-6">
        {phase === "idle" ? (
          <label
            htmlFor="video-file"
            onDragOver={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={cn(
              "flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors",
              isDragging
                ? "border-primary bg-primary/5"
                : "border-border hover:border-primary/40 hover:bg-muted/40",
            )}
          >
            <div className="flex size-12 items-center justify-center rounded-full bg-muted">
              <CloudUpload className="size-6 text-muted-foreground" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium">
                Drag and drop your video here
              </p>
              <p className="text-xs text-muted-foreground">
                or click to browse files
              </p>
            </div>
            <p className="text-xs text-muted-foreground">
              MP4, MOV or WebM · up to {MAX_VIDEO_SIZE_MB} MB
            </p>
            <Input
              ref={inputRef}
              id="video-file"
              type="file"
              accept={ACCEPT}
              className="sr-only"
              onChange={handleInputChange}
            />
          </label>
        ) : null}

        {phase !== "idle" && file ? (
          <div className="space-y-5">
            <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-md bg-background">
                <FileVideo className="size-5 text-muted-foreground" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{file.name}</p>
                <p className="text-xs text-muted-foreground">
                  {fileSizeLabel} · {mimeType ? VIDEO_EXTENSIONS[mimeType].toUpperCase() : ""}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Remove selected file"
                onClick={reset}
                disabled={isBusy}
              >
                <X className="size-4" />
              </Button>
            </div>

            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}

            {phase === "selected" ? (
              <FieldGroup>
                <Field data-invalid={Boolean(titleError)}>
                  <FieldLabel htmlFor="video-title">Title</FieldLabel>
                  <Input
                    id="video-title"
                    value={title}
                    maxLength={MAX_TITLE_LENGTH}
                    onChange={(event) => setTitle(event.target.value)}
                    aria-invalid={Boolean(titleError)}
                  />
                  <FieldError>{titleError}</FieldError>
                </Field>

                <Field>
                  <FieldLabel htmlFor="video-description">
                    Description{" "}
                    <span className="font-normal text-muted-foreground">
                      (optional)
                    </span>
                  </FieldLabel>
                  <Textarea
                    id="video-description"
                    value={description}
                    rows={3}
                    maxLength={1000}
                    placeholder="What is this recording about?"
                    onChange={(event) => setDescription(event.target.value)}
                  />
                  <FieldDescription>
                    {description.length}/1000 characters
                  </FieldDescription>
                </Field>

                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={handleUpload}>
                    <Upload className="size-4" />
                    Upload video
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => inputRef.current?.click()}
                  >
                    Choose another file
                  </Button>
                  <Input
                    ref={inputRef}
                    type="file"
                    accept={ACCEPT}
                    className="sr-only"
                    onChange={handleInputChange}
                  />
                </div>
              </FieldGroup>
            ) : null}

            {isBusy ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">
                    {phase === "uploading"
                      ? "Uploading to Supabase Storage…"
                      : "Saving video record…"}
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {phase === "uploading" ? `${progress}%` : ""}
                  </span>
                </div>
                <Progress
                  value={phase === "finalizing" ? 100 : progress}
                  className="h-2"
                />
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={phase === "finalizing"}
                    onClick={() => abortRef.current?.abort()}
                  >
                    {phase === "finalizing" ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : null}
                    Cancel
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
