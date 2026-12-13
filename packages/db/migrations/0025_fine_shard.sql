ALTER TABLE "invoices" ADD COLUMN "number" text;--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_number_unique" ON "invoices" USING btree ("number");--> statement-breakpoint
-- F8.1 backfill: number existing issued invoices (ISSUED/PAID — anything with
-- an issuedAt, soft-deleted included so a number is never reused) in issuance
-- order, sequenced per Belgrade calendar year to match invoiceNumberYearOf.
UPDATE "invoices" i
SET "number" = 'SO-' || n.rn || '/' || n.yr
FROM (
  SELECT
    "id",
    row_number() OVER (
      PARTITION BY extract(year FROM ("issued_at" AT TIME ZONE 'Europe/Belgrade'))::int
      ORDER BY "issued_at", "id"
    ) AS rn,
    extract(year FROM ("issued_at" AT TIME ZONE 'Europe/Belgrade'))::int AS yr
  FROM "invoices"
  WHERE "issued_at" IS NOT NULL
) n
WHERE i."id" = n."id" AND i."number" IS NULL;
