CREATE TYPE "public"."priority_token_source" AS ENUM('LATE_VENUE_CANCEL', 'DISPUTE_WON');--> statement-breakpoint
CREATE TABLE "priority_tokens" (
	"id" uuid PRIMARY KEY NOT NULL,
	"buyer_id" uuid NOT NULL,
	"source" "priority_token_source" NOT NULL,
	"source_reservation_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"target_venue_id" uuid,
	"armed_at" timestamp with time zone,
	"consumed_reservation_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "priority_tokens" ADD CONSTRAINT "priority_tokens_buyer_id_buyers_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "public"."buyers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priority_tokens" ADD CONSTRAINT "priority_tokens_source_reservation_id_reservations_id_fk" FOREIGN KEY ("source_reservation_id") REFERENCES "public"."reservations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priority_tokens" ADD CONSTRAINT "priority_tokens_target_venue_id_venues_id_fk" FOREIGN KEY ("target_venue_id") REFERENCES "public"."venues"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priority_tokens" ADD CONSTRAINT "priority_tokens_consumed_reservation_id_reservations_id_fk" FOREIGN KEY ("consumed_reservation_id") REFERENCES "public"."reservations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "priority_tokens_source_reservation_unique" ON "priority_tokens" USING btree ("source_reservation_id") WHERE "priority_tokens"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "priority_tokens_target_venue_idx" ON "priority_tokens" USING btree ("target_venue_id");--> statement-breakpoint
CREATE INDEX "priority_tokens_buyer_id_idx" ON "priority_tokens" USING btree ("buyer_id");