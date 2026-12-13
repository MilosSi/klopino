-- Reservations, their event log, strikes, disputes and billing items are the
-- record that invoices and disputes are reconciled from. The application only
-- soft-deletes; these foreign keys now RESTRICT so a stray hard DELETE of a
-- venue, buyer, offer or reservation fails instead of cascading that history
-- away. (billing_items.reservation_id was SET NULL, which would also have
-- defeated the one-fee-per-reservation unique index.)
--
-- The CHECKs mirror rules already enforced by the API contracts. They validate
-- existing rows: if a deployed database holds a non-positive price or a
-- malformed period, this migration fails (inside the migrator's transaction)
-- and the row must be corrected by hand first — nothing is rewritten here.
ALTER TABLE "reservations" DROP CONSTRAINT "reservations_daily_offer_id_daily_offers_id_fk";
--> statement-breakpoint
ALTER TABLE "reservations" DROP CONSTRAINT "reservations_venue_id_venues_id_fk";
--> statement-breakpoint
ALTER TABLE "reservations" DROP CONSTRAINT "reservations_buyer_id_buyers_id_fk";
--> statement-breakpoint
ALTER TABLE "reservation_events" DROP CONSTRAINT "reservation_events_reservation_id_reservations_id_fk";
--> statement-breakpoint
ALTER TABLE "strikes" DROP CONSTRAINT "strikes_buyer_id_buyers_id_fk";
--> statement-breakpoint
ALTER TABLE "strikes" DROP CONSTRAINT "strikes_reservation_id_reservations_id_fk";
--> statement-breakpoint
ALTER TABLE "disputes" DROP CONSTRAINT "disputes_reservation_id_reservations_id_fk";
--> statement-breakpoint
ALTER TABLE "billing_items" DROP CONSTRAINT "billing_items_venue_id_venues_id_fk";
--> statement-breakpoint
ALTER TABLE "billing_items" DROP CONSTRAINT "billing_items_reservation_id_reservations_id_fk";
--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_daily_offer_id_daily_offers_id_fk" FOREIGN KEY ("daily_offer_id") REFERENCES "public"."daily_offers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_buyer_id_buyers_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "public"."buyers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_events" ADD CONSTRAINT "reservation_events_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strikes" ADD CONSTRAINT "strikes_buyer_id_buyers_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "public"."buyers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strikes" ADD CONSTRAINT "strikes_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_items" ADD CONSTRAINT "billing_items_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_items" ADD CONSTRAINT "billing_items_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chains" ADD CONSTRAINT "chains_bag_fee_positive" CHECK ("chains"."bag_fee" > 0);--> statement-breakpoint
ALTER TABLE "chains" ADD CONSTRAINT "chains_monthly_fee_positive" CHECK ("chains"."monthly_fee_per_venue" > 0);--> statement-breakpoint
ALTER TABLE "chain_pricing" ADD CONSTRAINT "chain_pricing_monthly_fee_positive" CHECK ("chain_pricing"."monthly_fee_per_venue" > 0);--> statement-breakpoint
ALTER TABLE "chain_pricing" ADD CONSTRAINT "chain_pricing_period_format" CHECK ("chain_pricing"."valid_from_period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');--> statement-breakpoint
ALTER TABLE "billing_items" ADD CONSTRAINT "billing_items_period_format" CHECK ("billing_items"."period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_period_format" CHECK ("invoices"."period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');