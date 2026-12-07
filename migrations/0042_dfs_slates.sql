-- DFS salaries and player pools (2026-12-07, owner: "Can you try to get dfs salaries and player pools"). Additive only:
-- two new tables and their indexes, nothing else changes. Written by src/lib/dfs.server.ts.
--
-- dfs_snapshots: every read of a Daily Fantasy Fuel projections page (www.dailyfantasyfuel.com/<sport>/projections/
-- <site>), one row per player per read, appended and never updated, so salaries and DFF's projections build a history.
-- Retention: kept (no step removes rows). The page shows the slate's top 25 players by DFF's own projection to a
-- visitor without an account; the site never signs in, so a read holds at most those 25.
--   sport        nfl, nba, nhl, mlb          site       draftkings, fanduel
--   slate_date   the page's slate day        slate_id   the page's own slate code (window.url), '' when absent
--   read_at      when this site read the page; dff_updated_at the page's own "Updated At" time
--   proj         DFF's projection of fantasy points (theirs, not this site's); value_proj DFF's points per $1,000
--   team_total   DFF's implied team total for the game (data-proj_score)
--   extra        any other data- field the page carried (NHL lines, etc.), kept as given
create table if not exists dfs_snapshots (
  sport text not null,
  site text not null,
  slate_date date not null,
  slate_id text not null default '',
  player_id text not null,
  read_at timestamptz not null,
  dff_updated_at timestamptz,
  week integer,
  name text not null,
  first_name text not null default '',
  last_name text not null default '',
  pos text not null default '',
  pos_alt text not null default '',
  team text not null default '',
  opp text not null default '',
  loc text not null default '',
  spread real,
  over_under real,
  rest integer,
  inj text not null default '',
  team_total real,
  salary integer,
  opp_rank integer,
  l5_avg real,
  l10_avg real,
  szn_avg real,
  proj real,
  value_proj real,
  starter_flag integer,
  depth_rank integer,
  extra jsonb not null default '{}'::jsonb,
  primary key (sport, site, slate_date, slate_id, player_id, read_at)
);
create index if not exists dfs_snapshots_latest on dfs_snapshots (sport, site, read_at desc);

-- dfs_slate_grades: one row per DraftKings slate the forward test 2026-12-07-dfs-projection-vs-salary-forward looks at.
--   status       waiting (games not final or box scores not posted), graded, no pre-lock read, dropped
--   lock_at      the first game's scheduled start (the slate's lock); frozen_read_at the last read before it
--   players      [{id, name, team, pos, salary, proj, actual}] for every player scored; matched / unmatched counts
--   k            the points-per-$1,000 the salary-only baseline used (from earlier graded slates only)
create table if not exists dfs_slate_grades (
  sport text not null,
  site text not null,
  slate_date date not null,
  slate_id text not null default '',
  status text not null,
  tried_at timestamptz not null default now(),
  graded_at timestamptz,
  lock_at timestamptz,
  frozen_read_at timestamptz,
  n integer,
  unmatched integer,
  rho_proj real,
  rho_salary real,
  mae_proj real,
  mae_salary real,
  k real,
  sum_actual real,
  sum_salary real,
  note text not null default '',
  players jsonb not null default '[]'::jsonb,
  primary key (sport, site, slate_date, slate_id)
);
