CREATE TYPE "public"."publish_mode" AS ENUM('AUTO', 'MANUAL');--> statement-breakpoint
ALTER TABLE "offer_templates" ADD COLUMN "publish_mode" "publish_mode" DEFAULT 'AUTO' NOT NULL;