-- A plain-words key for a bet's question and outcome, so the same bet listed on
-- both exchanges can be found and its two prices set side by side. Empty when
-- the bet is a kind that is not compared (a game, or a question with no named outcome).
alter table bets add column if not exists match_key text not null default '';
create index if not exists bets_match_key on bets (match_key) where match_key <> '';
