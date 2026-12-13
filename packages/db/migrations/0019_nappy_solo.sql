ALTER TYPE "public"."audit_action" ADD VALUE 'CHAIN_PRICING_CHANGE';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'CHAIN_INVITE_RESENT';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'CHAIN_OWNER_RESET_SENT';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'CHAIN_TERMINATE';--> statement-breakpoint
ALTER TYPE "public"."chain_status" ADD VALUE 'TERMINATED';--> statement-breakpoint
CREATE TABLE "chain_pricing" (
	"id" uuid PRIMARY KEY NOT NULL,
	"chain_id" uuid NOT NULL,
	"bag_fee" integer NOT NULL,
	"monthly_fee_per_venue" integer NOT NULL,
	"valid_from_period" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "password_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chain_pricing" ADD CONSTRAINT "chain_pricing_chain_id_chains_id_fk" FOREIGN KEY ("chain_id") REFERENCES "public"."chains"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chain_pricing_chain_period_unique" ON "chain_pricing" USING btree ("chain_id","valid_from_period") WHERE "chain_pricing"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "chain_pricing_chain_id_idx" ON "chain_pricing" USING btree ("chain_id");--> statement-breakpoint
-- BACKFILL: one pricing row per existing chain, effective from the chain's
-- creation period (UTC, matching billingPeriodOf) — so resolution never has to
-- fall back to the legacy chains columns for pre-migration chains. App-side ids
-- are uuidv7; a one-off SQL backfill uses gen_random_uuid(), which is fine —
-- ordering comes from valid_from_period, never from the id.
INSERT INTO "chain_pricing" ("id", "chain_id", "bag_fee", "monthly_fee_per_venue", "valid_from_period")
SELECT gen_random_uuid(), "id", "bag_fee", "monthly_fee_per_venue", to_char("created_at" AT TIME ZONE 'UTC', 'YYYY-MM')
FROM "chains";--> statement-breakpoint
-- BACKFILL: every pre-existing account chose its password at creation (the
-- invite flow ships only now), so password_set_at = created_at — otherwise a
-- NULL would lie that old accounts were never activated.
UPDATE "users" SET "password_set_at" = "created_at";
