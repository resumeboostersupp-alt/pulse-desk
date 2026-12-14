-- The Undervalued tab's table (value1, 2026-12-14; src/lib/value/view.server.ts). Additive only: nothing existing is
-- changed or rewritten.
--
-- value_rows   one row per ranked stock in the newest build of the list (collector step "value view", store only, at
--              most once a session and every six hours). A build writes every ranked stock with the same built_at and
--              then deletes the rows of older builds, so the table holds one list and is bounded by the listing count.
--   not_buy    0 for a BUY verdict, 1 for NOT A BUY (src/lib/value/view.ts valueVerdict); the page sorts BUY first.
--   rank       the list's own order (quality tier, then value score; register 2026-12-14-value1-value-score-forward).
--   the figure columns are the sortable copies of what `row` (the whole worked row, as src/lib/value/score.ts ValueRow
--   plus its context) holds; a null is a figure that cannot be worked out, and `row` says why.
-- The forward record of the value score is NOT here: it is written once a month into estimates (kind 'value1-month').
create table if not exists value_rows (
  symbol text primary key,
  day date not null,
  built_at timestamptz not null,
  rank integer not null,
  not_buy integer not null,
  tier text not null,
  score double precision not null,
  valuation double precision not null,
  signal text,
  name text not null default '',
  sector text not null default '',
  close double precision not null,
  market_value double precision not null,
  pe double precision,
  fwd_pe double precision,
  ev_ebit double precision,
  ev_sales double precision,
  pb double precision,
  fcf_yield double precision,
  peg double precision,
  div_yield double precision,
  fscore double precision,
  altman_z double precision,
  interest_cover double precision,
  accruals double precision,
  dilution3y double precision,
  target_gap double precision,
  insider_net double precision,
  senate_net double precision,
  short_pct double precision,
  days_to_cover double precision,
  mood double precision,
  row jsonb not null
);
create index if not exists value_rows_rank on value_rows (rank);
create index if not exists value_rows_verdict on value_rows (not_buy, rank);
revoke all on value_rows from public;
