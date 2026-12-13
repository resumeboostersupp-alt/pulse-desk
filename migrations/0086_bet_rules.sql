-- bestbets 2026-12-12 (owner: "We need the best bets and the reason why"): the start of the rule text of every bet
-- listed on both exchanges, so the page that sets two listings side by side can show how each one settles instead of
-- "none named". Additive only: one new table, nothing existing changes.
--
--   bet_rules   one row per exchange and bet whose match key is also held on the other exchange: the first 400
--               characters of the listing's own rule (Kalshi rules_primary, Polymarket description), from the answer
--               the bets run already reads. Rewritten by that run (src/lib/bets.server.ts writeBetRules); a bet that
--               left the stored list is dropped. A page view only reads it. No request is made for it.
create table if not exists bet_rules (
  venue text not null,
  id text not null,
  rule text not null default '',
  at timestamptz not null default now(),
  primary key (venue, id)
);
revoke all on bet_rules from public;
