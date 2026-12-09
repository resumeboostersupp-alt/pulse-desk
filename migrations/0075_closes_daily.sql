-- The long store of daily closes (closesfill, 2026-12-08). Additive only: nothing existing is changed or rewritten.
--
-- closes_daily   one row a stock a session, written by the nightly scan from the chart it already downloads (Yahoo's
--                spark feed, now asked for two years in the same requests). screen_days starts on 2026-11-04, so the
--                readers that need a year of closes (the swing ranking's 252 sessions, the five families' long rules)
--                had nothing to read; they now read this table together with screen_days (src/lib/closes-daily.ts).
--   close        the close as the source showed it when the row was first read (split-adjusted as of that read; not
--                dividend-adjusted). Never rewritten, except the newest session's row by a later read the same night.
--   adj_factor   close * adj_factor is the close on the newest read's share basis. 1 when written; multiplied by a
--                split's size when a later chart shows the stored days at a common multiple (the same convention as
--                price_adjustments.factor in 0074: a close before the split, times the factor).
--   volume       null from the spark feed (it carries closes only); there for a source that has it.
--   source       which reader wrote the row ('yahoo-spark'); read_at when.
-- No index beyond the key: the readers take the whole window (most of the table), and the scan reads it once a night.
create table if not exists closes_daily (
  symbol text not null,
  day date not null,
  close double precision not null check (close > 0),
  volume double precision,
  adj_factor double precision not null default 1 check (adj_factor > 0),
  source text not null default '',
  read_at timestamptz not null default now(),
  primary key (symbol, day)
);
revoke all on closes_daily from public;
