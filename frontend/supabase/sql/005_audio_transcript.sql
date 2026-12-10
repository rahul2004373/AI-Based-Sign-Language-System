-- ---------------------------------------------------------------------------
-- 005 · Worker-owned audio + transcript columns
-- ---------------------------------------------------------------------------
-- Copy of backend/migrations/001_add_audio_and_transcript.sql.
--
-- The FastAPI worker writes these columns after MP3 extraction and
-- speech-to-text. They are intentionally NOT modelled in prisma/schema.prisma
-- (the supplied schema is authoritative), so the frontend reads transcripts
-- through one documented raw query in src/features/videos/queries.ts.
--
-- Safe to re-run: every ADD COLUMN is idempotent.
-- ---------------------------------------------------------------------------

alter table public.videos
    add column if not exists audio_storage_bucket varchar(120),
    add column if not exists audio_storage_path text,
    add column if not exists audio_size_bytes bigint,
    add column if not exists duration_seconds double precision,
    add column if not exists transcript_text text,
    add column if not exists transcript_language varchar(32),
    add column if not exists transcript_chunks jsonb;
