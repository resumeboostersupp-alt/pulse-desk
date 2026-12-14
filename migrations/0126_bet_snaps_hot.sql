-- betsnext2 stage E (2026-12-14): the most traded bets of each exchange are re-read in each database window by the
-- hot job (/api/jobs?mode=bets-hot, the first step of bets-grade.yml) and written into bet_snaps beside the copies of
-- the stored list. `src` says which: 'list' (writeValueSnaps, every row written before this migration) or 'hot'.
-- Readers that want only the list's own reads can filter on it; the board and event cards lay the newest hot read
-- over the stored quote they show (bets-board.ts withHot). Additive only.
alter table bet_snaps add column if not exists src text not null default 'list';
