-- Every stock (marketstack3 stage b, 2026-12-14; owner: "Add all stocks. Non negotiable."). Additive only.
--
-- universe_names   one row a listing in the site's whole universe: every ticker Marketstack's directory lists with
--                  end-of-day rows (US exchanges, US OTC markets, foreign exchanges) and every listing in the site's
--                  own US directory. Its newest stored close, the day of that close and where it came from (the nightly
--                  Yahoo scans, Yahoo's daily read, or Marketstack), so every row can say how old its price is.
--                  yahoo: the symbol asked of Yahoo (null where Yahoo's spelling is not known); yahoo_tries: answers
--                  with nothing for it in a row (at 3 it is priced by Marketstack's rotation instead).
-- marketstack_queue.free_daily   true when a free daily source prices the listing, so Marketstack's catch-up rotation
--                  skips it (its budget goes to history and to the listings nothing else prices).
-- Numbered 0107: main's newest is 0091 and patches in flight hold 0092 to 0106; renumber at merge if needed.
create table if not exists universe_names (
  symbol text primary key,
  ms_symbol text not null,
  name text not null default '',
  mic text not null default '',
  country text,
  venue text not null,
  yahoo text,
  price double precision,
  prev_close double precision,
  price_day date,
  price_source text,
  read_at timestamptz,
  yahoo_tries integer not null default 0,
  yahoo_asked date,
  added_at timestamptz not null default now()
);
create index if not exists universe_names_venue on universe_names (venue, country);
create index if not exists universe_names_name on universe_names (lower(name) text_pattern_ops);
create index if not exists universe_names_price on universe_names (price);
create index if not exists universe_names_due on universe_names (yahoo_asked nulls first) where yahoo is not null;
alter table marketstack_queue add column if not exists free_daily boolean not null default false;
revoke all on universe_names from public;
