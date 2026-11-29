-- Every price the collector sees, once per market per quote time.
create table if not exists price_points (
  symbol text not null,
  kind text not null,
  at timestamptz not null,
  price double precision not null,
  primary key (symbol, at)
);
create index if not exists price_points_at on price_points (at);

-- Every estimate the site makes, written down before the outcome is known,
-- then graded once it is. (kind, subject, slot) makes a repeat run harmless.
create table if not exists estimates (
  id bigserial primary key,
  kind text not null,
  subject text not null,
  slot text not null,
  made_at timestamptz not null default now(),
  due_at timestamptz not null,
  quoted double precision,
  detail jsonb not null,
  graded_at timestamptz,
  hit boolean,
  outcome jsonb,
  unique (kind, subject, slot)
);
create index if not exists estimates_open on estimates (kind, due_at) where graded_at is null;
create index if not exists estimates_kind on estimates (kind, graded_at);

create table if not exists collector_runs (
  id bigserial primary key,
  at timestamptz not null default now(),
  ok boolean not null,
  ms integer not null,
  note text not null
);
