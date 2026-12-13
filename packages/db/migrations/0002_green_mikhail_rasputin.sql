ALTER TABLE "venues" ADD COLUMN "publishing_paused" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "venues" ADD COLUMN "deactivated" boolean DEFAULT false NOT NULL;