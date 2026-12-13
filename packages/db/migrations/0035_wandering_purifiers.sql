CREATE TYPE "public"."fee_model" AS ENUM('FIXED', 'PERCENT');--> statement-breakpoint
ALTER TABLE "chain_pricing" ALTER COLUMN "bag_fee" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "chain_pricing" ADD COLUMN "fee_model" "fee_model" DEFAULT 'FIXED' NOT NULL;--> statement-breakpoint
ALTER TABLE "chain_pricing" ADD COLUMN "bag_fee_percent_bp" integer;--> statement-breakpoint
ALTER TABLE "chain_pricing" ADD CONSTRAINT "chain_pricing_fee_model_shape" CHECK (("chain_pricing"."fee_model" = 'FIXED' AND "chain_pricing"."bag_fee" IS NOT NULL AND "chain_pricing"."bag_fee" > 0 AND "chain_pricing"."bag_fee_percent_bp" IS NULL) OR ("chain_pricing"."fee_model" = 'PERCENT' AND "chain_pricing"."bag_fee_percent_bp" BETWEEN 1 AND 10000 AND "chain_pricing"."bag_fee" IS NULL));