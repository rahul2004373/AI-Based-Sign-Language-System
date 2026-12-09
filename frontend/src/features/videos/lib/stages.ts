import { UploadStageKey } from "@/generated/prisma/enums";

/**
 * The five pipeline steps shown on the upload page and video detail page.
 *
 * `order` is 1-based and maps to `VideoUploadStage.stageOrder`.
 * Keep labels short — they are also persisted to the database.
 */
export const PIPELINE_STAGES = [
  {
    key: UploadStageKey.UPLOAD_SUCCESSFUL,
    order: 1,
    label: "Upload successful",
    description: "Your video was received and stored securely.",
  },
  {
    key: UploadStageKey.CONVERTED_TO_MP3,
    order: 2,
    label: "Converted to MP3",
    description: "Audio is extracted from the video track.",
  },
  {
    key: UploadStageKey.SPEECH_TO_TEXT,
    order: 3,
    label: "Speech to text",
    description: "Speech is transcribed into a timestamped text file.",
  },
  {
    key: UploadStageKey.MAPPED_DICTIONARY,
    order: 4,
    label: "Mapped dictionary",
    description: "Words are mapped to sign language dictionary entries.",
  },
  {
    key: UploadStageKey.GENERATING_VIDEO,
    order: 5,
    label: "Generating video",
    description: "The signed video is rendered and packaged.",
  },
] as const;

export type PipelineStageDefinition = (typeof PIPELINE_STAGES)[number];

export const PIPELINE_STAGE_COUNT = PIPELINE_STAGES.length;
