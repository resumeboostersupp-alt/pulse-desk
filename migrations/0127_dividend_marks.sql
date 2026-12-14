-- The Dividends tab's monthly marks (dividends stage B, 2026-12-13). Additive only: nothing existing is changed.
--
-- dividend_marks   the forward record that two registered tests are judged on (research/register.json:
--                  2026-12-12-dividend-safety-cut-forward and 2026-12-12-dividend-portfolios-forward). Each time the
--                  Dividends table is built (src/lib/dividends.server.ts buildDividendsView), every payer in it that
--                  has no row yet for the calendar month of the stored closes gets ONE row: insert-only, keyed by
--                  (month, symbol), never rewritten, so what was written down before an outcome cannot change after.
--                  No request is made for it: every figure is the table's own (Yahoo payments already stored, the
--                  day's stored close, the stored SEC figures). Bounded: one row per payer per month (a few thousand).
--   day / close    the session of the stored close the row was built on, and that close.
--   score / parts  the safety score (src/lib/dividend-safety.ts) and its five parts with their points and words;
--                  version is SAFETY_VERSION (a new version starts its own record and is never pooled with this one).
--   flags          the yield-trap codes on the row at the mark (dividends.ts TrapCode).
create table if not exists dividend_marks (
  month text not null,
  symbol text not null,
  day date not null,
  close double precision not null,
  kind text not null default '',
  sector text not null default '',
  ttm double precision not null default 0,
  fwd double precision,
  yield_t double precision,
  yield_f double precision,
  freq text not null default '',
  variable boolean not null default false,
  streak integer not null default 0,
  no_cut integer not null default 0,
  g5 double precision,
  years_on_file integer not null default 0,
  gap boolean not null default false,
  flags text[] not null default '{}',
  score integer,
  parts jsonb not null default '[]'::jsonb,
  why text,
  version integer not null,
  written_at timestamptz not null default now(),
  primary key (month, symbol)
);
revoke all on dividend_marks from public;
