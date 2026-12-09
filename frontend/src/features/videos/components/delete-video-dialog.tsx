"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { deleteVideoAction } from "@/features/videos/actions";
import type { VideoDTO } from "@/features/videos/lib/types";

export function DeleteVideoDialog({
  video,
  open,
  onOpenChange,
  onDeleted,
  redirectTo,
}: {
  video: Pick<VideoDTO, "id" | "title">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: () => void;
  redirectTo?: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleDelete(event: React.MouseEvent<HTMLButtonElement>) {
    // Keep the dialog open while the request is in flight.
    event.preventDefault();
    setError(null);

    startTransition(async () => {
      const result = await deleteVideoAction({ videoId: video.id });

      if (!result.ok) {
        setError(result.error);
        toast.error("Could not delete video", { description: result.error });
        return;
      }

      toast.success("Video deleted");
      onOpenChange(false);
      onDeleted?.();

      if (redirectTo) {
        router.replace(redirectTo);
      }

      router.refresh();
    });
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !isPending && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{video.title}”?</AlertDialogTitle>
          <AlertDialogDescription>
            The video and its stored file will be permanently removed. This
            cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>

        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={handleDelete} disabled={isPending}>
            {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
            Delete video
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
