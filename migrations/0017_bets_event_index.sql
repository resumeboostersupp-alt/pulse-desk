-- The list of questions reads a question's outcomes by its exchange and event, and so do the search across a whole
-- field and the page for one question. Until now nothing indexed that pair, so each of those walked every stored bet.
create index if not exists bets_event on bets (venue, event_id);
