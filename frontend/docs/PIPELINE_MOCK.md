# Mocked pipeline

The UI contract is the five `VideoUploadStage` rows in Postgres. Until the
FastAPI worker exists, those rows are advanced by a deterministic clock-based
mock in `src/features/videos/pipeline.ts`.

## How it works

- Stage 1 (`UPLOAD_SUCCESSFUL`) is completed by `finalizeUploadAction`; its
  `startedAt` is the clock anchor.
- Stages 2–5 each take `PIPELINE_MOCK_STAGE_SECONDS` seconds, back to back.
- `advanceVideoPipeline(videoId, userId)` derives each stage's
  status/progress/timestamps purely from `now - anchor`, writes only the rows
  that changed, and recomputes `Video.status`:
  - any stage `FAILED` → `FAILED`
  - all stages `COMPLETED` → `COMPLETED`
  - otherwise if any `RUNNING`/`COMPLETED` → `PROCESSING`
  - otherwise → `UPLOADED`
- Ticks are idempotent: calling twice in the same window writes nothing the
  second time.
- The browser polls `tickPipelineAction` every 1.2 s while the detail page or
  the post-upload stepper is visible. No timers or cron jobs run on the server.
- `restartVideoPipeline` resets stages to `PENDING`, re-completes stage 1 with a
  fresh `startedAt`, and sets the video to `PROCESSING`.
- The mock never overwrites a stage already marked `FAILED`.

`PIPELINE_MOCK_STAGE_SECONDS` (default `4`) controls the pace. With the default,
a full run takes 16 seconds.

## Why a mock is safe here

The stepper only reads rows. Swapping the mock for a real worker means changing
who writes those rows — no component changes.

## Replacing it with the FastAPI worker

1. Deploy the worker and give it its own DB credentials (not the anon key).
2. On upload finalisation, enqueue a job (Supabase queue table, Redis, SQS, …)
   with `videoId` and `storagePath`, or have the worker watch new rows.
3. The worker writes each stage as it progresses:
   ```sql
   update video_upload_stages
      set status = 'RUNNING', progress = 20, started_at = now()
    where video_id = $1 and stage_key = 'CONVERTED_TO_MP3';

   update video_upload_stages
      set status = 'COMPLETED', progress = 100,
          completed_at = now(), message = 'audio.mp3 written'
    where video_id = $1 and stage_key = 'CONVERTED_TO_MP3';
   ```
   and updates `videos.status`.
4. Write outputs to Storage and store their paths (add columns if needed).
5. Remove the polling:
   - delete `tickPipelineAction` (or make it a no-op) from
     `src/features/videos/actions.ts`
   - remove the `tickPipelineAction` loop from
     `src/features/videos/components/pipeline-stepper.tsx`
   - optionally replace polling with Supabase Realtime on
     `video_upload_stages`.
6. Delete `src/features/videos/pipeline.ts` and `PIPELINE_MOCK_STAGE_SECONDS`
   from env once nothing references them.

## Error semantics the worker should follow

- Set `status = 'FAILED'` and `error_message` on the failing stage; the UI shows
  it in red and stops polling when the video status becomes `FAILED`.
- Leave later stages `PENDING`.
- Use `message` for short human-readable success notes ("Wrote 42 cues").
