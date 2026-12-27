-- algo3 (the learning engine, round 3 of 175, 2026-12-27; register 2026-12-27-algo3-skeptic-gate-read). Additive only:
-- two new columns on the engine's own proposals table, nothing else changes. The engine's nightly step
-- (src/lib/algo2/nightly.server.ts -> src/lib/algo3/engine.server.ts) writes the skeptic's verdict on each proposal
-- ('clears the skeptic' or 'held by the skeptic' with the failed checks, and each check's figures) and the night it was
-- read. No page, card or pick reads these columns; a verdict changes no status, chance or register entry.
alter table algo_proposals add column if not exists skeptic jsonb;
alter table algo_proposals add column if not exists skeptic_night date;
