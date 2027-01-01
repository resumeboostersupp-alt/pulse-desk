-- card44 (2027-01-01; no register entry: no test is started or changed). Additive only: one new table, nothing existing changes.
-- card_kept  every bet card once, so that it can be found later as it was first shown. `first`: the card's four lines and its figures,
--            copied from bet_shown. `more`: what stood behind "Show me more", put down once. `turns`: when the card later changed, was
--            taken back or was over, each with its time. `first` and `more` are never changed once written. No result, no later price
--            of a card that was taken back, and no score is in it. Written by src/lib/card44/keep.server.ts, off until switched on.
create table if not exists card_kept (
  venue text not null,
  id text not null,
  side text not null,
  kind text not null,
  first_at timestamptz not null,
  day date not null,
  unit_day date,
  ends_at timestamptz,
  first jsonb not null,
  more jsonb,
  more_at timestamptz,
  turns jsonb not null default '[]'::jsonb,
  primary key (venue, id, side, kind)
);
create index if not exists card_kept_first on card_kept (first_at desc);
revoke all on card_kept from public;
