CREATE TYPE "public"."buyer_token_purpose" AS ENUM('EMAIL_VERIFICATION', 'PASSWORD_RESET');--> statement-breakpoint
CREATE TABLE "buyer_auth_tokens" (
	"id" uuid PRIMARY KEY NOT NULL,
	"buyer_id" uuid NOT NULL,
	"purpose" "buyer_token_purpose" NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
DROP INDEX "buyers_phone_unique";--> statement-breakpoint
ALTER TABLE "buyers" ADD COLUMN "name" text NOT NULL;--> statement-breakpoint
ALTER TABLE "buyers" ADD COLUMN "email" text NOT NULL;--> statement-breakpoint
ALTER TABLE "buyers" ADD COLUMN "password_hash" text NOT NULL;--> statement-breakpoint
ALTER TABLE "buyers" ADD COLUMN "email_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "buyer_auth_tokens" ADD CONSTRAINT "buyer_auth_tokens_buyer_id_buyers_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "public"."buyers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "buyer_auth_tokens_token_hash_idx" ON "buyer_auth_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "buyer_auth_tokens_buyer_purpose_idx" ON "buyer_auth_tokens" USING btree ("buyer_id","purpose");--> statement-breakpoint
CREATE UNIQUE INDEX "buyers_email_unique" ON "buyers" USING btree ("email") WHERE "buyers"."deleted_at" is null;