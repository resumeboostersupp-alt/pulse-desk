-- Every listing's page (stocks6, 2026-12-14; owner: "Ok well all of those tickers aren't showing"). Additive only.
-- A market page for a listing with no daily chart reads its stored close from universe_names by the site's spelling
-- ("SHEL.L") or Marketstack's ("SHEL.XLON"); this index serves the second without a scan of every listing.
create index if not exists universe_names_ms_symbol on universe_names (ms_symbol);
