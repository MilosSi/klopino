CREATE TYPE "public"."trial_start_mode" AS ENUM('FIRST_PUBLISH', 'ACTIVATION');--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'CHAIN_TRIAL_CHANGE';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'VENUE_TRIAL_ADJUST';--> statement-breakpoint
ALTER TABLE "chains" ADD COLUMN "trial_days" integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE "chains" ADD COLUMN "trial_start_mode" "trial_start_mode" DEFAULT 'FIRST_PUBLISH' NOT NULL;--> statement-breakpoint
ALTER TABLE "venues" ADD COLUMN "trial_ends_at" timestamp with time zone;--> statement-breakpoint
-- BACKFILL (F9 D2): pre-F9 venues get trial_ends_at = created_at + platform
-- trial (30 days) so a future set-if-null start-mode trigger can never restart
-- a trial for a venue that predates the feature.
UPDATE "venues" SET "trial_ends_at" = "created_at" + interval '30 days' WHERE "trial_ends_at" IS NULL;