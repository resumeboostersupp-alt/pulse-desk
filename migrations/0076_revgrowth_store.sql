-- The revenue-growth history test's working store (revgrowth2, 2026-12-09). Additive only; nothing existing reads or
-- writes this table.
--
-- revgrowth_store  what the deployed server keeps of the SEC's quarterly Financial Statement Data Sets while the
--                  registered history test (register family revgrowth-2026-12-08) is gathered and scored there
--                  (src/lib/revgrowth-history.server.ts):
--                    kind 'facts'  one gzipped JSON pack per data-set file and group of companies: every 10-Q/10-K
--                                  filing (company, period, form, acceptance time, filer status) and its revenue facts;
--                    kind 'rows'   one gzipped JSON pack per group of companies: the decision rows worked out from them.
--                  About 60 files x 32 groups of small packs (tens of megabytes in all). Emptied by
--                  /api/jobs?revgrowth=purge once the scored results file is on the site.
create table if not exists revgrowth_store (
  kind text not null,
  file text not null default '',
  part integer not null,
  body bytea not null,
  n integer not null default 0,
  at timestamptz not null default now(),
  primary key (kind, file, part)
);
revoke all on revgrowth_store from public;
