ALTER TABLE "buyers" ADD COLUMN "notifications_seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "push_events" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "push_events" ADD COLUMN "body" text;