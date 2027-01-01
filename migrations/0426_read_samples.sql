-- read1 (2027-01-01; no register entry: no test is started or changed). Additive only: one new table, nothing existing changes.
-- read_samples  ONE raw answer of each source on a fixed list (src/lib/read/wanted.ts), as the publisher sent it to the site
--               anyway, cut short: for the second reader (src/lib/read/card.ts). No request is made for it. Left out before it is
--               written: how a question ended, whatever is over, names, wallets and keys. `cut`: how long each shortened list
--               was. Written once a source by src/lib/read/samples.server.ts, off until switched on; at most 200 kB a source.
create table if not exists read_samples (
  source text primary key,
  address text not null,
  taken_at timestamptz not null,
  bytes integer not null,
  body jsonb,
  cut jsonb not null default '{}'::jsonb,
  note text not null default ''
);
revoke all on read_samples from public;
