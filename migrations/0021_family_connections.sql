-- The family's sign-in for Claude (the read-only MCP connector at /api/mcp): OAuth clients that registered themselves,
-- one-time authorization codes, and access/refresh tokens. Codes and tokens are stored only as SHA-256 hashes, each with
-- the family member's name and a keyed fingerprint of their access code, so removing a person from FAMILY_ACCESS or
-- changing their code cuts their tokens off on the next request. Expired rows are deleted as new ones are written.
create table if not exists family_oauth_clients (
  client_id text primary key,
  client_name text not null default '',
  redirect_uris jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists family_oauth_codes (
  code_hash text primary key,
  client_id text not null,
  redirect_uri text not null,
  code_challenge text not null,
  person text not null,
  binding text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists family_oauth_tokens (
  token_hash text primary key,
  kind text not null check (kind in ('access', 'refresh')),
  client_id text not null,
  person text not null,
  binding text not null,
  grant_id text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists family_oauth_tokens_grant on family_oauth_tokens (grant_id);
create index if not exists family_oauth_tokens_expires on family_oauth_tokens (expires_at);
create index if not exists family_oauth_codes_expires on family_oauth_codes (expires_at);
