-- sources2 round 2 (2026-12-19; owner: "Continue upgrading all of our data. Also look for new sources and upgrade
-- everything"): figures from the free outside sources this round adds, one row a figure and read, with the time it was
-- known. First user: Coin Metrics Community (bitcoin and ether exchange flows, coins on exchanges, MVRV, active
-- addresses), whose past days are revised as exchange addresses are relabelled, so a changed value is a NEW row (a
-- vintage), never an overwrite. A model may use a row only when known_at is at or before its own cut-off, taking the
-- newest known_at per (series, id, as_of) among those (/api/jobs?outside=asof&before=...).
--   series    what the figure is, prefixed by its source: 'coinmetrics:FlowInExUSD', 'coinmetrics:CapMVRVCur', ...
--   id        what it is about: 'BTC', 'ETH'
--   as_of     the figure's own time (the start of its UTC day for a daily figure)
--   known_at  when the site read it
--   value     the figure
-- Additive only.
create table if not exists outside_asof (
  series text not null,
  id text not null,
  as_of timestamptz not null,
  known_at timestamptz not null default now(),
  value double precision not null,
  primary key (series, id, as_of, known_at)
);
create index if not exists outside_asof_known on outside_asof (known_at desc);
create index if not exists outside_asof_latest on outside_asof (series, id, as_of desc, known_at desc);
revoke all on outside_asof from public;
