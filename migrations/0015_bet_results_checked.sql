-- The health picture counts bets graded in the last day; without this the count scans every graded bet.
create index if not exists bet_results_checked on bet_results (checked_at);
