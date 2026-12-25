-- migration-safety: allow index on bets: about 124,000 rows (db-audit 2026-12-25 06:00Z, 174 MB with its indexes); one expression index built in seconds at deploy time, never re-run (_migrations tracks by name). Owner yes 2026-12-25 (e2e3 item F).
-- e2e3 (data and formulas end to end, round 3; owner yes 2026-12-25, item F). Additive only: one expression index.
-- The bets board reads its 20,000 rows by the most traded (bets-board.server.ts BOARD_SQL, MOVER_SQL). It ordered by
-- volume_day, which is contracts on Kalshi and dollars on Polymarket, so the cut compared two units. It now orders by
-- dollars a day, the board's own dollarsDay (bets-board.ts): Kalshi's contracts at the price (0.5 when the price is
-- missing or outside 0 to 1), Polymarket's dollars as given; a missing, negative or non-finite volume counts 0. This
-- index is that expression, so the read stays an index walk that stops at 20,000 rows (the plan before: Index Scan
-- using bets_volume, 120,238 of 124,095 rows seen in the last 12 hours, read 2026-12-25 06:00Z). The expression must
-- stay the same text as DOLLARS_DAY_SQL in src/lib/bets-board.server.ts; src/lib/e2e3/board-cut.test.ts checks both.
create index if not exists bets_volume_dollars on bets ((case when venue = 'kalshi' then (case when volume_day > 0 and volume_day < 'infinity'::float8 then volume_day else 0 end) * (case when price >= 0 and price <= 1 then price else 0.5 end) else (case when volume_day > 0 and volume_day < 'infinity'::float8 then volume_day else 0 end) end) desc);
