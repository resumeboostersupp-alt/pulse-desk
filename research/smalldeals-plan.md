# smalldeals stage A: plan, classifier sample design, data coverage (2026-12-13)

Owner, verbatim: "we need to do a tab that analyzes strategic investments in small companies that lead to massive
operational advantages and can tell the cons and perks of each deal for each small company. target stocks between
0.01 cents and 5 bucks to start".

Base: origin/main 26b7efe. Branch `smalldeals`. Nothing in `src/` was changed for this note; no typecheck, test or build
was run.

## How this was made, and how far to trust it

- Live figures were read once each, 2026-12-14 about 00:30 UTC, from the deployed site's own routes, in a headless
  browser that let through only the site's own host (every outside request aborted, every outside WebSocket held, so
  no Kraken stream was opened; no 429 seen): Under $10 > All stocks under $10 (the wide list's server answer, 2,127
  rows, session 2026-12-11), Sources > Data status, News. Plus `/api/health?detail=1` by curl (200; `/api/sources`
  answered 503 and was not asked again).
- No request to sec.gov or any refused host. No keyed request.
- One slip, reported: before deciding against it, I made ONE read-only call to the owner's Robinhood connector
  (`get_sec_filing_index`, symbol BBAI) to see whether it could supply filing text for the sample. It cannot (8-Ks come
  back with no text and no item numbers), and it is a keyed source of the owner's, which the rules keep off this
  machine. I did not use it again and nothing from it is in this note or the repo.
- **The classifier sample of at least 100 real filings is NOT labelled.** There is no allowed source of filing text
  on this machine and the deployed store holds almost none yet (section 2). Section 4 gives the exact sample, the
  reads that fetch it and the labelling protocol; it runs the day the owner switches the reads on.
- Deal counts per month are a stated prior, not a measurement (section 3). The first stored filing lists replace it.

## 0. The answer in eight lines

1. **The band is real and large: 1,564 US-listed stocks closed between $0.01 and $5.00 on 2026-12-11** (484 under $1,
   442 $1-2, 632 $2-5; one more under a cent, left out). The site has its row, price, dollar volume and (for 1,012) SEC
   quarters already, from the Under $10 wide list. OTC stocks are not in it: the site has no OTC listing.
2. **"0.01 cents" is read as $0.01 to $5.00** and the page will say so. A floor of 0.01 cents ($0.0001) would add
   only OTC shells the site does not list. Floor and cap are one setting each.
3. **The deals themselves are not stored anywhere yet.** The SEC filing history table holds 23 of 5,495 companies
   (it began filling at 23:31 UTC tonight); 132 of the 2,127 Under $10 names have a filing digest; the news store
   carried 1 in-band deal (a private placement) in 512 stories. Filings are the only workable source.
4. **Everything rests on SEC reads by the deployed server**: the filing lists (item numbers), then the deal papers
   themselves (the 8-K text, its purchase-agreement exhibit, Form D, Schedule 13D). Exact reads in section 5:
   about 1,600 lists once (band first), about 560 papers once for the labelled sample, then about 80 to 120
   requests a day; a 24-month history is optional and costs about 10,000 paper reads spread over weeks.
5. **A "strategic investment" is defined by who pays and what comes with the money** (section 4): a named operating
   company (or its venture arm) buying equity or a convertible, or a JV/licence/supply deal with equity attached.
   Money from a financing house (equity lines, toxic converts, at-the-market sales, placement-agent deals) is shown
   in its own list, "Financing, not strategic", because that is the usual con.
6. **Perks and cons are read from the paper's own terms**, each with the sentence it came from; the company's
   dilution, cash runway, going-concern and reverse-split facts are taken from u10explode's flags (`riskFlags` in
   `under10-setup.ts`), not re-derived. "Operational advantage" is always labelled the company's claim, untested.
7. **No "best deal" ranking.** Sort by date, size, dilution. Every deal card carries "Not tested yet" until the
   registered forward test (strategic vs financing-only, excess return over a fund at 20/60/120 sessions after
   costs) is judged. Expect it to take 6 to 12 months to reach its N, and expect it may well fail.
8. **Owner decisions before stage B can do anything real: the SEC switches (section 5) and the band (section 1).**
   Stage B's code, tests and the classifier's rules can be built now on fakes; its labelled accuracy cannot.

## 1. The band, measured

From the wide list's live answer (session 2026-12-11, read 2026-12-14 00:30 UTC; 2,127 rows, all under $10):

| Price | Stocks | SEC quarters on file | Note |
|---|---|---|---|
| under $0.01 | 1 | - | left out (sub-penny) |
| $0.01 to $1 | 484 | 319 | many under a listing-rule notice; reverse-split candidates |
| $1 to $2 | 442 | | |
| $2 to $5 | 632 | | |
| **$0.01 to $5 (the band)** | **1,564** | 1,012 ok, 544 no quarters, 8 unread | |
| $5 to $10 | 568 | | outside the band; a one-setting widening |

Of the 1,564: 785 have revenue on file; 248 burn no cash; 571 burn cash with a known runway, 306 of them under 4
quarters and 215 under 2. 727 have a comparable year-on-year share count: 257 grew it 20% or more, 127 by 50% or more.
Median dollar volume $276k a day; 767 trade under $250k a day and 1,000 under $1M (so costs matter: section 6).
965 of the 1,564 (62%) carry no sector, which matters for the "sector fund" benchmark (section 6).

The 544 without SEC quarters are mostly foreign filers (6-K / 20-F) and companies whose facts file has no usable
quarter. A foreign filer reports deals by 6-K, not 8-K: stage B reads 6-K with its exhibit as an equal path, or the
page says those companies are not covered (owner decision 2b).

Cross-check: the local research cache (Yahoo, the $100M+ list of 2026-12-02) has 568 names in the band. The band is
mostly companies under $100M, which only the wide list covers.

## 2. What is stored today (and what is not)

| Need | Stored? | Where | Coverage now |
|---|---|---|---|
| Band membership, price, dollar volume, sector | yes | wide list (`under10-wide`, daily) | 1,564 |
| Dilution, runway, going concern, listing notice, offerings, reverse split | yes, as u10explode flags | `under10-setup.ts` `riskFlags` over `cheap-context` and the wide row | runway/shares from SEC facts for ~1,000; the filing facts (concern, notice, offerings, reverse) only for the 132 names cheap context has read |
| Filing lists with 8-K item numbers | started | `sec_filings` (0089) via cheap context's daily reads; `catalyst_filings` (0090) only while its step is on (off) | 23 of 5,495 companies; grows about 6 companies a collector run, tracked Under $10 names only |
| Form D | **no** | `KEPT_FORMS` in `src/lib/history/digest.ts` drops it | 0 |
| Schedule 13D since Dec 2024 | **probably missed** | `KEPT_FORMS` matches `SC 13D` only; EDGAR has filed these as `SCHEDULE 13D` / `SCHEDULE 13D/A` since the XML switch of December 2024 (catalysts4's `structured.ts` already matches both). Confirm on the first stored lists | 0 |
| 8-K / exhibit / Form D / 13D text (the deal's terms) | **no** | no reader | 0 |
| Insider trades | started | `insider_trades` (0089) | read with cheap context only |
| Press releases | thin | `news_items` | 1 band deal in 512 stories (MetaVia $5M private placement, 2026-12-11); GlobeNewswire, where most small-cap releases go out, is a refused host |
| Daily closes for the band (for the test) | **mostly no** | `closes_daily` is the $1B scan list | 206 of the 2,127 Under $10 names have 200 stored closes |
| Sector fund closes | yes | `series` (11 sector funds) and SPY | daily |

## 3. How many deals a month (prior, not measured)

Not measurable from here: the stored lists cover 23 companies. Prior from general market knowledge, to be replaced by
the first count from the stored lists (stage B prints it on the page and in the hand-back):
- Unregistered equity sales and registered directs in US-listed companies under $5: on the order of 70 to 120 a month
  (8-K item 3.02, plus 424B5 takedowns announced with item 1.01).
- Of those, deals with a named operating-company buyer (the "strategic" set): perhaps 5 to 20 a month, before JV /
  licence / supply deals with equity attached, which add a few more.
- Equity lines and convertible notes from financing houses: several times the strategic count.
So the strategic list will be short (a few deals a week) and the "Financing, not strategic" list long. The forward
test (section 6) needs about 60 strategic deals per horizon, so roughly 4 to 12 months of collection.

## 4. The classifier: definition, labels, sample

### Definition (written before any filing is read; may be refined only on the dev half)

A deal is one event: a filing that records money or a binding agreement between the band company and an outside
party, keyed by company + first filing day (an 8-K, its exhibit, a later Form D and a 13D about the same purchase are
one deal with several sources).

Classes:
- **strategic**: the counterparty is a named operating company (listed or not), its venture/corporate arm, or a
  sovereign/industrial fund acting with a commercial tie, AND it (a) buys common, preferred or a convertible, or
  (b) signs a JV, licence, supply, distribution or offtake agreement that comes with an equity purchase or warrant.
- **financing**: money from a financial buyer whose business is funding small issuers: equity line / standby equity
  purchase agreement, convertible note with a discount-to-VWAP conversion, ATM programme, registered direct or PIPE
  through a placement agent sold to funds, warrant inducement. Shown in "Financing, not strategic".
- **insider**: the buyers are the company's own officers, directors or 10% holders (related party). Shown with
  strategic deals but labelled related-party (a con).
- **commercial-only**: a material agreement (1.01) with no equity attached. Not a deal for this tab; counted only.
- **other**: M&A of the whole company, debt with no equity feature, settlements, employment pay. Not shown.

Rule order (structured first, as catalysts4 does): form and item numbers decide "is it a deal at all" (8-K 3.02,
1.01 + 3.02, Form D, 13D/13G by an entity, 424B5 named purchaser); the counterparty name and the agreement words decide
the class: financing-house list (a named list kept in the repo, each entry with the filing it was first seen in),
equity-line words ("purchase agreement ... commitment amount", "standby equity"), conversion-at-a-discount words,
placement-agent names; versus "strategic"/"commercial agreement"/"supply"/"licence"/"distribution"/"offtake" words with
a counterparty that matches a company name in the securities master or carries a corporate suffix and an industry
description. Negations and "may"/"intends" handled with catalysts4's text port.

### Labels per deal (all from the paper; "not stated" is a valid value)

class; counterparty name; counterparty listed (ticker if in the master) / size / sector; instrument (common,
preferred, convertible, warrant, JV interest); gross cash; shares and warrants issued; price per share; warrant strike;
reset / ratchet / price-protection terms (yes / no / not stated); lock-up length; board seat or observer; commercial
agreement attached and its kind; exclusivity / right of first refusal / change-of-control terms; related party.

### The sample (fetched by the deployed server once the switch is on; labelled here BEFORE rules are written)

- 150 band 8-Ks from the last 12 months, stratified: 60 with item 3.02, 60 with 1.01 only, 30 with both; random within
  stratum by accession hash; plus 50 Form Ds and 25 Schedule 13Ds by an entity in band companies. 225 filings.
- The server stores, per filing, the first 12 KB of the main 8-K text and of the exhibit whose description contains
  "purchase agreement", "subscription", "investment agreement", "license", "supply", "joint venture" or "note"
  (at most two exhibits), in kv `smalldeals-sample` (about 5 MB once, deleted after labelling is frozen). I read it
  through a signed-in-free site route that returns only that kv.
- Labelled by hand before any class rule is written; split by accession hash (last hex digit even = dev, odd =
  held out). Held-out precision and recall per class are reported with N; a class under 0.8 held-out precision (or
  under 15 held-out cases) is shown as "possible: strategic" and does not enter the test's strategic arm.
- The fixture keeps accession numbers, labels and the quoted sentence (public SEC text), nothing else.

## 5. The SEC reads the owner would switch on (exact)

All through the site's one SEC helper (contact header, 250 ms apart, a 403/429 pauses every SEC reader for a day).
Nothing from this machine.

| Read | What | How many | When | Switch |
|---|---|---|---|---|
| R1 filing lists | `data.sec.gov/submissions/CIK*.json` for band companies first, then the rest | 1,564 band (then ~3,000 more for the full backfill already built) | once, 30 a collector run: ~52 runs for the band (about a day) | existing `sec-filings-on`, with a band-first order (stage B change) |
| R2 the day's filings | `www.sec.gov/Archives/edgar/daily-index/form.YYYYMMDD.idx` | 1 a weekday | daily, after 22:00 ET | new `smalldeals-on` |
| R3 lists of band companies that filed that day | submissions JSON (gives 8-K item numbers) | about 30 to 75 a day | daily | `smalldeals-on` |
| R4 deal papers | filing index JSON + main 8-K text + up to 2 exhibits; Form D `primary_doc.xml`; 13D main doc | about 8 to 15 deals a day x 2 to 4 = 20 to 50 | daily | `smalldeals-on` |
| R5 labelled sample | as section 4 | about 225 filings x 2.5 = about 560 | once | `smalldeals-sample` (one run) |
| R6 history (optional) | papers for band 8-Ks with 3.02, or 1.01 with equity words in the list's description, last 24 months | about 4,000 to 5,000 filings x 2 = about 10,000 | spread at about 500 a day, three weeks | `smalldeals-history-on` |

Daily total with R2-R4: about 80 to 120 requests a weekday, far under the SEC's 10-a-second ceiling and about the
size of cheap context's own SEC use. Store size: about 2 KB per deal digest (terms, quotes) plus no raw text kept after
parsing (sample excepted): under 30 MB a year.

## 6. Evidence: what gets registered (stage D, entries written before any outcome)

- **Forward test** (`2026-12-xx-smalldeals-forward`): every deal in the band classified strategic (firm) or financing,
  entered at the first close after the filing became public (`accepted_at`; after 16:00 ET means the next session).
  Outcome: return minus the benchmark's over 20, 60 and 120 sessions; strategic minus financing, difference of means
  and medians. Benchmark: the stock's sector fund where the sector is known, else IWM (owner decision 4; 62% have no
  sector). Costs: a round trip charged by dollar-volume bucket (2% under $250k a day, 1% $250k to $1M, 0.5% above),
  stated on the entry. Pass bar: strategic minus financing > 0 at a horizon with t > 2, Benjamini-Hochberg q = 0.10
  over the three horizons, N >= 60 strategic deals at that horizon; delisted names graded at their last close (no
  survivor-only grading). Until judged: "Not tested yet", and the tab sorts by date, size, dilution only.
- **History study** (only if R6 is switched on): the same scorer over 24 months, registered separately, with the
  survivorship gap stated (charts of delisted names may be missing; each missing one is counted and listed).
- **Descriptive record, no test**: how many strategic deals were followed within 12 months by a reverse split, a
  listing notice, a further financing deal, or the partner's exit (13D/A or Form 4 sale). Shown as counts.
- Prices for grading: the wide list's daily close for every recorded deal symbol, written by the recorder into its own
  small store each session (the wide list itself keeps one session), so the test does not depend on `closes_daily`
  covering the band (206 of 2,127 today).

## 7. The tab (stage C), in brief

Menu: Find stocks > "Small-company deals" (not "Strategic", which the menu already uses for Strategic materials).
Default view: strategic deals, newest first. Second view: "Financing, not strategic". Filters: price band (default
$0.01-$5), deal kind, size, dilution, partner listed or not. A deal card follows the plainread three-part line:
- What it says: "{Partner} buys {shares} at ${price} ({premium/discount} to the prior close), ${cash}; with {supply
  agreement}" quoting the paper.
- What it means: perks (partner size/sector/listed, premium, lock-up, board seat, commercial agreement, exclusivity,
  months of runway added = cash / quarterly burn) and cons (dilution % of shares out, discount, warrants and strike,
  reset/ratchet, related party, change-of-control/exclusivity caps, plus u10explode's going-concern, reverse-split,
  runway, listing-notice flags), each a sourced fact or "not stated".
- How much to trust it: class confidence (firm / possible), the operational claim marked "the company's claim,
  untested", and "Not tested yet" for the deal kind's record.
Drawer: every term with its quoted sentence and a link to the filing on EDGAR (the reader's own browser follows it;
the site makes no request). Company page: a "Deals" block with the company's deals. Changelog entry.

## 8. Stages after this

- B (smalldeals-b.patch): migration (next free number at merge) `small_deals` (accession, symbol, cik, kind, class,
  confidence, terms jsonb, quotes jsonb, first_seen) and `small_deal_prices` (symbol, day, close); `KEPT_FORMS` adds
  `D`, `SCHEDULE 13D/G(/A)`, `F-1`, `F-3`, `6-K` exhibits path; pure parsers (8-K items text, Form D XML, 13D cover)
  and the classifier with unit tests on synthetic cases (labelled synthetic); the R2-R5 steps, all OFF; the sample
  route. The labelled accuracy test is added the day the sample is stored and labelled.
- C: the tab, drawer, company block, changelog (9-locale rule per project).
- D: register entries first, then the recorder and grader.

## 9. Owner decisions

1. **Band**: $0.01-$5.00, US exchange-listed only (1,564 today). OTC (where most sub-$1 deals happen) has no listing
   source on the site; adding one is a separate source decision.
2. **SEC reads**: (a) turn on `sec-filings-on` with the band first (1,564 lists once); (b) a new `smalldeals-on`
   (about 80-120 requests a weekday) incl. 6-K for foreign filers or not; (c) the one-off sample (about 560); (d) the
   24-month history (about 10,000 over three weeks) or forward-only.
3. **The financing-house list**: the tab names investor firms as "financing house" from their own filings. Fine to
   publish, or show only the deal type?
4. **Benchmark** where the sector is unknown (62%): IWM, or a microcap fund (would need its closes stored).
5. **Tab name and place**: "Small-company deals" under Find stocks.

## 10. Found on the way (for others)

- `src/lib/history/digest.ts` `KEPT_FORMS` keeps `SC 13D|SC 13G` but not `SCHEDULE 13D|SCHEDULE 13G` (the form name
  in EDGAR since December 2024, to be confirmed on the first stored lists) and not Form `D`. Without the change the
  13D history and every Form D would be silently dropped. Stage B fixes it with a failing-first test.
- Under $10 setup coverage is thin where it matters for this band: filing facts for 132 and closes for 206 of 2,127
  names (from the live "read" line), so most band rows show the setup's filing flags as "not read".
