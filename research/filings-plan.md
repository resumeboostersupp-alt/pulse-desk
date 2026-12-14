# filings plan, part 1 (2026-12-14): read every company document, test what it says, show it honestly

Owner, 2026-12-14: "lets analyze all exisitng company documents - earningss and 10k's down to every detail and factor
that in to future stock prediction movements also and buying opportunities."

Binding: models5/models6 rules. Every test is registered before any outcome is read. A filing's features exist only
from its SEC acceptance time, and entry is at the next regular-session open after that. Walk-forward is purged, and
families are corrected for multiple testing. Nothing is shown as predictive until its registered test passes; until
then it carries an "untested" badge ("Rank all, label honestly"). sec.gov is never contacted from the builders' Mac.
Every SEC request goes through the deployed server's one helper (`secRequest`, contact header SEC_CONTACT). A
403/429 writes kv `sec-refusal`, which pauses every SEC reader for a day and is never cleared by hand. No Claude-API
reading of documents: the text work runs as plain code (and free open models if any) in GitHub Actions. This
builder does not change models6's audit and never re-scores an entry.

## 1. What we already store (no new request needed)

| Store | What | Point in time | Reuse for |
|---|---|---|---|
| `sec_filings` (0089) | every 8-K, 10-Q, 10-K, 6-K, 20-F, S-1/S-3/F-1/F-3, 424B, 13D/G, D (and /A) since 2019 for companies whose list was read: accession, form, `accepted_at`, items, `primary_doc` | `accepted_at` = SEC acceptance | the reader's queue. 10-K/10-Q primary doc names need NO index request. 8-K items find 2.02 (results), 4.01 (auditor change) and 4.02 (non-reliance = restatement) with no document read |
| `catalyst_filings` (0090, catalysts5) | Under $10 tracked companies: typed filings incl. **NT 10-K/NT 10-Q late notices**, delisting, deregistration | yes | late-filing flag (read-only join) |
| `small_deals` (0091, smalldeals) | deal 8-Ks/Form D/13D in $0.01-$5 names, with terms | yes | "deal on file" context on the panel; never re-read |
| `filing_reactions` (0089, datafound J1) | 8-K 2.02 with reaction session and returns | yes | entry-session alignment (J1's acceptance-to-session rule, `digest.ts reactionSession`) |
| kv `sec-fundamentals:<SYM>` (company-fundamentals) | parsed companyfacts: last 8 quarters / 4 years | read time only, NOT per filing | display only. Too short and not point-in-time for tests |
| revgrowth FSDS run (2012q1-2026q3) | revenue + a few balance tags by acceptance, 175k company-quarters | yes | its parsers (`revgrowth-fsds.ts`, `revgrowth-zip.server.ts`) for the optional delisted-company backfill (section 3, phase C) |
| Price history (models6-plan section 1) | Yahoo daily 2021-12..2026-12 (3,899, survivors, encrypted export for Actions); monthly closes 2001..2026 ($1B+ survivors); Tiingo survivor-free sample (396 of 2,400, server only); Marketstack 2011+ (ETA 2027-01) | prices yes | outcomes |

Gap: nothing stores document TEXT-derived features, per-filing XBRL vintages (each figure as each filing stated it),
or NT forms outside the Under $10 list. `digest.ts KEPT_FORMS` lacks NT 10-K/NT 10-Q/10-KT. Adding them is additive
(the filter is datafound's code, so the patch says so).

## 2. Universe and years

- **Universe:** the scan's companies, i.e. active `securities` kinds s/a with a CIK. That is about 2,470 US stocks
  and ADRs. Foreign issuers (20-F/6-K) get event flags only: there is no 10-K text and no quarterly XBRL.
- **Years, phase A (display + event tests + forward record):** filings accepted 2019-01 onward. 2019-2020 are needed
  only as the "same filing a year earlier" comparison, so the tested window is 2021-2026, matching the Yahoo daily
  cache.
- **Years, phase B (the decisive long test, after the integrator's go):** 10-K and 10-Q text 2001-2018 for the
  monthly-closes universe plus the Tiingo sample's CIKs. 18 years × ~1,800 companies.

## 3. Request budget and time at a polite pace

The pace is 2 requests a second (500 ms apart) through the helper. That leaves the smalldeals reader (4/s) plus the
collector's SEC readers under the SEC's 10/s per-user ceiling. Calls happen only in the database window (minutes
0-9 and 30-39 UTC): a filings job from :02 to :09 and :32 to :39 gives about 14 minutes an hour ≈ **1,680 requests
an hour, ≈ 40,000 a day**.

| Phase | Documents | Requests | Days at 40k/day |
|---|---|---|---|
| A1 XBRL vintages: one `companyfacts` per company (server compacts to the needed tags with accn+filed, ~50 KB gz) | 2,470 | 2,470 | 0.1 (bounded by ~10 companies per 50 s call: about 1 day) |
| A2 10-K primary doc 2019+ (name already in `sec_filings`) | ~2,470 × 8 = 19.8k | 19.8k | 0.5 |
| A3 10-Q primary doc 2019+ | ~2,470 × 3 × 8 = 59k | 59k | 1.5 |
| A4 8-K 2.02: filing index + EX-99.1 | ~2,470 × 4 × 8 = 79k filings | 158k | 4 |
| A5 filing lists for companies not yet in `sec_filings` (switch ON by owner) | ≤ 2,470 | ≤ 2,470 (+ older "files" pages for heavy filers, ~1k) | 0.1 |
| **Phase A total** | | **~240k** | **~6 days**, then ~400/day ongoing |
| B 10-K + 10-Q 2001-2018 (1,800 cos) | ~130k | ~130k | ~3.5 |
| C (optional) FSDS zips for delisted/Tiingo names | 56 zips | 56 (large) | server-side, revgrowth path |

Transport limits: a Vercel function answer is at most 4.5 MB, and a 10-K's inline-XBRL HTML is often 5-15 MB. So
the server turns each document into plain text with `smalldeals/edgar.ts htmlToText`, gzips it, and caps an answer
at 3 MB. Nothing raw is stored. Estimated egress is ~4 GB for phase A. The kv `sec-refusal` pause is checked once
per call, and the call stops the moment `SecRefused` is thrown.

## 4. Pipeline (stages, Part 2)

1. **Server route** `GET /api/jobs?filings=docs&limit=N` (CRON_SECRET, window-only, switch `filings-docs`, lease
   `filings-lease`). It picks the next due filings from `sec_filings` (minus `filing_reads`), fetches each through
   `secRequest` at 500 ms, and answers gzipped NDJSON `{accession, cik, form, accepted_at, doc, text}`. It writes
   only the read ledger row (status, bytes, sha). `GET ?filings=facts` does the same for compact companyfacts.
2. **Actions job** `filings-features.yml` (:02 and :32). Node, no model calls. It splits 10-K/10-Q into Items (1A
   risk factors, 3 legal proceedings, 7/2 MD&A, 9A controls), normalises sentences, and hashes each section and each
   sentence (64-bit). It fetches the prior comparable filing's stored sentence hashes from the site, computes
   features (section 5), and `POST ?filings=store`: features + sentence-hash sets + ≤5 added and ≤5 removed short
   sentences per changed section (for display). It never stores the full text.
3. **Migration 0119** (additive, revoke from public):
   - `filing_reads`: accession pk, kind, status, bytes, text_sha, read_at.
   - `filing_sections`: accession, section, sha, words, sentences, `sent_hashes int8[]`.
   - `filing_features`: long format; accession, cik, feature, value, `known_at` = accepted_at, `entry_session`,
     version `fl1`.
   - `filing_changes`: accession, section, added jsonb, removed jsonb, prior_accession.
   - `xbrl_vintages`: cik, tag, period start/end, val, accn, filed. Only the ~40 tags the features need.
   - Size estimate: ~250 MB at phase A end. Size cap in code (400 MB) as `sec_filings` has.
4. **Backfill** at the pace above, then incremental as `sec_filings` grows.
5. **Tests** (section 6) run in Actions on the encrypted price export + `filing_features` export
   (`?filings=export&part=N`, gz). Results are committed as generated files by the integrator, never by the job.

## 5. Feature list, ranked (evidence → how we'd test). Version `fl1`, names frozen once registered

Rank reflects (published out-of-sample strength after publication decay, per McLean & Pontiff 2016 ~-58%) ×
(how cleanly we can compute it point-in-time) × (relevance to our Under $10 / Explosive / Picks lists).

| # | Feature | Definition | Evidence | Expected here |
|---|---|---|---|---|
| 1 | `sim_10k_yoy`, `sim_10q_yoy`, `sim_rf_yoy` | Jaccard similarity of sentence-hash sets vs the same form a year earlier (whole doc; risk factors alone) | Cohen, Malloy & Nguyen (2020, JF) "Lazy Prices": non-changers beat changers ~30-50 bp/month, no reaction at filing, strongest in risk factors | strongest text candidate; monthly sort |
| 2 | `share_chg_12m` | ln(shares outstanding now / 12 months earlier), cover-page dei shares, then weighted diluted | Pontiff & Woodgate (2008); Daniel & Titman (2006): issuers underperform, robust post-publication | strong in small caps (dilution) |
| 3 | `going_concern` | 10-K/10-Q text: "substantial doubt … ability to continue as a going concern" (management or auditor), new vs prior filing | Kausar, Taffler & Tan (2009): post-opinion drift ~-14%/yr | event test; Under $10 critical |
| 4 | `restatement` | 8-K item 4.02 OR 10-K/A OR an XBRL vintage of revenue/net income/equity changed >1% vs first filing | Palmrose, Richardson & Scholz (2004): ~-9% at announcement; drift mixed | event flag |
| 5 | `mat_weakness` | Item 9A / 4 text: "material weakness", new vs prior | Hammersley, Myers & Shakespeare (2008) | event flag |
| 6 | `late_filing` | NT 10-K / NT 10-Q filed | Alford, Jones & Zmijewski (1994); Bartov, Konchitchki et al. (late filers underperform) | event flag |
| 7 | `auditor_change` | 8-K item 4.01; dismissal vs resignation from text | mixed; resignations worse | flag, display only until tested |
| 8 | `accruals` | (net income − operating cash flow) / average total assets, trailing 4Q | Sloan (1996); decayed (Green, Hand & Soliman 2011) | weak, kept as control |
| 9 | `gross_prof` | gross profit / total assets | Novy-Marx (2013) | moderate |
| 10 | `asset_growth` | total assets YoY | Cooper, Gulen & Schill (2008) | moderate |
| 11 | `sue_xbrl` | (EPS_q − EPS_{q−4}) / sd of that change over 8 quarters, from filed diluted EPS | Bernard & Thomas (1989); weakened (Martineau 2022). Distinct from analyst-based 2026-12-07-pead-history | weak |
| 12 | `fscore` | Piotroski (2000) nine signals from vintages | strongest in small/value names | composite candidate |
| 13 | `distress` | interest cover, cash runway (cash+STI / trailing operating burn), debt/assets | Campbell, Hilscher & Szilagyi (2008) | display + control |
| 14 | `rf_new_count` | number of risk-factor headings with no match last year | Campbell et al. (2014): risk disclosures informative at filing | part of #1 family |
| 15 | `pr_guidance` | EX-99.1: guidance raised / cut / withdrawn / reaffirmed (pattern rules, corpus-checked ≥300 hand-labelled before use) | Anilowski, Feng & Skinner (2007) | event test |
| 16 | `pr_tone_abn` | press-release tone minus what its numbers explain | Huang, Teoh & Zhang (2014): abnormal positive tone → lower future returns | **needs a word list: owner decision below** |
| 17 | `tone_neg`, `tone_unc` (10-K/10-Q) | share of negative / uncertainty words, change vs prior | Loughran & McDonald (2011): mostly at filing, weak forward | owner decision (licence) |
| 18 | `len_chg`, `readability` | log word count change; file size | Li (2008); Loughran & McDonald (2014): file size is the better proxy, weak returns link | low |
| 19 | `cust_conc`, `related_party`, `litigation_new` | text patterns (10% customer sentences; related-party note length change; new legal-proceedings sentences) | Patatoukas (2012) mixed; others thin | display only |
| 20 | `accept_timing` | before open / in session / after close / Friday-evening | DellaVigna & Pollet (2009): Friday underreaction | used for entry, plus a subgroup |

Not done: earnings call transcripts. No free source has terms that allow automated reading (Seeking Alpha and Motley
Fool forbid scraping; company IR sites vary). EX-99.1 carries the headline numbers and guidance.

## 6. Registered tests (proposed: entered into register.json in Part 2 BEFORE any export is read)

Common rules:
- Decision time is the open of the session after acceptance (`reactionSession`). Monthly sorts use month-end with
  `known_at` ≤ the decision.
- Outcomes are excess returns at 20/60/120 sessions vs a characteristic-matched benchmark: 5×5 size × 12-1 momentum
  cells built from our own prices and XBRL shares, so no outside factor host is needed. Report raw and SPY-relative
  too.
- Costs: 0.5% round trip (1.5% under $5), charged on turnover.
- Size bands: under $300M, $300M-$2B, over $2B.
- Monthly horizons over 20 sessions use non-overlapping rebalances or Newey-West t.
- Families: Holm-corrected within each family, plus the house bar t ≥ 3 (Harvey, Liu & Zhu 2016) and positive in
  both halves.
- Single-feature sorts fix the sign from the literature, with nothing fitted. Any combination (F-C) is
  walk-forward: expanding window, refit yearly, purge 120 sessions plus a 5-session embargo.

| ID (proposed) | Family | Test | Data / power | Expected |
|---|---|---|---|---|
| F-A1 `filings-lazy-prices-daily` | text | monthly quintile sort on `sim_10k_yoy`/`sim_10q_yoy` (latest filing), top minus bottom, 20/60 | 2021-2026 Yahoo, ~60 months. Power ~t 1.5 at the published effect | honest "too few to tell" likely |
| F-A2 `filings-lazy-prices-long` | text | same, `sim_10k_yoy` + `sim_rf_yoy`, monthly closes | 2002-2026 phase B text, ~280 months, survivors $1B+ (labelled) | **the decisive test** |
| F-B1 `filings-event-flags` | events | post-event matched excess at 20/60/120 for going_concern-new, mat_weakness-new, restatement, late_filing, auditor resignation (5 arms; sign: negative) | events 2021-2026; N per arm 100-600 | going concern / late filing may pass (large effects) |
| F-B2 `filings-guidance` | events | raised vs cut/withdrawn, 20/60 | needs the labelled corpus first | open |
| F-C1 `filings-fundamental-sorts` | numbers | monthly sorts: share_chg_12m (neg), accruals (neg), gross_prof (pos), asset_growth (neg), sue_xbrl (pos), fscore (pos) | 2011-2026 monthly closes + Yahoo daily; XBRL vintages | issuance most likely |
| F-D1 `filings-forward` | all | forward record from first ship: every flag and quintile logged at decision time, graded at 20/60/120 | live | judged 2027-12-31 |
| F-E1 `filings-composite-candidate` | models6 | passed features only, as one predictor submitted to models6's composite under ITS registration | after F-A..C | n/a |

Every arm is reported by size band, before and after cost, with N, both halves, and the share of events with prices
(coverage). Kill rules: a feature failing its registered test is shown only as a fact ("the filing changed 40% of its
risk factors"), never as a lean.

## 7. Display (Part 2, after tests or with "untested" badges)

- **Company page: "What the filings say".** One plain sentence per section, e.g. "Latest 10-K (accepted 2026-02-20,
  link): 31% of risk-factor sentences are new vs last year's (typical company: 12%)". Below it, up to 3 added and 3
  removed sentences quoted, with the filing link. Flags (going-concern doubt, material weakness, restatement, late
  filing, auditor change) with dates and links. A numbers line: dilution 12m, cash runway, accruals, F-score. Each
  carries Untested / Tested: passed / Tested: no edge from the register.
- **Row chips** on Under $10 / Explosive / Picks: one chip per active flag ("Going-concern doubt · 10-Q May 12 ·
  untested"). Theme colours only.
- **models6 composite:** only F-tests that pass, registered as new predictors before outcomes. models6 owns the audit
  and the composite.

## 8. Owner decisions

1. **Tone word lists.** The Loughran-McDonald dictionary page says the lists are "free for use in academic research",
   and commercial use needs a licence by email. Personal non-commercial use is not addressed. Options: (a) ask the
   authors (an owner contact; we never send it), (b) skip tone (features 16-17 dropped; nothing else depends on them),
   (c) a self-built list. Default until decided: (b).
2. **Phase B** (2001-2018 text, ~130k requests, ~3.5 days at the pace above). Recommended: yes. Without it the text
   tests cannot reach a verdict before 2028.
3. **Egress:** ~4 GB of Vercel function answers for phase A. Fine under the free 100 GB, stated for the record.

## 9. Backlog items (12-14) handled in this patch series

- api-audit OD6: `loadGrowth` (market.functions.ts) falls back to a placeholder example.com User-Agent and ignores
  the SEC pause and 403/429. Fixed in patch 1: it goes through `secRequest` (no contact header = no request), checks
  `secPausedAt`, and writes `sec-refusal` on a refusal.
- bugsweep3 B12: sec-figures keeps no `at`/`ok` index. Small index key + clock at entry, in patch 1 if it is
  isolated; otherwise left to revgrowth2.
- bugsweep3 B10 (revgrowth later-quarter writes from SEC figures): an owner call, not touched.
