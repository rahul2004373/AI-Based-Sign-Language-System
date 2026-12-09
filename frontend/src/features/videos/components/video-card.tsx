"use client";

import Link from "next/link";
import { useState } from "react";
import { Ellipsis, FileVideo, Pencil, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DeleteVideoDialog } from "@/features/videos/components/delete-video-dialog";
import { EditVideoDialog } from "@/features/videos/components/edit-video-dialog";
import { VideoStatusBadge } from "@/features/videos/components/video-status-badge";
import type { VideoDTO } from "@/features/videos/lib/types";
import { formatBytes, formatDate } from "@/lib/format";

export function VideoCard({ video }: { video: VideoDTO }) {
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const completedStages = video.stages.filter(
    (stage) => stage.status === "COMPLETED",
  ).length;

  return (
    <>
      <Card className="group overflow-hidden transition-shadow hover:shadow-md">
        <Link
          href={`/library/${video.id}`}
          className="block outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="relative aspect-video overflow-hidden border-b bg-gradient-to-br from-muted via-muted/50 to-background">
            <div className="absolute inset-0 flex items-center justify-center">
              <FileVideo className="size-9 text-muted-foreground/40 transition-transform group-hover:scale-105" />
            </div>
            <div className="absolute left-2 top-2">
              <VideoStatusBadge status={video.status} />
            </div>
            <span className="absolute bottom-2 right-2 rounded-full bg-background/80 px-2 py-0.5 text-[11px] text-muted-foreground backdrop-blur">
              {completedStages}/{video.stages.length} steps
            </span>
          </div>
        </Link>

        <CardHeader className="gap-1 p-4 pb-2">
          <div className="flex items-start justify-between gap-2">
            <Link href={`/library/${video.id}`} className="min-w-0 flex-1">
              <CardTitle className="truncate text-sm font-medium hover:underline">
                {video.title}
              </CardTitle>
            </Link>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Actions for ${video.title}`}
                >
                  <Ellipsis className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem asChild>
                  <Link href={`/library/${video.id}`}>View details</Link>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setEditOpen(true)}>
                  <Pencil />
                  Edit details
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => setDeleteOpen(true)}
                >
                  <Trash2 />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <CardDescription className="truncate text-xs">
            {video.originalFilename}
          </CardDescription>
        </CardHeader>

        <CardContent className="flex items-center justify-between p-4 pt-0 text-xs text-muted-foreground">
          <span>{formatBytes(video.sizeBytes)}</span>
          <span>{formatDate(video.createdAt)}</span>
        </CardContent>
      </Card>

      <EditVideoDialog
        video={video}
        open={editOpen}
        onOpenChange={setEditOpen}
      />

      <DeleteVideoDialog
        video={video}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
      />
    </>
  );
}
