-- nextlevel bet 5 part 1 (2026-12-14): how often each page and sub-tab is opened (src/lib/tab-opens.ts). Counts only:
-- a New York day, a page id, one of that page's own sub-tab keys ('' for none) and a number. No person, no browser
-- id, no address beyond the page id. Added to by the page shell's batched counts (at most one batch per browser every
-- ten minutes), never edited otherwise. Additive only.
create table if not exists tab_opens (
  day date not null,
  tab text not null,
  view text not null default '',
  opens integer not null default 0,
  primary key (day, tab, view)
);
revoke all on tab_opens from public;
