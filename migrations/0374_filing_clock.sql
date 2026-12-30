-- earn3 (2026-12-30; research/earn/round3.md): the SEC's acceptance times are UTC and were read as New York time, so the
-- stored ones are 4 to 5 hours late. Additive only; the rows themselves are mended by a route (src/lib/filings/clock.server.ts).
--   accepted_raw   the SEC's own text of the time, kept beside it as sec_filings always did. Null: not known, so the row's
--                  time is still the late one and is never counted as mended.
--   clock          1: the row's day was worked out on the late clock; 2: on the right one. The default is 1, so a row
--                  written by an older build while a deploy is under way is never taken for a right one.
alter table filing_queue add column if not exists accepted_raw text;
alter table small_deals add column if not exists accepted_raw text;
alter table early_filings add column if not exists clock smallint not null default 1;
alter table filing_reactions add column if not exists clock smallint not null default 1;
