# catalysts4 design note: a typed, measured catalyst identifier (phase 1, read-only), 2026-12-12

Owner: "Let's also try to upgrade our catalyst identifiers for the best things that will make a stock explode".
Base: origin/main 865c1cb. Nothing was changed to write this. No typecheck, test or build was run.
One outside request was made: a single GET of the halts feed for a past date (section 3, tier B).

## 1. The blunt answer

The site cannot today say which catalyst types move stocks most, because it has almost no dated event history.

- The news store (`news_items`) began on 2026-12-07. It holds five days. It deletes rows after 180 days. Bodies are
  never read: a row is a headline plus at most 300 characters of the feed's own summary.
- It is thin as well as young: 82 stories in the last day, 500 in the served stream, 323 of them from one wire
  (PR Newswire). GlobeNewswire, where most small-cap releases are issued, is a refused host.
- 8-K filings: the site keeps ONE 8-K per company (the newest), with its item codes and filing day, for tracked
  Under $10 names only. No headline, no exhibit text, no time of day, no past 8-Ks.
- The "8-K / earnings release reading" the brief mentions does not exist: `src/lib/revgrowth-text.ts` says
  "NOT WIRED TO A READER YET"; the growth card's evidence is XBRL figures only.
- No history at all for: FDA decision dates (PDUFA), complete response letters, adcomm votes, trial readouts,
  M&A, offerings as events, 13D, index changes, short reports, analyst rating changes, lock-ups, guidance.
- Halts: 60 days kept. Short interest: 6 settlement dates. openFDA approvals: the last 45 days, overwritten.
  ClinicalTrials: the next 30 days, overwritten. USAspending: 10 days, or the strategic-materials list only.
- Float and market-cap history: not stored anywhere.

The one event type with real history is earnings: a cached calendar archive of 4,758 days (2008-01-02 to
2026-11-30) and Yahoo daily bars with volume for 3,896 symbols (five years, 2021-12 to 2026-12). Both sit in the
main checkout's `data/cache` (git-ignored, on this machine only).

So an honest stage B can measure, on this machine: earnings (by surprise sign and size, by company size) and
price-defined events. Every other type needs history filled first, and section 3 says from where.

## 2. What is stored, by event type

| Event | Stored? | Where | Depth | Text kept | Time of day |
|---|---|---|---|---|---|
| News and press headlines | yes | table `news_items` (0030) | from 2026-12-07; 180 days kept | title + 300-char summary | yes (published, first seen) |
| News event forward record | yes | kv `news-events-forward` | from 2026-12-08; contract, FDA, offering only | headline | yes |
| Coverage spikes | yes | estimates `coverage-spike-day` | from 2026-12 | none | day |
| 8-K | newest one only | kv `cheap-context` | 1 filing; Under $10 tracked names | item codes only | no |
| Exhibit 99 / release text | NO | - | - | - | - |
| Offering forms (S-1/S-3/424B) | partial | kv `cheap-context` `.offerings` | 365 days, 5 at most, Under $10 names | form + day | no |
| Going-concern words | current | kv `cheap-context` `.concern` | newest hit in 15 months | none | no |
| Listing notice (8-K 3.01) | newest | kv `cheap-context` | newest in 365 days | none | no |
| Listing / delisting / ticker change | yes | table `listing_events` (0074) | from 2026-12-08 | detail | day |
| Earnings dates | next only | kv `catalysts:<SYM>`, `catalysts-calendar` | future days only | - | before/after flag |
| Earnings results | thin | kv `earnings-outlook:<SYM>` | last 4 quarters, only for stocks someone opened; source gated | - | no |
| Earnings moves | static | `catalyst-size-data.ts` | 8 past |moves| per stock, no dates | - | - |
| Guidance | NO | headline tag only | - | - | - |
| FDA approvals | window | kv `feed:openfda` | 45 days, 60 rows, overwritten | brand, sponsor | day |
| FDA adcomm | upcoming | kv `catalysts-macro` | future only, sector-wide | title | day |
| PDUFA dates, CRLs | NO | - | - | - | - |
| Trial readouts | NO | kv `feed:sweep2-trials` is the next 30 days, phase 3, 40 rows | - | - | - |
| Contract awards | window | kv `feed:sweep2-usaspending`, `strategic:usaspending` | 10 days; or strategic list since 2026-12-07 | description | day |
| Halts | yes | estimates `halt` | 60 days | reason code | yes |
| Splits / reverse splits | partial | `price_adjustments`, `marketstack_splits` | 60 days detected; Marketstack 15 years where read | - | day |
| Dividends | partial | `marketstack_dividends` | where read | - | day |
| Index adds/drops | NO | - | - | - | - |
| 13D / activist | NO | no reader | - | - | - |
| Insider Form 4 | rolling | kv `sec-form4:<SYM>` | newest 12 filings | fields | day |
| Short interest | yes | kv `short-interest:<date>` | 6 dates (about 3 months) | - | - |
| Short-seller reports | NO | - | - | - | - |
| Analyst rating changes | NO | headline tag only | - | - | - |
| Lock-ups | NO history | computed for the next window; source gated | - | - | - |
| M&A | NO | headline tag; newest 8-K items | - | - | - |
| Bankruptcy (8-K 1.03) | NO history | only if it is the newest 8-K | - | - | - |
| Options implied move | NO history | hourly cache; iv30 per day from 2026-12-07, source gated (frozen) | - | - | - |
| Float | NO | - | - | - | - |
| Market cap history | NO | derivable: `sec-history` shares x close, Under $10 names | - | - | - |
| Daily prices, site | yes | `screen_days` from 2026-11-04; `closes_daily` 2 years, no volume | about 2,488 names | - | - |
| Daily prices, research | yes | `tiingo_bars` from 2000 incl. delisted (scorer only, 372 stored); `marketstack_bars` 15 years (11 stored) | - | - | - |
| Daily prices, this machine | yes | `data/cache/cheap-stocks-yahoo-*` | 3,896 symbols, 5 years, OHLCV | - | - |
| Earnings calendar archive, this machine | yes | `data/cache/earnings-swing-nasdaq/` | 4,758 days, 2008 to 2026-11-30 | - | time field often "not supplied" |

Survivorship: the Yahoo files and both universe lists are today's listings. Only the Tiingo sample holds dead
companies, and only 372 tickers are stored so far.

Company size: `universe-data.ts` ($1B+) and `cheap-universe-data.ts` ($100M+) carry today's cap. Below $100M
there is no cap except shares x price for Under $10 names with SEC quarters read (751 of 2,127). The earnings
archive carries a cap string per row; I have not yet established whether it is the cap on the report day or on
the download day. If it is the download day it is look-ahead and will not be used as the size bucket.

## 3. Where history can come from

Tier A. Measurable now, on this machine, no new source:
- Earnings reports x surprise sign/size x size bucket: day move, 1/5/20-session move, run-up before, held or
  faded, volume ratio. `earnings-surprise.json` holds four quarters per stock; older quarters have dates but no
  surprise, so "beat/miss" cells are about one year deep and "earnings (any)" cells are five years deep.
- Price-defined events: a 25%+ day, a gap, a 3x volume day. These are outcomes, not catalysts. They give the
  base rate each catalyst type must beat ("a random day for a stock this size moves 25%+ x% of the time").

Tier B. Free, not refused, has history, needs a backfill job:
- Halts: `https://www.nasdaqtrader.com/rss.aspx?feed=tradehalts&haltdate=MMDDYYYY` answers past days. Checked
  once: 2024-06-03 returned 200 with 91 halts. About 1,255 requests cover five years. Reason codes are the best
  free proxy for "news pending" (T1), volatility pauses (LUDP) and listing trouble. The same host the site
  already reads; I propose one request every 3 seconds, cached to disk, run once.
- openFDA drugs@FDA: every approval with its date since the 1930s, by sponsor name (no ticker; needs a
  name match with a labelled check). Approvals only. Rejections are not in it.
- ClinicalTrials.gov: completion and results-posting dates with history. Not the press-release date of the
  topline result, which is when the stock moves. Useful for the upcoming list, weak for the study.
- USAspending: awards by recipient name with history (name match needed).

Tier C. Needs the deployed server's SEC reader (sec.gov is refused from this machine; I can write and unit-test
the reader but cannot run it):
- `data.sec.gov/submissions/CIK##########.json` lists every filing of a company: form, 8-K item codes, filing
  day and acceptance time to the second, back many years. One request per company. This single source gives
  typed, timed history for: results (2.02), material agreement (1.01), agreement terminated (1.02), bankruptcy
  (1.03), acquisition completed (2.01), restructuring (2.05), impairment (2.06), delisting notice (3.01),
  unregistered share sale (3.02), auditor change (4.01), restatement (4.02), change of control (5.01), executive
  change (5.02), charter change including reverse splits (5.03), other events (7.01/8.01), plus forms: S-3 and
  424B5 (shelf and takedown), SC 13D (activist), SC TO-T / DEFM14A (tender, merger vote), NT 10-K/10-Q (late
  filing), 25 and 15 (delisting, deregistration), Form 4 (insider).
- This is the core of stage B. At the reader's present pace (40 companies per 30 seconds while a backlog exists)
  the 2,488 + 2,127 names take about an hour of reader time, spread over its normal lanes.
- Item codes are coarse: 8.01 and 7.01 cover almost anything. Splitting them into "FDA approval" vs "contract"
  needs the exhibit headline, one more request per filing. I propose reading the first lines of exhibit 99.1
  only for 8-Ks with items 7.01/8.01/1.01/2.02 on days the stock moved 10%+ and for all new filings going
  forward. Owner decision 2 covers its cost in reader budget.

Tier D. Not available without an owner decision:
- PDUFA dates and complete response letters (no free dated history; companies disclose them in releases).
- Analyst rating changes, short-seller report dates, index change announcements (S&P refused this site),
  lock-up expiries (source gated), options implied move history (source gated), float.
- GlobeNewswire releases (refused). A paid news API with history would fill most of tier D's text events;
  `research/betsmedia2-paid-news-apis.md` already prices those.

## 4. The identifier: `src/lib/catalyst-id/`

Pure, no I/O, runs under node:test.

Input (one union type): a `news_items` row (title, summary, source, lane, tickers, published), an 8-K (form,
item codes, day, exhibit headline when read), a calendar row (`Catalyst`), an openFDA approval or recall, a
ClinicalTrials row, a USAspending award, a halt (reason code), a filing-list row (form + day).

Output:
```
{ type, subtype, direction: "positive" | "negative" | "unknown",
  magnitude: { dollars?, pctOfCap?, pctOfRevenue?, guidancePct?, phase?, years?, premiumPct?, ratio? },
  timing: "scheduled" | "surprise", confidence: "firm" | "possible",
  matched: [{ rule, text }], pumpPattern?: true, key }
```
`matched` is the literal phrase that fired each rule, so every chip can show why. `key` is the de-duplication
key: ticker + type + session, so one event seen as an 8-K, a release and three news echoes is one event with
its sources listed (the 8-K outranks the release, which outranks news).

Types (26): earnings (beat / miss / in line / mixed, with guidance raised / cut / kept), guidance
pre-announcement, FDA decision (approval / CRL / adcomm for / against / clearance / designation), trial readout
(phase; met / missed primary endpoint; halted), M&A (target with premium / acquirer / rumour / terminated),
contract or award, partnership or licensing (upfront $), offering (public / registered direct / private
placement / ATM / convertible / warrant exercise), reverse split, buyback, special dividend, activist 13D,
insider cluster buy, index add / drop, short report, halt (by code), going concern, bankruptcy, delisting
notice, compliance regained or uplisting, management change, lawsuit / probe / recall, approval or patent
abroad, crypto-treasury announcement and AI pivot (both flagged as a known pump pattern, direction unknown).

Rules: ordered, finance-specific, each with negation handling ("did not meet", "fails to", "terminates
agreement", "withdraws offering", "no longer expects"). Law-firm solicitations ("shareholder alert", "lead
plaintiff deadline"), which are 62 of the 500 stream items, are their own subtype and never count as a lawsuit
event against the company. Structured inputs outrank text: a halt code, an 8-K item code or a form type decides
the type; text only refines the subtype and direction.

Sharing: `src/lib/sentiment-core/` is not on main yet. I will keep negation and duplicate-headline helpers
behind `catalyst-id/text-port.ts` (today wrapping `headline-tone-v2.ts` NEGATION_CUES and `news-pipeline.ts`
normTitle) and switch the port to sentiment-core when it lands. The existing `EVENT_RULES` in
`news-pipeline.ts` stay as they are (a frozen forward record reads three of their kinds); the new identifier
is additive and shown beside them.

## 5. Measuring it

- Fixture: at least 400 real stored items, labelled by hand BEFORE any rule is written, type + direction per
  item, written to `data/fixtures/catalyst-id-labels.json` with the label date. Split by item-id hash: half
  "dev" (rules may look), half "held out" (scored once, reported, never used to tune).
- Source of items: the 500 served by the live News stream (read through the signed-in page, the site's own
  data), plus stored structured rows (halts fixture, calendar rows, openFDA rows).
- Limits I can already see: five days of news from one dominant wire means some types will have few or no
  real cases (13D, index change, short report, reverse split, going concern). For a type with under 10 held-out
  cases the precision is reported with its count and the type is shown as "possible" regardless. I will not
  write synthetic headlines into the accuracy fixture. Synthetic cases go in unit tests only, labelled as such.
- Reported per type: precision, recall, N, on held-out and dev separately; direction accuracy where a
  direction is given. Under 0.7 held-out precision, or too few cases: chip reads "possible: <type>".
- The comparison row: today's `EVENT_RULES` scored on the same held-out half.

## 6. The event study (stage B)

Registered in `research/register.json` before any outcome is computed, as a descriptive study plus one family
of tests (BH q = 0.10):
- H1 size: each type's share of 25%+ moves (day 0 to +1) exceeds the matched base rate for the size bucket.
- H2 direction after the news (entry at the close after the event, costs taken): tested once per type.
  Expectation stated in advance: mostly fails, as insights-2026-12-12 found for every direction claim.
- Size buckets: under $100M, $100M to $1B, $1B to $10B, above; and price under $10 or not.
- Per cell: N, median and 90th-centile |move| on the day and over 1/5/20 sessions, share 10%+ and 25%+, up vs
  down split, run-up share (move in the 5 sessions before as a share of the total), held or faded at 5 and 20
  sessions, volume ratio. Cells under 30 events say "too few".
- Run locally for tier A. For tiers B and C the same scorer runs as a deployed job over the filled stores and
  writes a results blob; until it has run, those rows say "history being filled: N events so far".
- Survivorship is stated on the table. The Tiingo sample is used as a check where it has the ticker.

## 7. The two lists (stage C)

"Most likely to explode next": stocks with a scheduled catalyst in the next 20 sessions.
Score = type base rate for the size bucket (from section 6) x indicator multipliers, each shown:
squeeze fuel (short interest, days to cover: stored), volatility contraction (20-day vs 120-day range: stored),
this company's own past reactions (earnings: stored), implied vs own past moves (only where an options chain is
stored today; no history, so untested), float (NOT available: shown as "no float source", shares outstanding
used and named as such), dilution overhang as a negative flag (shelf or ATM on file from the stored filing
list: the minimal flag; the full dilution brief is left unbuilt).
Scheduled catalysts available today: earnings dates (255 stocks dated), sector-wide FDA adcomm days, phase 3
primary-completion dates (40 rows, estimated windows), ex-dividend and split days. There is no PDUFA calendar,
so "FDA decision in 12 days" chips cannot be built without tier D.
The composite is registered before outcomes and is forward-first: a daily recorder writes the top 20 and the
rest, graded at +1/+5/+20 sessions on |move| >= 10% and 25%. Badge "untested" until judged.

"Just happened": events identified in the last 2 sessions, each with its type's record of continuation vs fade.

Every row: one sentence of why, built from the factors that are lit, and one of what would make it wrong
(shelf on file, earnings inside the window, thin trading, one-product company, type record under 30 events).
No orders, sizes or advice. Size record, not a direction call.

Chips (stage A, display only): stock page, chart Catalysts markers, News tab, Under $10 wide list, and one
"shown beside, not counted" line in the evidence block. confluence-v1 is untouched; a v2 is proposed separately.

## 8. Not in scope, said now

- The approval-chance model and the upward expected-value ranking from catalysts3's two follow-ups need PDUFA
  dates and outcome history that are not stored (tier D). I will build the published base-rate table with its
  citations and show it labelled as the published rate, not a model of ours, and leave the adjusted model as
  an owner decision.
- Options indicators (implied move history, skew, unusual volume): source gated; left out, named on the page.
- Sector as a third study dimension: cells get too small; sector is a filter with a "too few" notice.

## 9. A defect found while reading

`src/lib/chart-catalysts.server.ts` awardsSource reads `store?.byTicker`, but the feed cache stores
`{ at, data: { byTicker } }` (`strategic.server.ts` reads `.data.byTicker`). On the live site the chart's
Contracts layer therefore never has an award. Its test seeds the unwrapped shape, so it passes. I will fix it
in stage A with a test that fails first.

## 10. Owner decisions

1. Halt history backfill: about 1,255 polite requests to nasdaqtrader.com (already a source), once. Yes/no.
2. SEC history through the deployed reader: one submissions read per company (about 4,600), and optionally the
   first lines of exhibit 99.1 for 8-Ks on big-move days. It shares the reader's budget with the growth cards.
3. Keep `news_items` longer than 180 days (the event study loses its text events after six months otherwise).
4. A dated news source with history for tier D (priced in research/betsmedia2-paid-news-apis.md), or accept
   that FDA rejections, rating changes and short reports are identified going forward only.
5. Whether the earnings-surprise reader (api.nasdaq.com, on hold) may be replaced by Alpha Vantage's earnings
   endpoint, already keyed on the server, to give beat/miss history beyond four quarters.

## 11. Stages

- catalysts4-a.patch: `src/lib/catalyst-id/` (types, rules, dedupe, text port), the labelled fixture and its
  accuracy test and report, chips on the five surfaces, the Contracts-layer fix.
- catalysts4-b.patch: register entries first (`catalysts4-register.patch`), the tier A study and its results
  file, the halt and SEC history readers and their collector steps (off until the integrator turns them on),
  the "What moves stocks most" table, records on chips.
- catalysts4-c.patch: indicators, the two ranked lists, the composite's register entry, the forward recorder
  and grader.
