-- Whether a bet is one of several outcomes of which exactly one can win (a
-- "who wins?" question). Those are shown together as one question with its
-- leader. A bet that stands alone, or one rung of a ladder of thresholds, is not.
alter table bets add column if not exists exclusive boolean not null default false;
