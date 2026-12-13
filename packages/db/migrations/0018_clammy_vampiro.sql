ALTER TYPE "public"."audit_action" ADD VALUE 'DISPUTE_OVERRIDE_BUYER' BEFORE 'VENUE_SUSPEND';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'DISPUTE_OVERRIDE_VENUE' BEFORE 'VENUE_SUSPEND';--> statement-breakpoint
ALTER TYPE "public"."billing_item_type" ADD VALUE 'DISPUTE_CORRECTION_REVERSAL';--> statement-breakpoint
ALTER TABLE "disputes" ADD COLUMN "overridden_by" text;--> statement-breakpoint
ALTER TABLE "disputes" ADD COLUMN "overridden_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "disputes" ADD COLUMN "override_reason" text;--> statement-breakpoint
ALTER TABLE "disputes" ADD COLUMN "status_before_override" "dispute_status";