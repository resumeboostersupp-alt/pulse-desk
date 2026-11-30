-- The forward record for prediction-market bets. Once a day the price of each
-- actively traded bet that closes within about six weeks is written down; when
-- the bet settles, how it settled is written beside it. A mark is never edited.
create table if not exists bet_marks (
  venue text not null,
  id text not null,
  day date not null,
  price double precision not null,
  bid double precision not null,
  ask double precision not null,
  category text not null default '',
  closes_at timestamptz not null,
  primary key (venue, id, day)
);
create index if not exists bet_marks_closes on bet_marks (closes_at);

-- One row per bet once its outcome is known. `yes` is null when the exchange
-- voided it or never reported a result, so it is not asked about again.
create table if not exists bet_results (
  venue text not null,
  id text not null,
  yes boolean,
  checked_at timestamptz not null default now(),
  primary key (venue, id)
);
