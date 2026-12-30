-- cause1 (2026-12-30; register 2026-12-30-cause1-news-archive-and-its-clock): past headlines of the news feed the site's own
-- market-data key already reads, for the project's own research into what makes a stock jump. Research lane only: nothing
-- of it is ever on a page, in a log or in an answer without the cron secret. Additive only: one new table. Written by
-- src/lib/cause/reader.server.ts, which is OFF until switched on.
--   unit      'p:<day>:<n>' a window drawn by lot with its tickers, or 'd:<day>' one whole UTC day.
--   body      gzipped JSON of the stories: number, time made, time last changed, headline, at most 10 tickers and how many
--             there were, the source with its site, and the mark "talk of the move". No text, summary, author or link.
--   resume_at the last change time read, where a window was left half read; null when done.
--   why       why a window was set aside (the feed called the request wrong); such a window is not asked again.
create table if not exists cause_news (
  unit text primary key,
  kind text not null check (kind in ('pick', 'day')),
  from_at timestamptz not null,
  to_at timestamptz not null,
  symbols text[] not null default '{}',
  stories integer not null default 0,
  talk integer not null default 0,
  no_ticker integer not null default 0,
  pages integer not null default 0,
  done boolean not null default false,
  resume_at timestamptz,
  why text,
  body bytea,
  read_at timestamptz not null default now()
);
revoke all on cause_news from public;
