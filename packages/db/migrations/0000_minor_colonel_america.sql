CREATE TYPE "public"."audit_action" AS ENUM('DISPUTE_RESOLVE_BUYER', 'DISPUTE_RESOLVE_VENUE', 'VENUE_SUSPEND', 'VENUE_REACTIVATE', 'VENUE_TERMINATE', 'BUYER_BAN', 'BUYER_UNBAN', 'INVOICE_ISSUE', 'INVOICE_MARK_PAID', 'CHAIN_CREATE', 'USER_CREATE');--> statement-breakpoint
CREATE TYPE "public"."billing_item_type" AS ENUM('BAG_FEE', 'MONTHLY_FEE', 'DISPUTE_CORRECTION');--> statement-breakpoint
CREATE TYPE "public"."buyer_status" AS ENUM('ACTIVE', 'BANNED');--> statement-breakpoint
CREATE TYPE "public"."chain_status" AS ENUM('ACTIVE', 'SUSPENDED');--> statement-breakpoint
CREATE TYPE "public"."collected_via" AS ENUM('VENUE_CODE', 'BUYER_SWIPE', 'PHONE_LOOKUP', 'ADMIN');--> statement-breakpoint
CREATE TYPE "public"."daily_offer_status" AS ENUM('PUBLISHED', 'CLOSED');--> statement-breakpoint
CREATE TYPE "public"."dispute_status" AS ENUM('OPEN', 'AUTO_RESOLVED_BUYER', 'RESOLVED_BUYER', 'RESOLVED_VENUE');--> statement-breakpoint
CREATE TYPE "public"."invoice_status" AS ENUM('DRAFT', 'ISSUED', 'PAID', 'OVERDUE');--> statement-breakpoint
CREATE TYPE "public"."refresh_subject_kind" AS ENUM('USER', 'BUYER');--> statement-breakpoint
CREATE TYPE "public"."reservation_event_actor" AS ENUM('BUYER', 'VENUE', 'CRON', 'ADMIN');--> statement-breakpoint
CREATE TYPE "public"."reservation_status" AS ENUM('RESERVED', 'CANCELLED_ON_TIME', 'CANCELLED_LATE', 'COLLECTED', 'AUTO_CLOSED', 'NO_SHOW');--> statement-breakpoint
CREATE TYPE "public"."staff_role" AS ENUM('ADMIN', 'CHAIN_OWNER', 'VENUE_OWNER', 'VENUE_STAFF');--> statement-breakpoint
CREATE TYPE "public"."strike_reason" AS ENUM('NO_SHOW', 'LATE_CANCEL', 'PAYMENT_FAIL', 'LOST_DISPUTE');--> statement-breakpoint
CREATE TYPE "public"."venue_status" AS ENUM('ONBOARDING', 'ACTIVE', 'SUSPENDED', 'TERMINATED');--> statement-breakpoint
CREATE TYPE "public"."venue_type" AS ENUM('BAKERY', 'RESTAURANT', 'MARKET', 'PASTRY');--> statement-breakpoint
CREATE TABLE "chains" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"pib" text NOT NULL,
	"registration_number" text NOT NULL,
	"logo_url" text,
	"status" "chain_status" DEFAULT 'ACTIVE' NOT NULL,
	"bag_fee" integer DEFAULT 80 NOT NULL,
	"monthly_fee_per_venue" integer DEFAULT 1200 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "venues" (
	"id" uuid PRIMARY KEY NOT NULL,
	"chain_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" "venue_type" NOT NULL,
	"address" text NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"pib" text NOT NULL,
	"fiscal_article_name" text DEFAULT 'Spasi obrok kesa' NOT NULL,
	"status" "venue_status" DEFAULT 'ONBOARDING' NOT NULL,
	"uses_chain_default" boolean DEFAULT true NOT NULL,
	"collected_bags_total" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "user_venues" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"chain_id" uuid,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"name" text NOT NULL,
	"role" "staff_role" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "users_admin_no_chain" CHECK (("users"."chain_id" IS NOT NULL) OR ("users"."role" = 'ADMIN'))
);
--> statement-breakpoint
CREATE TABLE "buyers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"phone" text NOT NULL,
	"status" "buyer_status" DEFAULT 'ACTIVE' NOT NULL,
	"ban_expires_at" timestamp with time zone,
	"saved_meals_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "offer_templates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"chain_id" uuid,
	"venue_id" uuid,
	"days_of_week" integer[] NOT NULL,
	"bag_count" integer NOT NULL,
	"price" integer NOT NULL,
	"category_label" text NOT NULL,
	"window_start_local" text NOT NULL,
	"window_end_local" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "offer_templates_chain_xor_venue" CHECK (("offer_templates"."chain_id" is not null) <> ("offer_templates"."venue_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "daily_offers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"venue_id" uuid NOT NULL,
	"template_id" uuid,
	"date" date NOT NULL,
	"bag_count_total" integer NOT NULL,
	"bag_count_remaining" integer NOT NULL,
	"price" integer NOT NULL,
	"window_start_utc" timestamp with time zone NOT NULL,
	"window_end_utc" timestamp with time zone NOT NULL,
	"status" "daily_offer_status" DEFAULT 'PUBLISHED' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "daily_offers_remaining_nonneg" CHECK ("daily_offers"."bag_count_remaining" >= 0),
	CONSTRAINT "daily_offers_remaining_lte_total" CHECK ("daily_offers"."bag_count_remaining" <= "daily_offers"."bag_count_total")
);
--> statement-breakpoint
CREATE TABLE "reservations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"daily_offer_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"buyer_id" uuid NOT NULL,
	"date" date NOT NULL,
	"code" text NOT NULL,
	"status" "reservation_status" DEFAULT 'RESERVED' NOT NULL,
	"collected_via" "collected_via",
	"swipe_at" timestamp with time zone,
	"swipe_lat" double precision,
	"swipe_lng" double precision,
	"no_show_marked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "reservation_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"reservation_id" uuid NOT NULL,
	"event" text NOT NULL,
	"actor" "reservation_event_actor" NOT NULL,
	"payload" jsonb,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "strikes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"buyer_id" uuid NOT NULL,
	"reservation_id" uuid NOT NULL,
	"reason" "strike_reason" NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "disputes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"reservation_id" uuid NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"receipt_photo_key" text,
	"bag_photo_key" text,
	"status" "dispute_status" DEFAULT 'OPEN' NOT NULL,
	"resolved_by" text,
	"resolved_at" timestamp with time zone,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "billing_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"venue_id" uuid NOT NULL,
	"reservation_id" uuid,
	"type" "billing_item_type" NOT NULL,
	"amount" integer NOT NULL,
	"period" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"chain_id" uuid NOT NULL,
	"period" text NOT NULL,
	"total" integer NOT NULL,
	"status" "invoice_status" DEFAULT 'DRAFT' NOT NULL,
	"issued_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "audit_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"action" "audit_action" NOT NULL,
	"target_type" text NOT NULL,
	"target_id" uuid NOT NULL,
	"payload" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "otp_codes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"phone" text NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "refresh_tokens" (
	"id" uuid PRIMARY KEY NOT NULL,
	"subject_kind" "refresh_subject_kind" NOT NULL,
	"subject_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"family_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"rotated_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "password_reset_tokens" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "venues" ADD CONSTRAINT "venues_chain_id_chains_id_fk" FOREIGN KEY ("chain_id") REFERENCES "public"."chains"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_venues" ADD CONSTRAINT "user_venues_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_venues" ADD CONSTRAINT "user_venues_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_chain_id_chains_id_fk" FOREIGN KEY ("chain_id") REFERENCES "public"."chains"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer_templates" ADD CONSTRAINT "offer_templates_chain_id_chains_id_fk" FOREIGN KEY ("chain_id") REFERENCES "public"."chains"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer_templates" ADD CONSTRAINT "offer_templates_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_offers" ADD CONSTRAINT "daily_offers_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_offers" ADD CONSTRAINT "daily_offers_template_id_offer_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."offer_templates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_daily_offer_id_daily_offers_id_fk" FOREIGN KEY ("daily_offer_id") REFERENCES "public"."daily_offers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_buyer_id_buyers_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "public"."buyers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_events" ADD CONSTRAINT "reservation_events_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strikes" ADD CONSTRAINT "strikes_buyer_id_buyers_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "public"."buyers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strikes" ADD CONSTRAINT "strikes_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_items" ADD CONSTRAINT "billing_items_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_items" ADD CONSTRAINT "billing_items_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_chain_id_chains_id_fk" FOREIGN KEY ("chain_id") REFERENCES "public"."chains"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chains_pib_unique" ON "chains" USING btree ("pib") WHERE "chains"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "venues_chain_id_idx" ON "venues" USING btree ("chain_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_venues_user_venue_unique" ON "user_venues" USING btree ("user_id","venue_id") WHERE "user_venues"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "user_venues_user_id_idx" ON "user_venues" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_venues_venue_id_idx" ON "user_venues" USING btree ("venue_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_unique" ON "users" USING btree ("email") WHERE "users"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "buyers_phone_unique" ON "buyers" USING btree ("phone") WHERE "buyers"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "offer_templates_one_default_per_chain" ON "offer_templates" USING btree ("chain_id") WHERE "offer_templates"."chain_id" is not null and "offer_templates"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "offer_templates_one_override_per_venue" ON "offer_templates" USING btree ("venue_id") WHERE "offer_templates"."venue_id" is not null and "offer_templates"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "daily_offers_venue_day" ON "daily_offers" USING btree ("venue_id","date") WHERE "daily_offers"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "reservations_code_per_venue_day" ON "reservations" USING btree ("venue_id","date","code") WHERE "reservations"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "reservations_status_idx" ON "reservations" USING btree ("status");--> statement-breakpoint
CREATE INDEX "reservations_buyer_id_idx" ON "reservations" USING btree ("buyer_id");--> statement-breakpoint
CREATE INDEX "reservations_daily_offer_id_idx" ON "reservations" USING btree ("daily_offer_id");--> statement-breakpoint
CREATE INDEX "reservation_events_reservation_id_idx" ON "reservation_events" USING btree ("reservation_id");--> statement-breakpoint
CREATE INDEX "strikes_buyer_id_idx" ON "strikes" USING btree ("buyer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "disputes_one_per_reservation" ON "disputes" USING btree ("reservation_id") WHERE "disputes"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_items_one_fee_per_reservation" ON "billing_items" USING btree ("reservation_id") WHERE "billing_items"."type" in ('BAG_FEE', 'DISPUTE_CORRECTION') and "billing_items"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_items_one_monthly_fee_per_venue_period" ON "billing_items" USING btree ("venue_id","period") WHERE "billing_items"."type" = 'MONTHLY_FEE' and "billing_items"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "billing_items_venue_period_idx" ON "billing_items" USING btree ("venue_id","period");--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_chain_period" ON "invoices" USING btree ("chain_id","period") WHERE "invoices"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "invoices_chain_id_idx" ON "invoices" USING btree ("chain_id");--> statement-breakpoint
CREATE INDEX "audit_events_actor_idx" ON "audit_events" USING btree ("actor_user_id");--> statement-breakpoint
CREATE INDEX "audit_events_target_idx" ON "audit_events" USING btree ("target_type","target_id");--> statement-breakpoint
CREATE INDEX "otp_codes_phone_idx" ON "otp_codes" USING btree ("phone");--> statement-breakpoint
CREATE INDEX "refresh_tokens_token_hash_idx" ON "refresh_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "refresh_tokens_subject_idx" ON "refresh_tokens" USING btree ("subject_kind","subject_id");--> statement-breakpoint
CREATE INDEX "refresh_tokens_family_idx" ON "refresh_tokens" USING btree ("family_id");--> statement-breakpoint
CREATE INDEX "password_reset_tokens_token_hash_idx" ON "password_reset_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "password_reset_tokens_user_id_idx" ON "password_reset_tokens" USING btree ("user_id");