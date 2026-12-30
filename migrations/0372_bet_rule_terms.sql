-- kpm4 2026-12-30: what a visitor needs before trusting a bet. Additive only: one new column, nothing existing changes.
--
--   bet_rules.terms   sentences copied from the listing's whole rule text (what must happen, who decides, a tie, an event
--                     called off, a missing figure, early close, a part payout) and Kalshi's own times (result due, last
--                     moment, wait before the money is paid), read by src/lib/bet-terms.ts from the answer the bets run
--                     already reads. Null until that run next reads the listing. No request is made for it.
alter table bet_rules add column if not exists terms jsonb;
