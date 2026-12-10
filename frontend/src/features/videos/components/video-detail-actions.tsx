"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { DeleteVideoDialog } from "@/features/videos/components/delete-video-dialog";
import { EditVideoDialog } from "@/features/videos/components/edit-video-dialog";
import { restartPipelineAction } from "@/features/videos/actions";
import type { VideoDTO } from "@/features/videos/lib/types";

export function VideoDetailActions({ video }: { video: VideoDTO }) {
  const router = useRouter();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [isRestarting, startRestart] = useTransition();

  const canRerun = video.status !== "PROCESSING";

  function handleRestart() {
    startRestart(async () => {
      const result = await restartPipelineAction({ videoId: video.id });

      if (!result.ok) {
        toast.error("Could not restart the pipeline", {
          description: result.error,
        });
        return;
      }

      toast.success("Pipeline restarted");
      router.refresh();
    });
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
        <Pencil className="size-4" />
        Edit
      </Button>

      <Button
        variant="outline"
        size="sm"
        onClick={handleRestart}
        disabled={!canRerun || isRestarting}
      >
        {isRestarting ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <RotateCcw className="size-4" />
        )}
        Reprocess
      </Button>

      <Button
        variant="destructive"
        size="sm"
        onClick={() => setDeleteOpen(true)}
      >
        <Trash2 className="size-4" />
        Delete
      </Button>

      <EditVideoDialog
        video={video}
        open={editOpen}
        onOpenChange={setEditOpen}
      />

      <DeleteVideoDialog
        video={video}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        redirectTo="/library"
      />
    </>
  );
}
