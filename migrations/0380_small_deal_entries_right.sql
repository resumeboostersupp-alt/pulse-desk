-- DRAFT (earn4): the small-company deals' second forward record, entries by the right filing clock
-- (src/lib/filings/right-clock-records.ts). Additive only. The first record's table and rows are not touched.
-- Insert-only, one row a deal, the same columns as small_deal_entries. Empty until the record begins.
create table if not exists small_deal_entries_right (like small_deal_entries including defaults including constraints including indexes);
revoke all on small_deal_entries_right from public;
