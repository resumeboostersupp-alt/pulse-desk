-- Small-company deals, companies' own newsrooms (owneryes, owner 2026-12-14: "look for articles this and put them in the
-- small company deals tab", pointing at a company's own newsroom release). Additive only.
--   company_newsrooms   one row per company (by CIK): its website (from the SEC's record of the company, the "About"
--                       paragraph of its own release, or the owner's short list), the newsroom feed or press-release
--                       listing found on it, and how reading it went. status: pending (site known, not looked at),
--                       found, none (no newsroom found), robots (robots.txt disallows it), refused (the host answered
--                       403, 418, 429, 451 or a bot check: never asked again until a person clears it), off-site.
create table if not exists company_newsrooms (
  cik text primary key,
  symbol text,
  site text not null,
  site_from text not null,
  feed_url text,
  list_url text,
  kind text,
  status text not null default 'pending',
  note text,
  refused_status int,
  checked_at timestamptz,
  last_read_at timestamptz,
  items_seen int not null default 0,
  hits int not null default 0,
  first_seen timestamptz not null default now()
);
create index if not exists company_newsrooms_status on company_newsrooms (status, last_read_at);
revoke all on company_newsrooms from public;
