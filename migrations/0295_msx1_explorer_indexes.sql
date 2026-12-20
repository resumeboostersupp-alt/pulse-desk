-- migration-safety: allow index on marketstack_tickers: applied in production 2026-12-20 (build e5abee27) before this check existed; about 180,000 rows, built in seconds at deploy time, and never re-run (_migrations tracks by name).
-- migration-safety: allow index on marketstack_queue: applied in production 2026-12-20 (build e5abee27) before this check existed; about 79,000 rows, built in seconds at deploy time, and never re-run (_migrations tracks by name).
-- The Marketstack explorer (msx1, 2026-12-19; owner: "I need to access all of it in the site"). Additive only: indexes,
-- so every explorer query is a paged index read, never a scan of the 179,758-row ticker directory.
--   marketstack_tickers_name_ts   word-prefix search on names ("apple:* & inc:*"), built-in text search, no extension
--   marketstack_tickers_sym_pat   symbol prefix search (a ~>=~ / ~<~ range)
--   marketstack_tickers_mic       the exchange filter and each exchange's ticker count
--   marketstack_tickers_country   the country filter
--   marketstack_queue_ms_symbol   a directory ticker to its work-list row by Marketstack's spelling ("SHEL.XLON")
--   marketstack_queue_due         the coverage view's rotation dates
--   marketstack_queue_etf         the fund filter (a few thousand rows of the work list)
create index if not exists marketstack_tickers_name_ts on marketstack_tickers using gin (to_tsvector('simple', name));
create index if not exists marketstack_tickers_sym_pat on marketstack_tickers (symbol text_pattern_ops);
create index if not exists marketstack_tickers_mic on marketstack_tickers (mic, symbol);
create index if not exists marketstack_tickers_country on marketstack_tickers (country_code, symbol);
create index if not exists marketstack_queue_ms_symbol on marketstack_queue (ms_symbol);
create index if not exists marketstack_queue_due on marketstack_queue (eod_asked) where rank < 1000000;
create index if not exists marketstack_queue_etf on marketstack_queue (symbol, ms_symbol) where etf;
