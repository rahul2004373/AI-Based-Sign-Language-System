import type { UploadStageKey } from "@/generated/prisma/enums";

/**
 * The stages that make up the current pipeline.
 *
 * The worker only converts to MP3 and transcribes speech; the dictionary and
 * generated-video stages still exist in the database enum for future use but
 * are no longer created, triggered or displayed.
 *
 * `order` is 1-based and maps to `VideoUploadStage.stageOrder`.
 */
export const PIPELINE_STAGES = [
  {
    key: "UPLOAD_SUCCESSFUL",
    order: 1,
    label: "Upload successful",
    description: "Your video was received and stored securely.",
  },
  {
    key: "CONVERTED_TO_MP3",
    order: 2,
    label: "Converted to MP3",
    description: "Audio is extracted from the video with FFmpeg.",
  },
  {
    key: "SPEECH_TO_TEXT",
    order: 3,
    label: "Speech to text",
    description: "Speech is transcribed with Sarvam AI.",
  },
] as const satisfies ReadonlyArray<{
  key: UploadStageKey;
  order: number;
  label: string;
  description: string;
}>;

export type PipelineStageDefinition = (typeof PIPELINE_STAGES)[number];

export const PIPELINE_STAGE_COUNT = PIPELINE_STAGES.length;

export const ACTIVE_PIPELINE_STAGE_KEYS: ReadonlySet<UploadStageKey> = new Set(
  PIPELINE_STAGES.map((stage) => stage.key),
);

export function isActivePipelineStage(key: UploadStageKey): boolean {
  return ACTIVE_PIPELINE_STAGE_KEYS.has(key);
}
