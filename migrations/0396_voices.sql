-- sent1 (2026-12-30; register 2026-12-30-sent1-how-a-voice-source-is-added): what people and central banks say, counted
-- once and kept without names. Additive only. Nothing on the site reads the counts yet.
-- voice_items: short-lived. words and same go after 72 hours, writer (a hash with a salt drawn anew each UTC day) after
-- 48, the row after 8 days; id is a hash of the item's own number, so nothing here leads back to a post or a person.
-- voice_hours: kept. One row for a source, a subject, an hour and the version of the rules that counted it.
-- bank_speeches: titles of central banks' speeches with the bank, never the speaker.
create table if not exists voice_items (
  source text not null,
  id text not null,
  at timestamptz not null,
  read_at timestamptz not null,
  writer text,
  words text not null default '',
  same text,
  program boolean not null,
  link boolean not null,
  repeated boolean not null,
  subjects text[] not null,
  tones smallint[] not null,
  counted boolean not null default false,
  primary key (source, id)
);
create index if not exists voice_items_same on voice_items (same, at) where same is not null;
create index if not exists voice_items_read on voice_items (read_at);
revoke all on voice_items from public;
create table if not exists voice_hours (
  source text not null,
  subject text not null,
  hour timestamptz not null,
  rules integer not null,
  items integer not null,
  voices integer not null,
  links integer not null,
  programs integer not null,
  doubles integer not null,
  good integer not null,
  bad integer not null,
  first_read_at timestamptz not null,
  last_read_at timestamptz not null,
  primary key (source, subject, hour, rules)
);
revoke all on voice_hours from public;
create table if not exists bank_speeches (
  source text not null,
  id text not null,
  day date not null,
  at timestamptz,
  read_at timestamptz not null,
  who text not null,
  title text not null,
  link text not null,
  primary key (source, id)
);
revoke all on bank_speeches from public;
