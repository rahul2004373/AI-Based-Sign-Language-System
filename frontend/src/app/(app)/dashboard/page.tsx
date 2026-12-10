import Link from "next/link";
import type { Metadata } from "next";
import { connection } from "next/server";
import {
  ArrowRight,
  CircleCheck,
  Film,
  HardDrive,
  Loader,
  Upload,
} from "lucide-react";

import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { VideoStatusBadge } from "@/features/videos/components/video-status-badge";
import { getDashboardData } from "@/features/videos/queries";
import { requireUser } from "@/lib/auth";
import { formatBytes, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboard" };

export const instant = false;

export default async function DashboardPage() {
  await connection();

  const user = await requireUser();
  const { summary, recent } = await getDashboardData(user.id);

  const inProgress = summary.processing + summary.uploaded;

  const stats = [
    {
      label: "Total videos",
      value: String(summary.total),
      hint: summary.total === 0 ? "Upload your first video" : "In your library",
      icon: Film,
    },
    {
      label: "Completed",
      value: String(summary.completed),
      hint: "Ready to review",
      icon: CircleCheck,
    },
    {
      label: "In progress",
      value: String(inProgress),
      hint: summary.failed > 0 ? `${summary.failed} failed` : "Pipeline running",
      icon: Loader,
    },
    {
      label: "Storage used",
      value: formatBytes(summary.totalBytes),
      hint: "Source videos in Supabase Storage",
      icon: HardDrive,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome${user.fullName ? `, ${user.fullName.split(" ")[0]}` : ""}`}
        description="Track your uploads and see where each video is in the pipeline."
        actions={
          <Button asChild>
            <Link href="/upload">
              <Upload className="size-4" />
              Upload video
            </Link>
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <CardContent className="flex items-start justify-between gap-3 p-5">
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">{stat.label}</p>
                <p className="text-2xl font-semibold tracking-tight">
                  {stat.value}
                </p>
                <p className="text-xs text-muted-foreground">{stat.hint}</p>
              </div>
              <div className="flex size-9 items-center justify-center rounded-lg bg-muted">
                <stat.icon className="size-4 text-muted-foreground" />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="flex-row items-start justify-between gap-2 space-y-0">
          <div className="space-y-1">
            <CardTitle className="text-base">Recent uploads</CardTitle>
            <CardDescription>The five newest videos in your library.</CardDescription>
          </div>
          <Button asChild variant="ghost" size="sm">
            <Link href="/library">
              View all
              <ArrowRight className="size-4" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent>
          {recent.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-10 text-center">
              <p className="text-sm font-medium">No uploads yet</p>
              <p className="max-w-sm text-xs text-muted-foreground">
                Upload a video to see the conversion pipeline in action.
              </p>
              <Button asChild size="sm" className="mt-2">
                <Link href="/upload">Upload a video</Link>
              </Button>
            </div>
          ) : (
            <ul className="divide-y">
              {recent.map((video) => (
                <li key={video.id}>
                  <Link
                    href={`/library/${video.id}`}
                    className={cn(
                      "flex flex-wrap items-center gap-3 py-3 transition-colors first:pt-0 last:pb-0",
                      "hover:bg-muted/40",
                    )}
                  >
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-muted/40">
                      <Film className="size-4 text-muted-foreground" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {video.title}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {formatBytes(video.sizeBytes)} ·{" "}
                        {formatDate(video.createdAt)}
                      </p>
                    </div>
                    <VideoStatusBadge status={video.status} />
                    <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
