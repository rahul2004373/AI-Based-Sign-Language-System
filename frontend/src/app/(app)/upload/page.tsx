import type { Metadata } from "next";

import { PageHeader } from "@/components/app/page-header";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { UploadDropzone } from "@/features/videos/components/upload-dropzone";
import { PIPELINE_STAGES } from "@/features/videos/lib/stages";
import { MAX_VIDEO_SIZE_MB } from "@/lib/constants";

export const metadata: Metadata = { title: "Upload Video" };

export default function UploadPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Upload Video"
        description={`Add an MP4, MOV or WebM video up to ${MAX_VIDEO_SIZE_MB} MB. Processing starts automatically once the upload completes.`}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <UploadDropzone />

        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="text-base">What happens next</CardTitle>
            <CardDescription>
              Each upload runs through three stages.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ol className="space-y-4">
              {PIPELINE_STAGES.map((stage) => (
                <li key={stage.key} className="flex gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium text-muted-foreground">
                    {stage.order}
                  </span>
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium">{stage.label}</p>
                    <p className="text-xs text-muted-foreground">
                      {stage.description}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
