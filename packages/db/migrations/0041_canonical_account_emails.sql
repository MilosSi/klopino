-- Identity emails (buyers.email, users.email) are compared and stored in
-- canonical form: trimmed and lower-cased. The API normalizes on input; these
-- CHECKs guarantee the stored form, which makes the existing partial unique
-- indexes case-insensitive.
--
-- 1. Stop if two LIVE accounts hold the same address in different casing.
--    Nothing is merged or deleted automatically: that needs a human decision
--    (which account keeps the address, what happens to the other's data).
DO $$
DECLARE
  buyer_conflicts integer;
  user_conflicts integer;
BEGIN
  SELECT count(*) INTO buyer_conflicts FROM (
    SELECT lower(btrim(email)) FROM buyers WHERE deleted_at IS NULL
    GROUP BY 1 HAVING count(*) > 1
  ) AS duplicated;
  SELECT count(*) INTO user_conflicts FROM (
    SELECT lower(btrim(email)) FROM users WHERE deleted_at IS NULL
    GROUP BY 1 HAVING count(*) > 1
  ) AS duplicated;
  IF buyer_conflicts > 0 OR user_conflicts > 0 THEN
    RAISE EXCEPTION 'canonical_account_emails: % buyer and % staff address(es) belong to more than one live account when compared case-insensitively; resolve them by hand, then re-run the migration', buyer_conflicts, user_conflicts;
  END IF;
END $$;
--> statement-breakpoint
-- 2. Canonicalize stored values (soft-deleted rows too — the CHECK covers them).
UPDATE "buyers" SET "email" = lower(btrim("email")) WHERE "email" <> lower(btrim("email"));
--> statement-breakpoint
UPDATE "users" SET "email" = lower(btrim("email")) WHERE "email" <> lower(btrim("email"));
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_email_canonical" CHECK ("users"."email" = lower(btrim("users"."email")));--> statement-breakpoint
ALTER TABLE "buyers" ADD CONSTRAINT "buyers_email_canonical" CHECK ("buyers"."email" = lower(btrim("buyers"."email")));