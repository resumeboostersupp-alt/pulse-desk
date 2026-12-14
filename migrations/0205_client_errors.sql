-- clientwatch (2026-12-14): errors real browsers report (src/lib/client-errors.ts, POST /api/client-errors). One row
-- per report: the build, the path and tab name (no other query), a message and stack cut to 2 KB with queries and
-- e-mail shapes removed, the user-agent family (never the full string), whether a service worker controlled the page,
-- whether anyone was signed in (yes/no only) and a 16-hex hash of a random id the browser keeps (never linked to a
-- person or an account). Kept 30 days: the route deletes older rows. Additive only.
create table if not exists client_errors (
  id bigserial primary key,
  at timestamptz not null default now(),
  client_at timestamptz,
  kind text not null,
  build text not null default '',
  path text not null default '',
  tab text not null default '',
  message text not null,
  stack text not null default '',
  ua text not null default '',
  sw boolean not null default false,
  signed_in boolean not null default false,
  browser text not null default ''
);
create index if not exists client_errors_at on client_errors (at);
revoke all on client_errors from public;
