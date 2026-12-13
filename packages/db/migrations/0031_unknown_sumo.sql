ALTER TABLE "daily_offers" ALTER COLUMN "category" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "offer_templates" DROP COLUMN "bag_count";--> statement-breakpoint
ALTER TABLE "offer_templates" DROP COLUMN "price";--> statement-breakpoint
ALTER TABLE "offer_templates" DROP COLUMN "category_label";