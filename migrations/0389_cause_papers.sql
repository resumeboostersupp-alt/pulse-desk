-- cause3 (2026-12-30; register 2026-12-30-cause3-companies-own-words): the companies' own news papers (8-K, not results)
-- beside days drawn by lot, for the project's own research into what makes a stock jump. Research lane only: the words are
-- never on a page, in a log or in an answer without the cron secret. Additive only: one new table. Written by
-- src/lib/cause/papers.server.ts, which is OFF until switched on. The paper's time, subjects and form are in sec_filings.
--   list      1 beside the days drawn in cause1; 2 beside every big one-day move of the open years and its matched days;
--             3 drawn by lot from all such papers. ord: its place in that list.
--   words     deflated JSON: from a press release or not, its title (240 characters at most), its first paragraphs (1,100).
--   off_min   minutes the file's own time stands after the stored one: the proof of the clock.
--   why       why a paper was set aside; such a paper is not asked for again.
--   kind, good, rule   what the paper tells, 1 good or -1 bad, and the rule's version. Empty until the rules have passed.
create table if not exists cause_papers (
  accession text primary key,
  cik text not null,
  list smallint not null check (list between 1 and 3),
  ord integer not null,
  status text not null default 'due' check (status in ('due', 'done', 'aside')),
  why text,
  off_min integer,
  words bytea,
  kind text,
  good smallint,
  rule text,
  read_at timestamptz
);
revoke all on cause_papers from public;
