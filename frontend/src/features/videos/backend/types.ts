import type { z } from "zod";

import type {
  backendTranscriptSchema,
  backendVideoStatusSchema,
  backendJobAcceptedSchema,
} from "./schemas";

export type BackendVideoStatus = z.infer<typeof backendVideoStatusSchema>;
export type BackendVideoStage = BackendVideoStatus["stages"][number];
export type BackendTranscript = z.infer<typeof backendTranscriptSchema>;
export type BackendTranscriptChunk = BackendTranscript["chunks"][number];
export type BackendJobAccepted = z.infer<typeof backendJobAcceptedSchema>;
