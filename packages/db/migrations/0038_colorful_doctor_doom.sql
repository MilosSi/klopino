ALTER TABLE "venues" ADD COLUMN "trial_started_at" timestamp with time zone;--> statement-breakpoint
-- BACKFILL (F9 billing fix, 2026-08-24): a venue whose trial-decision trigger
-- already fired (trial_ends_at is set — even to a past date) must not have
-- that trigger re-fire (the FIRST_PUBLISH set-if-null check now guards on
-- trial_started_at). created_at is a best-effort start marker; this column is
-- a consumed-trigger flag, not a billing input.
UPDATE "venues" SET "trial_started_at" = "created_at" WHERE "trial_ends_at" IS NOT NULL AND "trial_started_at" IS NULL;