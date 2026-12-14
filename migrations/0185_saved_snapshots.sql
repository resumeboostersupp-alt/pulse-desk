-- snapdb (2026-12-14): the saved copies the GitHub jobs used to commit into the repository (public/snapshots/*.json
-- and src/lib/macro-snapshot.ts). Every commit redeployed the whole site, so the copies are kept here instead, written
-- by the site's job route (/api/jobs?mode=save-snapshot, /api/jobs?snapshot=macro). One row per changed copy: an
-- unchanged copy (same content hash) is not stored again, so this is the copies' history, as the commits were. The
-- files already committed stay in the repository as the fallback and the back-history. Additive only.
create table if not exists saved_snapshots (
  id bigserial primary key,
  part text not null,
  saved_at timestamptz not null,
  stored_at timestamptz not null default now(),
  source text not null default '',
  hash text not null,
  body jsonb not null
);
create index if not exists saved_snapshots_part_saved on saved_snapshots (part, saved_at desc);
revoke all on saved_snapshots from public;
