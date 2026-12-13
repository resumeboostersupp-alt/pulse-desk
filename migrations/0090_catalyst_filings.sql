-- The catalyst identifier's filing history (catalysts4 stage B, 2026-12-13). Additive only: nothing existing is changed.
--
-- catalyst_filings   one row per SEC filing the identifier can type (8-Ks with their item numbers, offering papers,
--                    13D, tender offers, merger proxies, late-filing notices, delisting and deregistration forms), kept
--                    from the filing list the Under $10 context step ALREADY reads once a day per tracked company
--                    (data.sec.gov/submissions; src/lib/catalyst-id/filing-history.ts). No extra request is made.
--                    Written only while the step is switched on (/api/jobs?mode=catalyst-filings-on; off by default).
--                    Insert-only, keyed by the SEC accession number, so a re-read never duplicates or rewrites a row.
--                    Bounded by what the SEC's "recent" block lists: about 1,000 filings per company at most.
-- Numbered 0090 because 0082-0087 are held by patches in flight on 2026-12-13; renumber at merge if needed.
create table if not exists catalyst_filings (
  accession text primary key,
  symbol text not null,
  form text not null,
  day date not null,
  accepted_at timestamptz,
  items text[] not null default '{}',
  first_seen timestamptz not null default now()
);
create index if not exists catalyst_filings_symbol_day on catalyst_filings (symbol, day desc);
revoke all on catalyst_filings from public;
