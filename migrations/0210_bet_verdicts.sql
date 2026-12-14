-- bets5 (2026-12-14): the forward record of register 2026-12-14-bets5-verdict-forward. Each BUY verdict the board shows
-- (BUY YES or BUY NO on a Kalshi or Polymarket market) is written ONCE per market, edge kind and side, the first time
-- the recording job (/api/jobs?mode=bets5-verdicts) sees it: what was paid here with the fee, the edge after fees, and
-- for a cross-exchange gap the other leg. Graded once when the market (both legs for a gap) has a result in
-- bet_results; a graded row is never rewritten. Additive only.
create table if not exists bet_verdicts (
  venue text not null,
  id text not null,
  kind text not null,
  side text not null,
  at timestamptz not null default now(),
  event_id text not null default '',
  subject text not null default '',
  closes_at timestamptz,
  price double precision not null,
  fee double precision not null,
  cost double precision not null,
  edge double precision not null,
  contracts integer,
  other_venue text,
  other_id text,
  other_side text,
  other_cost double precision,
  placebo_cost double precision,
  reason text not null default '',
  graded_at timestamptz,
  result double precision,
  placebo double precision,
  voided boolean,
  primary key (venue, id, kind, side)
);
create index if not exists bet_verdicts_ungraded on bet_verdicts (closes_at) where graded_at is null;
revoke all on bet_verdicts from public;
