-- pipeline9 (2026-12-21): where a listing's previous close came from, when it is not the price source's own bar of the
-- session before (src/lib/prev-close.ts): "closes_daily:<session>" or "universe_bars:<session>" names the site's store it
-- was taken from; "none:<session>" and the like say why there is none. Null: the source's own. Additive only: one new
-- nullable column with no default (no rewrite).
alter table universe_names add column if not exists prev_note text;
