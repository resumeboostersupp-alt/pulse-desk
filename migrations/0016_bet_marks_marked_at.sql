-- The time of day a mark was written (until now only its date was kept). Needed by the registered live scorecard
-- (2026-12-02-live-scorecard-tier-test): a mark counts only if written at least 24 hours before the scheduled close.
-- Added without a default first, so marks from before this migration keep an empty time and are left out of that test.
alter table bet_marks add column if not exists marked_at timestamptz;
alter table bet_marks alter column marked_at set default now();
