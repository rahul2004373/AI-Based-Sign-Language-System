-- Migration: Add extracted MP3 audio and speech-to-text transcript fields to public.videos
-- Matches the updated Video model in schema.prisma.
-- Safe and idempotent to run in Supabase SQL Editor or psql.

ALTER TABLE public.videos
    ADD COLUMN IF NOT EXISTS audio_storage_bucket VARCHAR(120),
    ADD COLUMN IF NOT EXISTS audio_storage_path TEXT,
    ADD COLUMN IF NOT EXISTS audio_size_bytes BIGINT,
    ADD COLUMN IF NOT EXISTS duration_seconds DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS transcript_text TEXT,
    ADD COLUMN IF NOT EXISTS transcript_language VARCHAR(32),
    ADD COLUMN IF NOT EXISTS transcript_chunks JSONB;
