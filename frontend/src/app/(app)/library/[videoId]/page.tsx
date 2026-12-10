import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ArrowLeft, ExternalLink } from "lucide-react";

import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ProcessingPanel } from "@/features/videos/components/processing-panel";
import { VideoDetailActions } from "@/features/videos/components/video-detail-actions";
import { VideoStatusBadge } from "@/features/videos/components/video-status-badge";
import {
  getTranscriptForUser,
  getVideoForUser,
} from "@/features/videos/queries";
import { getSignedVideoUrl } from "@/features/videos/storage";
import { requireUser } from "@/lib/auth";
import { formatBytes, formatDateTime, truncateMiddle } from "@/lib/format";

export const metadata: Metadata = { title: "Video details" };

export const instant = false;

function DetailRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium">{children}</dd>
    </div>
  );
}

export default async function VideoDetailPage({
  params,
}: {
  params: Promise<{ videoId: string }>;
}) {
  const { videoId } = await params;

  // Read the clock-dependent session only at request time (see the app layout).
  await connection();

  const user = await requireUser();
  const [video, transcript] = await Promise.all([
    getVideoForUser(user.id, videoId),
    getTranscriptForUser(user.id, videoId),
  ]);

  if (!video) notFound();

  const signedUrl = await getSignedVideoUrl(video);

  const sttStage = video.stages.find(
    (stage) => stage.key === "SPEECH_TO_TEXT",
  );

  const transcriptState = transcript
    ? "ready"
    : sttStage?.status === "COMPLETED"
      ? "empty"
      : video.status === "FAILED" || sttStage?.status === "FAILED"
        ? "none"
        : "pending";

  return (
    <div className="space-y-6">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2">
          <Link href="/library">
            <ArrowLeft className="size-4" />
            Back to library
          </Link>
        </Button>

        <PageHeader
          title={video.title}
          description={video.originalFilename}
          actions={<VideoDetailActions video={video} />}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Card className="overflow-hidden">
            <div className="aspect-video w-full bg-black">
              {signedUrl ? (
                <video
                  controls
                  preload="metadata"
                  src={signedUrl}
                  className="size-full"
                />
              ) : (
                <div className="flex size-full flex-col items-center justify-center gap-1 px-4 text-center">
                  <p className="text-sm text-white/70">
                    Preview unavailable
                  </p>
                  <p className="text-xs text-white/40">
                    Check the Supabase storage configuration.
                  </p>
                </div>
              )}
            </div>

            <CardContent className="space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <VideoStatusBadge status={video.status} />
                <span className="text-xs text-muted-foreground">
                  Uploaded {formatDateTime(video.createdAt)}
                </span>
              </div>

              {video.description ? (
                <p className="text-sm text-muted-foreground">
                  {video.description}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground italic">
                  No description.
                </p>
              )}
            </CardContent>
          </Card>

          <ProcessingPanel
            key={`${video.id}-${video.updatedAt}`}
            video={video}
            transcript={transcript}
            transcriptState={transcriptState}
          />
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="space-y-3">
                <DetailRow label="File">{video.originalFilename}</DetailRow>
                <DetailRow label="Format">
                  {video.mimeType.replace("video/", "").toUpperCase()}
                </DetailRow>
                <DetailRow label="Size">
                  {formatBytes(video.sizeBytes)}
                </DetailRow>
                <DetailRow label="Steps">
                  {
                    video.stages.filter((stage) => stage.status === "COMPLETED")
                      .length
                  }
                  /{video.stages.length} complete
                </DetailRow>
                <DetailRow label="Created">
                  {formatDateTime(video.createdAt)}
                </DetailRow>
                <DetailRow label="Updated">
                  {formatDateTime(video.updatedAt)}
                </DetailRow>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Storage</CardTitle>
              <CardDescription>Original file in Supabase Storage.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <dl className="space-y-3">
                <DetailRow label="Bucket">{video.storageBucket}</DetailRow>
                <DetailRow label="Path">
                  <span
                    className="block max-w-[220px] truncate"
                    title={video.storagePath}
                  >
                    {truncateMiddle(video.storagePath, 34)}
                  </span>
                </DetailRow>
              </dl>

              <Button asChild variant="outline" size="sm" className="w-full">
                <a
                  href={signedUrl ?? "#"}
                  target="_blank"
                  rel="noreferrer"
                  aria-disabled={!signedUrl}
                  className={signedUrl ? undefined : "pointer-events-none opacity-50"}
                >
                  <ExternalLink className="size-4" />
                  Open original
                </a>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
