"use client";

import { useState } from "react";
import { Check, Copy, FileText, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import type {
  TranscriptDTO,
  TranscriptState,
} from "@/features/videos/lib/types";
import { formatDateTime } from "@/lib/format";

function languageLabel(language: string | null) {
  if (!language || language.toLowerCase() === "unknown") {
    return "Auto-detected";
  }

  return language;
}

export function TranscriptCard({
  transcript,
  state,
}: {
  transcript: TranscriptDTO | null;
  state: TranscriptState;
}) {
  const [copied, setCopied] = useState(false);

  if (state === "none") return null;

  async function copyTranscript() {
    if (!transcript?.text) return;

    try {
      await navigator.clipboard.writeText(transcript.text);
      setCopied(true);
      toast.success("Transcript copied");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy the transcript");
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <FileText className="size-4 text-muted-foreground" aria-hidden />
              Transcript
            </CardTitle>
            <CardDescription>
              {state === "pending"
                ? "Transcribing the extracted audio with Sarvam AI…"
                : state === "empty"
                  ? "Speech-to-text finished with no spoken words."
                  : transcript
                    ? `${transcript.totalChunks} audio chunk${transcript.totalChunks === 1 ? "" : "s"} · updated ${formatDateTime(transcript.updatedAt)}`
                    : "Speech-to-text output."}
            </CardDescription>
          </div>

          <div className="flex items-center gap-2">
            {state === "ready" && transcript ? (
              <Badge variant="secondary">
                {languageLabel(transcript.language)}
              </Badge>
            ) : null}

            {state === "ready" && transcript ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={copyTranscript}
              >
                {copied ? (
                  <Check className="size-4" />
                ) : (
                  <Copy className="size-4" />
                )}
                {copied ? "Copied" : "Copy"}
              </Button>
            ) : null}
          </div>
        </div>
      </CardHeader>

      <CardContent aria-live="polite">
        {state === "pending" ? (
          <div className="flex items-center gap-2 rounded-lg border border-dashed px-4 py-6 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Waiting for speech-to-text to finish…
          </div>
        ) : null}

        {state === "empty" ? (
          <p className="rounded-lg border border-dashed px-4 py-6 text-sm text-muted-foreground">
            No speech was detected in this video.
          </p>
        ) : null}

        {state === "ready" && transcript ? (
          <ScrollArea className="max-h-[420px] rounded-lg border">
            <div className="whitespace-pre-wrap p-4 text-sm leading-6">
              {transcript.text}
            </div>
          </ScrollArea>
        ) : null}
      </CardContent>
    </Card>
  );
}
