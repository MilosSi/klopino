ALTER TYPE "public"."audit_action" ADD VALUE 'BUYER_STRIKE_REMOVE';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'BUYER_AUTO_BAN';--> statement-breakpoint
ALTER TABLE "audit_events" ALTER COLUMN "actor_user_id" DROP NOT NULL;