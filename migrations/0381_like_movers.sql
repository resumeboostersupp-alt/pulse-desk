-- rise8 (2026-12-30): for each US stock the site lists, the 20 stocks whose daily moves were most like its own over the last
-- year or so, worked out from stored closes once a week (src/lib/rise/movers.server.ts), so that no page works it out.
-- Additive only: one new, small table, one row a week (about 200 KB, gzipped; at most 60 rows are kept).
--
--   to_day   the last session whose move was used. A day is only ever read with a list that ends before it.
--   stocks   how many stocks the list covers.
--   body     gzipped JSON {s: symbols, f: each one's fifth by daily swing, l: "1" where it may stand among like movers,
--            m: for each stock the rows of its like movers, most alike first}.
create table if not exists like_movers (
  to_day date primary key,
  stocks integer not null check (stocks > 0),
  body bytea not null,
  made_at timestamptz not null default now()
);
revoke all on like_movers from public;
