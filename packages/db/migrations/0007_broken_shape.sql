ALTER TYPE "public"."audit_action" ADD VALUE 'NOTE_CREATE';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'NOTE_UPDATE';--> statement-breakpoint
ALTER TYPE "public"."audit_action" ADD VALUE 'NOTE_DELETE';--> statement-breakpoint
CREATE TABLE "venue_note_venues" (
	"id" uuid PRIMARY KEY NOT NULL,
	"note_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "venue_notes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"chain_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"note_date" date NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "venue_note_venues" ADD CONSTRAINT "venue_note_venues_note_id_venue_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."venue_notes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venue_note_venues" ADD CONSTRAINT "venue_note_venues_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venue_notes" ADD CONSTRAINT "venue_notes_chain_id_chains_id_fk" FOREIGN KEY ("chain_id") REFERENCES "public"."chains"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venue_notes" ADD CONSTRAINT "venue_notes_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "venue_note_venues_note_venue_unique" ON "venue_note_venues" USING btree ("note_id","venue_id") WHERE "venue_note_venues"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "venue_note_venues_venue_id_idx" ON "venue_note_venues" USING btree ("venue_id");--> statement-breakpoint
CREATE INDEX "venue_note_venues_note_id_idx" ON "venue_note_venues" USING btree ("note_id");--> statement-breakpoint
CREATE INDEX "venue_notes_chain_date_idx" ON "venue_notes" USING btree ("chain_id","note_date");