-- For a two-sided bet that is not yes-or-no, such as a match between two teams,
-- the name of the second side. Empty for an ordinary yes-or-no bet.
alter table bets add column if not exists other text not null default '';
