CREATE TYPE "public"."venue_cancel_reason" AS ENUM('SOLD_OUT_OFFLINE', 'VENUE_CLOSED', 'NO_SURPLUS_TODAY', 'STAFF_ERROR', 'OTHER');--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "cancellation_reason" "venue_cancel_reason";--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "cancellation_note" text;