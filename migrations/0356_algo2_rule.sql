-- algo2 (the learning engine, round 2 of 175, 2026-12-27; register 2026-12-27-algo2-learning-rule-forward, version
-- algo-rule-v1). Additive only: two new tables, nothing else changes. The engine's nightly step (collector house lane,
-- src/lib/algo2/nightly.server.ts) writes here only; no page, card or pick reads these tables, and nothing here changes a
-- shown chance until the registered entry PASSES at its judge date (2027-02-20) and the owner is asked.
--   algo_rule_weights  one row per group per night: the rule's weights after that night's update (members ours, base,
--                      temper, sharpen, recal), the base rate and recal fit the members use until the next update, the
--                      rows used and the newest graded_at used (so the forward record can be replayed exactly).
--   algo_rule_blend    one row per first crowd row (subject) made from 2026-12-28 on: the blend from the newest update
--                      strictly before its write, beside our own chance as written. Never shown.
create table if not exists algo_rule_weights (
  grp text not null,
  night date not null,
  at timestamptz not null,
  version text not null,
  weights jsonb not null,
  base double precision not null,
  recal jsonb,
  rows_used integer not null default 0,
  graded_through timestamptz,
  written_at timestamptz not null default now(),
  primary key (grp, night, version)
);
create table if not exists algo_rule_blend (
  subject text not null,
  grp text not null,
  made_at timestamptz not null,
  version text not null,
  night date not null,
  ours double precision not null,
  blend double precision not null,
  written_at timestamptz not null default now(),
  primary key (subject, version)
);
create index if not exists algo_rule_blend_grp_made on algo_rule_blend (grp, made_at);
revoke all on algo_rule_weights from public;
revoke all on algo_rule_blend from public;
