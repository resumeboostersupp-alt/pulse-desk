-- The Screener's more columns (screener3, 2026-12-20; owner: "keep upgrading the screener"). Additive only: new
-- nullable columns with no default on screener_rows (no rewrite), each filled by /api/jobs?screener=build from a store
-- another step already writes, each with the day it is as of:
--   sector, industry   the site's two stock lists ($1B+ and $100M+) when they were built (sector_asof)
--   high52, range52    the newest close against the lowest and highest daily close of the last 52 weeks (glossary: one
--                      meaning, tabs9); null under 52 weeks of stored closes. high52: the close is the 52-week high.
--   earnings_day       the next expected earnings day on or after the close (kv catalysts-calendar; Alpha Vantage's
--                      whole-market calendar), earnings_asof the calendar read's day
--   si_dtc, si_day     short interest days to cover from the newest FINRA report within 45 days, and its settle day
--   insider_buys       distinct insiders with an open-market purchase (Form 4 code P) in the 90 days to the close,
--                      insider_day the newest such trade
--   reason             the indicator rule's own words for its reading (BUY: ... / NOT A BUY: ...), where it was read here
alter table screener_rows add column if not exists sector text;
alter table screener_rows add column if not exists industry text;
alter table screener_rows add column if not exists sector_asof date;
alter table screener_rows add column if not exists high52 boolean;
alter table screener_rows add column if not exists range52 double precision;
alter table screener_rows add column if not exists earnings_day date;
alter table screener_rows add column if not exists earnings_asof date;
alter table screener_rows add column if not exists si_dtc double precision;
alter table screener_rows add column if not exists si_day date;
alter table screener_rows add column if not exists insider_buys integer;
alter table screener_rows add column if not exists insider_day date;
alter table screener_rows add column if not exists reason text;
-- migration-safety: allow index on screener_rows: a 25,000-row table of small rows written only by the screener build; the index builds in well under a second
create index if not exists screener_rows_sector on screener_rows (sector, day);
-- migration-safety: allow index on screener_rows: as above
create index if not exists screener_rows_high52 on screener_rows (day) where high52;
-- migration-safety: allow index on screener_rows: as above
create index if not exists screener_rows_relvol on screener_rows (rel_vol desc nulls last) where rel_vol is not null;
-- migration-safety: allow index on screener_rows: as above
create index if not exists screener_rows_earnings on screener_rows (earnings_day) where earnings_day is not null;
