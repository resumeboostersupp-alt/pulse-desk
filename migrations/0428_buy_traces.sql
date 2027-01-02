-- kpm197 (2027-01-02; no register entry: no test is started or changed). Additive only: one new table, nothing existing changes.
-- buy_traces  what the second look at every BUY found, one row each half hour: how many BUYs were followed to their stored question,
--             rule and price, how many had no fault, and the faults by name and by kind of BUY. Counts only: no bet is named and no
--             ending of a bet is in it. Written by src/lib/kpm197/keep.server.ts, which also takes out rows older than 30 days. About
--             0.5 kB a row, 1,440 rows at most: under 1 MB in all.
create table if not exists buy_traces (
  at timestamptz primary key,
  looked integer not null,
  clean integer not null,
  faults jsonb not null default '{}'::jsonb,
  kinds jsonb not null default '{}'::jsonb
);
revoke all on buy_traces from public;
