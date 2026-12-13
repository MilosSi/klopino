CREATE TYPE "public"."locale" AS ENUM('sr', 'en', 'ru');--> statement-breakpoint
ALTER TABLE "buyers" ADD COLUMN "locale" "locale" DEFAULT 'sr' NOT NULL;