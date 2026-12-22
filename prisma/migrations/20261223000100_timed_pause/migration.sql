-- Timed pause (owner decision 2026-12-22): when set, a paused restaurant opens again by itself at this moment. NULL = paused until somebody switches it on.
ALTER TABLE "Restaurant" ADD COLUMN "pausedUntil" TIMESTAMPTZ(3);
