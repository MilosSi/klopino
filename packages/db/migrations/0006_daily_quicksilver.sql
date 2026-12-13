ALTER TYPE "public"."audit_action" ADD VALUE 'CHAIN_UPDATE';--> statement-breakpoint
ALTER TABLE "chains" ADD COLUMN "logo_key" text;--> statement-breakpoint
ALTER TABLE "chains" ADD COLUMN "contact_email" text;--> statement-breakpoint
ALTER TABLE "chains" ADD COLUMN "contact_phone" text;