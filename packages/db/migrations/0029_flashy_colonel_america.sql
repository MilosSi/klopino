CREATE TYPE "public"."bag_category" AS ENUM('STANDARD', 'PREMIUM', 'GURMAN');--> statement-breakpoint
CREATE TABLE "offer_template_lines" (
	"id" uuid PRIMARY KEY NOT NULL,
	"template_id" uuid NOT NULL,
	"category" "bag_category" NOT NULL,
	"bag_count" integer NOT NULL,
	"price" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "offer_template_lines_bag_count_pos" CHECK ("offer_template_lines"."bag_count" >= 1),
	CONSTRAINT "offer_template_lines_price_pos" CHECK ("offer_template_lines"."price" >= 1)
);
--> statement-breakpoint
CREATE TABLE "bag_category_limits" (
	"category" "bag_category" PRIMARY KEY NOT NULL,
	"min_price" integer NOT NULL,
	"max_price" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "bag_category_limits_range_ordered" CHECK ("bag_category_limits"."min_price" <= "bag_category_limits"."max_price")
);
--> statement-breakpoint
ALTER TABLE "daily_offers" ADD COLUMN "category" "bag_category" DEFAULT 'STANDARD' NOT NULL;--> statement-breakpoint
ALTER TABLE "offer_template_lines" ADD CONSTRAINT "offer_template_lines_template_id_offer_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."offer_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "offer_template_lines_one_per_category" ON "offer_template_lines" USING btree ("template_id","category") WHERE "offer_template_lines"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "daily_offers_venue_day_category" ON "daily_offers" USING btree ("venue_id","date","category") WHERE "daily_offers"."deleted_at" is null;--> statement-breakpoint
-- SEED (F10 D2): platform price ranges per category — authoritative for every
-- environment; admin-editable in the DB afterwards (F4 pattern). Idempotent so
-- a re-run (or an env where dev-seed already upserted them) never conflicts.
INSERT INTO "bag_category_limits" ("category", "min_price", "max_price", "created_at", "updated_at")
VALUES ('STANDARD', 200, 500, now(), now()), ('PREMIUM', 501, 700, now(), now()), ('GURMAN', 701, 1000, now(), now())
ON CONFLICT ("category") DO NOTHING;