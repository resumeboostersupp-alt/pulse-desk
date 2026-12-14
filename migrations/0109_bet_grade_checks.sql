-- betsnext 2026-12-14 (owner: "really take those to the next level on the back end"). Additive only: one new table.
--
-- bet_grade_checks   one row per exchange and bet the grading pass asked about: when it was last asked and what the
--                    exchange said of it (yes / no / void; "open" still trading; "pending" closed, not settled yet;
--                    "missing" left out of an answered reply; "failed" the request came back with an error). The grading
--                    queue asks never-asked bets first, then the longest ago, and waits an hour before asking again about
--                    a bet the exchange says is pending, six hours for one it says is still trading
--                    (bets-guard.ts RECHECK_HOURS), so the queue no longer depends on a random draw. Health splits the
--                    wait into "waiting on us" (alert after an hour) and "waiting on the exchange". Rows are kept 210 days
--                    (the grading window is 200 days), deleted by the grading pass itself.
-- Numbered 0109 (betsnext brief: migrations 0109+); renumber at merge if another patch took it.
create table if not exists bet_grade_checks (
  venue text not null,
  id text not null,
  asked_at timestamptz not null default now(),
  verdict text not null,
  closes_at timestamptz,
  asks integer not null default 1,
  primary key (venue, id)
);
create index if not exists bet_grade_checks_asked on bet_grade_checks (asked_at);
revoke all on bet_grade_checks from public;
