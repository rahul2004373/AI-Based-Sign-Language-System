"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { updateVideoAction } from "@/features/videos/actions";
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_TITLE_LENGTH,
} from "@/features/videos/schemas";
import type { VideoDTO } from "@/features/videos/lib/types";

type EditVideoDialogProps = {
  video: VideoDTO;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: (video: VideoDTO) => void;
};

/**
 * Keyed on `open` so the form remounts with fresh values each time the dialog
 * opens. That is cheaper and more predictable than syncing state in an effect.
 */
export function EditVideoDialog(props: EditVideoDialogProps) {
  return (
    <EditVideoDialogContent
      key={props.open ? "open" : "closed"}
      {...props}
    />
  );
}

function EditVideoDialogContent({
  video,
  open,
  onOpenChange,
  onSaved,
}: EditVideoDialogProps) {
  const [title, setTitle] = useState(video.title);
  const [description, setDescription] = useState(video.description ?? "");
  const [titleError, setTitleError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleOpenChange(nextOpen: boolean) {
    if (isPending) return;
    onOpenChange(nextOpen);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const trimmedTitle = title.trim();

    if (!trimmedTitle) {
      setTitleError("Give your video a title.");
      return;
    }

    setTitleError(null);

    startTransition(async () => {
      const result = await updateVideoAction({
        videoId: video.id,
        title: trimmedTitle,
        description: description.trim() || undefined,
      });

      if (!result.ok) {
        setFormError(result.error);
        toast.error("Could not save changes", { description: result.error });
        return;
      }

      onSaved?.(result.data);
      toast.success("Video updated");
      onOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit video details</DialogTitle>
          <DialogDescription>
            Only the title and description can be changed. The video file stays
            untouched.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate>
          <FieldGroup>
            {formError ? (
              <Alert variant="destructive">
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            ) : null}

            <Field data-invalid={Boolean(titleError)}>
              <FieldLabel htmlFor="edit-title">Title</FieldLabel>
              <Input
                id="edit-title"
                value={title}
                maxLength={MAX_TITLE_LENGTH}
                onChange={(event) => setTitle(event.target.value)}
                aria-invalid={Boolean(titleError)}
                disabled={isPending}
              />
              <FieldError>{titleError}</FieldError>
            </Field>

            <Field>
              <FieldLabel htmlFor="edit-description">Description</FieldLabel>
              <Textarea
                id="edit-description"
                value={description}
                rows={4}
                maxLength={MAX_DESCRIPTION_LENGTH}
                onChange={(event) => setDescription(event.target.value)}
                disabled={isPending}
              />
              <FieldDescription>
                {description.length}/{MAX_DESCRIPTION_LENGTH} characters
              </FieldDescription>
            </Field>
          </FieldGroup>

          <DialogFooter className="mt-6">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
