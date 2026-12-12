-- The Dividends tab's store (dividends round, 2026-12-12). Additive only: nothing existing is changed or rewritten.
--
-- dividend_profiles   one row per listing read: about twelve years of month bars and every dividend payment in them,
--                     from ONE Yahoo chart answer (interval 1mo, events div and split; src/lib/dividends.server.ts,
--                     collector step "dividends", at most 16 listings a pass). Overwritten in place at each re-read
--                     (a payer every 14 days, others every 60), so the table is bounded by the listing count.
--   months            [{ m: "YYYY-MM", close }] oldest first: each month's last close, split-adjusted as of read_at,
--                     NOT dividend-adjusted (total return adds the payments back; src/lib/dividends.ts).
--   events            [{ day, amount }] oldest first: ex-dividend day and cash per share on the same share basis.
--   splits            [{ day, ratio }] the split events in the same answer (new shares per old).
--   summary           the listing's worked figures (DivSummary), re-worked without a request when the company's
--                     stored SEC figures change (summed_at).
--   ok / payer        whether the last read answered, and whether a payment fell in the two years before it.
-- No index beyond the key: the table view is built from the payers' summaries in one pass.
create table if not exists dividend_profiles (
  symbol text primary key,
  read_at timestamptz not null default now(),
  ok boolean not null default true,
  payer boolean not null default false,
  source text not null default '',
  currency text,
  months jsonb not null default '[]'::jsonb,
  events jsonb not null default '[]'::jsonb,
  splits jsonb not null default '[]'::jsonb,
  summary jsonb,
  summed_at timestamptz
);
revoke all on dividend_profiles from public;
