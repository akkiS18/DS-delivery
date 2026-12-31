-- The administrator closes a restaurant for some days, e.g. for New Year (owner request 2026-12-31). Additive only: isPaused / pausedUntil still decide
-- everything, this is only the reason shown next to them (HOLIDAY | REPAIR | OTHER; NULL = the restaurant's own pause).
ALTER TABLE "Restaurant" ADD COLUMN "pauseReason" TEXT;
