-- BACKFILL (F9 billing fix follow-up, 2026-08-24): migration 0038 only
-- backfilled trial_started_at for rows with a non-null trial_ends_at. A venue
-- whose trial was admin-CLEARED before this fix (adjustTrial(null) →
-- trial_ends_at NULL, and the pre-fix code never touched trial_started_at)
-- comes out of 0038 with BOTH columns NULL — indistinguishable from a venue
-- that never started a trial at all. The FIRST_PUBLISH double-null guard
-- would then treat it as untouched and restart a trial the admin explicitly
-- cancelled. Close the hole: any venue with both columns null that has a
-- VENUE_TRIAL_ADJUST audit row against it had its trial decided by an admin
-- action — stamp trial_started_at so the trigger never fires for it again.
UPDATE "venues" v SET "trial_started_at" = v."created_at"
WHERE v."trial_started_at" IS NULL AND v."trial_ends_at" IS NULL
  AND EXISTS (SELECT 1 FROM "audit_events" a WHERE a."action" = 'VENUE_TRIAL_ADJUST' AND a."target_type" = 'venue' AND a."target_id" = v."id");
