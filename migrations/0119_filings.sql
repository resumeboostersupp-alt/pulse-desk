-- filings (2026-12-14): what the companies' own filings say, point in time (register family filings-2026-12-14;
-- research/filings-plan.md). Additive only: five new tables, nothing existing changes. No filing text is stored: only
-- derived figures, section sizes and hashes, and at most five short changed sentences per section for the panel.
--
--   filing_companies  one row per scan company the reader has started: its filing lists read per pass (pass 1: 2018 on;
--                     pass 2: 2001 to 2018), whether each pass's documents are all handled, and its XBRL read.
--   filing_queue      one row per filing the reader handles: 10-K / 10-Q (main paper read), 8-K item 2.02 (EX-99.1
--                     read), 8-K item 4.01 (main paper read), and with no document read: 10-K/A, 10-Q/A, NT 10-K,
--                     NT 10-Q, 8-K item 4.02. accepted_at is the SEC acceptance time (digest.ts acceptedAt). status:
--                     due, served (sent to the Actions job), done (its features stored), skip (three serves unanswered,
--                     or no document).
--   filing_features   one row per filing and version: the registered features (src/lib/filings/define.ts, xbrl.ts) as
--                     a JSON object, known from known_at (= accepted_at), entered at entry_session's open.
--   filing_sections   one row per filing and registered section: words, sentences, a hash of the section's text.
--   filing_changes    for a periodic filing with a year-earlier match: per section, the share of new sentences and up to
--                     five added and five removed sentences (the panel's "what changed"), with the earlier accession.
--   filing_events     the registered B1 events (going concern, material weakness, restatement, late filing, auditor
--                     resignation) with the sentence that says it, where there is one.
-- Written only by the filings reader's store call (/api/jobs?filings=store, the filings-features.yml Actions job), and
-- only while the owner's switch is on (/api/jobs?mode=filings-on). Size cap in code: 400 MB across the five tables.
create table if not exists filing_companies (
  cik text primary key,
  symbol text,
  lists1_at timestamptz,
  lists2_at timestamptz,
  pass1_done boolean not null default false,
  pass2_done boolean not null default false,
  facts_at timestamptz,
  facts_status text,
  first_seen timestamptz not null default now()
);
create table if not exists filing_queue (
  accession text primary key,
  cik text not null,
  form text not null,
  kind text not null,
  filed date not null,
  accepted_at timestamptz,
  report_date date,
  items text not null default '',
  primary_doc text not null default '',
  pass smallint not null,
  status text not null default 'due',
  tries smallint not null default 0,
  served_at timestamptz,
  done_at timestamptz,
  note text,
  first_seen timestamptz not null default now()
);
create index if not exists filing_queue_due on filing_queue (pass, cik, filed) where status in ('due', 'served');
create index if not exists filing_queue_cik on filing_queue (cik, filed);
create table if not exists filing_features (
  accession text not null,
  version text not null,
  cik text not null,
  known_at timestamptz,
  entry_session date,
  f jsonb not null default '{}'::jsonb,
  written_at timestamptz not null default now(),
  primary key (accession, version)
);
create index if not exists filing_features_cik on filing_features (cik, known_at);
create table if not exists filing_sections (
  accession text not null,
  section text not null,
  words integer not null,
  sentences integer not null,
  sha text not null,
  primary key (accession, section)
);
create table if not exists filing_changes (
  accession text not null,
  section text not null,
  prior_accession text not null,
  share_new double precision,
  added jsonb not null default '[]'::jsonb,
  removed jsonb not null default '[]'::jsonb,
  written_at timestamptz not null default now(),
  primary key (accession, section)
);
create table if not exists filing_events (
  accession text not null,
  arm text not null,
  cik text not null,
  accepted_at timestamptz,
  entry_session date,
  quote text,
  written_at timestamptz not null default now(),
  primary key (accession, arm)
);
create index if not exists filing_events_cik on filing_events (cik, accepted_at desc);
revoke all on filing_companies from public;
revoke all on filing_queue from public;
revoke all on filing_features from public;
revoke all on filing_sections from public;
revoke all on filing_changes from public;
revoke all on filing_events from public;
