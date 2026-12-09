# Will revenue growth continue? Design note (revgrowth, 2026-12-08)

Owner, 2026-12-08, on the Under $10 growth cards (AMPX, ASLE): "Can you try to indicate if you expect these companies
to continue revenue growth. This is very important." Follow-ups the same night: a jump from a tiny or one-off year-ago
quarter (Alector, "+4650%") is not "speeding up"; and "you can analyze this with earnings reports as well".

Written BEFORE any history was read and before any outcome was computed. No revenue history is on this machine: sec.gov
is never contacted from it, and the deployed server has not stored any SEC history yet (/api/feeds shows
`feed:sec-history` never read). Everything below is fixed in advance; the scoring script
(scripts/backtest-revgrowth.mjs) runs only on the GitHub Actions runner or the deployed server (owner decision D1).

## 1. What is estimated

At each quarterly report of a company (the first 10-Q or 10-K filed for a period), using only what had been filed by
that report's acceptance time:

- (a) keeps growing: the chance that NEXT quarter's revenue is above the same quarter a year earlier;
- (b) keeps most of its pace: for a company growing at least 5%, the chance that next quarter's year-on-year growth is
  at least half of this quarter's;
- (c) the next quarter's year-on-year growth, with an 80% range;
- (d) a year on: the chance that revenue over the four quarters ending four quarters from now is above the last four
  quarters, with an 80% range for that change.

## 2. Data

History: the SEC's Financial Statement Data Sets (one zip a quarter, 2012q1 onward; sub.txt and num.txt), which hold
every 10-Q and 10-K as filed, with the acceptance time, for every filer including those that later stopped filing
(delisted, acquired, bankrupt): no survivorship in the companies. Read on the runner only, with the declared SEC
contact, one file at a time. Foreign filers (20-F, 40-F) file no quarters and are not in the test.

Point in time: every fact is kept as a vintage (period, value, acceptance time of the filing that stated it). A
quarter's revenue as known at time T is the three-month fact for that quarter from the newest filing accepted at or
before T, else a difference of year-to-date facts from filings accepted at or before T (a fourth quarter is the year
less nine months). A restatement is a newer vintage; it never changes what an earlier decision saw.

Revenue tags, in the site's existing order (feed-math.ts REVENUE_TAGS): RevenueFromContractWithCustomerExcludingAssessedTax,
Revenues, RevenueFromContractWithCustomerIncludingAssessedTax, SalesRevenueNet. Per filing the first tag in that order
that has a value for the period is used. Only facts with no segment and no co-registrant, in USD.

On the cards: the same pure functions run on the quarters already stored for the card (Nasdaq figures stored before the
2026-12-08 refusal; SEC figures when feeds4's reader lands). A stored quarter that is a rounded range uses the middle
of the range for the features (amended 2026-12-09 00:3xZ, before any outcome or fitted model existed: the first draft
said the low end, which gives the most generous growth when the year-ago quarter is rounded down), and the card says
the figures are rounded. This touches only the cards' display inputs; the history test reads exact filed figures.

## 3. Lumpy and tiny-base revenue (fixed before any outcome)

With R0 the latest quarter and Rk the quarter k before it, a company is LUMPY OR TINY-BASE at a report when any holds:

- the year-ago quarter R4, or next quarter's comparison quarter R3, is under $1,000,000;
- one of the last four quarters holds 60% or more of their sum;
- R0 / R4 is 10 or more, or 0.1 or less.

Such rows are EXCLUDED from the model (not fitted on, not scored, no chance shown). The card says "one-off jump from a
very small base; not a trend" (or "lumpy revenue: one quarter holds most of the year") instead of a trend chip, the bar
label is capped at "more than 10x", and the only figure shown is the factual base rate of past lumpy rows. Alector
(Q3 2026 $162.9M against $3-4M a year earlier; 94% of the year in one quarter) is the worked case in the tests.

## 4. Features (the CORE model: revenue only, so every card can compute it)

L(x, y) = ln(x / y) clipped to [-ln 10, ln 10]. Needs five consecutive quarters (ends 75 to 105 days apart), R0, R3
and R4 above zero.

| feature | meaning |
| --- | --- |
| g0 = L(R0, R4) | year-on-year growth now |
| hinge = max(g0 - ln 1.5, 0) | very fast growth fades faster |
| g1 = L(R1, R5), g2 = L(R2, R6) | the two quarters before (filled with the nearer one when missing) |
| runrate = L(R0, R3) | the latest quarter against the quarter next quarter is compared with: "already above next quarter's bar" |
| comp = L(R3, R7) | how fast the comparison quarter itself grew: a hard comparison |
| qoq = L(R0, R1) | quarter-on-quarter |
| streak | quarters in a row with year-on-year growth above zero (up to 8), over 8 |
| vol | standard deviation of the year-on-year logs on file (up to 8) |
| size = ln(R0+R1+R2+R3) clipped to [ln 1e5, ln 1e11], less ln 1e8 | small bases grow fast and fade fast |
| lumpy = max(R0..R3) / (R0+R1+R2+R3) | concentration of the year in one quarter |
| short | 1 when fewer than 8 consecutive quarters are on file |

Probabilities (a), (b), (d): logistic regression on the standardised features, ridge penalty 1.0 (not on the
intercept), 200 Newton steps at most. Ranges (c), (d): ridge regression (penalty 1.0) of the clipped log change on the
same features; the 10%, 50% and 90% points are the prediction plus the training residuals' 10%, 50%, 90% quantiles in
the row's cell (size tercile x vol tercile of the training rows; the pooled quantiles when a cell has under 500 rows).

EXTRAS (deferred revenue, remaining performance obligations, receivables and inventory against sales, gross margin
change, cash runway, share issuance, industry growth) are NOT in the core model. Each group is a model input only if
it adds to the core model in its own registered test (2026-12-08-revgrowth-extras-history); every one is shown on the
card as evidence regardless.

## 5. The history test

Decisions: every first 10-Q/10-K per company and period accepted from 2012-01-01. Labels use the figures as known at
the acceptance of the filing that reports the outcome quarter (within 200 days of that quarter's end). A company with
no such filing has no label (attrition): excluded from the primary, counted, and re-scored once with attrition counted
as "did not grow" (reported, not a pass bar).

Walk-forward: for each calendar year Y from 2015, fit on every decision whose label was KNOWN before 1 January Y (so
the purge is by the label's own date), predict the decisions of year Y. The last 8 calendar quarters of decisions with
a label are held out: never fitted on; scored once with the fit made at their start. Halves: the walk-forward span
(2015 to the holdout) split at its middle quarter.

Baselines, each fitted on the same training rows: (i) the base rate; (ii) persistence: the training rate among rows
with the same sign of g0 ("it grew last quarter, so it will again"); (iii) carried forward with a fade: g_hat = phi x g0
(phi by least squares through the origin on training rows), turned into a chance by a one-feature logistic fit. For the
ranges: (i) unconditional training quantiles, (ii) g0 plus pooled residual quantiles, (iii) phi x g0 plus pooled
residual quantiles.

Pass (each of a, b, d): per calendar quarter of the decision, the mean Brier gain over each baseline; Newey-West t
(lag 4) of that series at least 2.0 against all three baselines in BOTH halves; the same for the per-quarter AUC
difference (against (i): AUC minus 0.5); every decile of the pooled out-of-sample chances within 3 points of what
happened; Brier gain above zero against all three in the holdout; and the primary p (largest two-sided p of the six
Brier t's) survives Benjamini-Hochberg at q = 0.10 across the four entries (family revgrowth-2026-12-08).
Pass (c): the same with the mean pinball loss of the three quantiles in place of Brier (no AUC), and the 80% range
holding 77% to 83% of outcomes pooled and 75% to 85% in each half.

SMALL COMPANIES, where the cards live. Historical share prices of companies that later delisted are in no source this
site may read, so "priced under $10" cannot be rebuilt without survivorship. The registered stand-in is the SEC's own
small-filer status on the filing (sub.txt afs = 4-NON, 5-SML or 3-SRA), or, where that field is empty, trailing revenue
under $100 million. Every bar above is recomputed on those rows alone, with the baselines fitted on small training
rows. A firm label on an Under $10 card needs the pass THERE. Too few to tell under 20,000 scored small rows or under
16 quarters in a half.

Always shown, factual, whatever the verdict: the base-rate table. Cells = growth band now (below -20%, -20 to 0, 0 to
10, 10 to 25, 25 to 60, 60 to 100, above 100%) x pace (speeding up: growth rose in each of the last two quarters;
slowing: fell in each; else mixed) x (all, small): rows, share above the year-ago quarter next quarter, median next
growth, share keeping half the pace, share with the year-on revenue higher. One more cell for lumpy / tiny-base rows.

## 6. On screen

One line at the top of every growth card: the verdict, the chance, the range, the test badge (passed / untested /
did not pass), three reasons in plain words (the largest signed contributions of the fitted model, said as facts:
"comparison gets harder next quarter: a year ago it grew 354%"), the base rate for companies like it, the next report
date. Verdict words (fixed here): growing now and chance (a) >= 0.80 and chance (b) >= 0.60: "likely to continue";
chance (a) >= 0.80 and chance (b) < 0.40: "likely to keep growing but slow sharply"; chance (a) >= 0.80 otherwise:
"likely to keep growing, pace uncertain"; 0.50 to 0.80: "more likely than not to keep growing"; below 0.50: "at risk of
turning negative". Shrinking now: chance (a) >= 0.50 "may return to growth", else "likely to keep shrinking".
Until an entry has passed on small companies, the line carries "untested estimate" (or "did not pass its test") and
the words above are prefixed "model leans:"; before any history is scored there is no chance at all, only the facts.

Owner decision 2026-12-08 "Rank all, label honestly" applies: an untested estimate is shown with its badge and record.

## 7. Evidence from the latest report

XBRL first (from the company-facts file the deployed reader already fetches; no new request): deferred revenue /
contract liabilities, remaining performance obligations, receivables and inventory against sales, acquisitions in the
period (acquired growth is not organic), one-off revenue lines (licence, milestone, grant, collaboration). Guidance,
backlog (no standard tag), bookings, retention and customer counts are not in XBRL: they need the release text
(8-K exhibit 99.1) and MD&A, read through the deployed reader with a finance lexicon and patterns
(src/lib/revgrowth-text.ts); a language-model reading is an owner step. Each item is tagged supports / warns with the
filing date; "no guidance given" is said when none is found.

## 8. Forward record

Each estimate shown is written once per company and reported quarter and graded automatically when the next quarter
(a, b, c) and the fourth quarter on (d) are on file (2026-12-08-revgrowth-forward).

## 9. Where the history test runs (revgrowth2, written 2026-12-09 before any file was read or any outcome computed)

Sections 1 to 8 planned the run on the GitHub Actions runner. The runner has no SEC contact to declare (the repository
holds no SEC_CONTACT secret) and the deployed server does (owner, 2026-12-08: "SEC is already connected"), so the
history is read and scored on the DEPLOYED SERVER. The register entries name both places ("RUNNER ONLY (GitHub Actions
or the deployed server ...)"). Nothing below changes a register entry, a feature, the model, a split, a baseline or a
pass bar. No data-set file has been read anywhere and no row, score or verdict exists as this is written.

Route: (a) the quarterly Financial Statement Data Sets, the registered source. One zip a request (59 files, 2012q1 to
2026q3; about 60 MB each), read into memory, sub.txt and num.txt inflated as a stream and passed line by line through
the registered parser (parseSub, parseNum). The XBRL "frames" route was not taken: it gives the latest value per
period, not what each filing said, so it would not be point in time.

What is the same, and how that is known:
- The parser, the vintages, the decision rows, the labels and the scoring are the same functions
  (src/lib/revgrowth-fsds.ts, src/lib/revgrowth-score.ts), imported by both drivers. The script's fold was moved,
  statement for statement, into src/lib/revgrowth-history.ts (foldFile, panelRows) and the script now calls it there.
- The server cannot hold every file's facts at once, so it keeps each file as compact packs and folds them one group of
  companies at a time (32 groups by a hash of the company number). src/lib/revgrowth-history.test.ts shows, on made-up
  files with restated comparatives, amended filings, two filings accepted in the same second, a repeated accession
  number, two revenue tags in one filing and tags outside the revenue list, that this gives the same decision rows in
  the same order, bit for bit, and the same results file to the character, as the script's fold.

Differences from the script as registered, each written here before any outcome. None changes what is measured:
1. WHERE: the collector step "revgrowth history" and the call /api/jobs?revgrowth=run on the deployed server, instead
   of scripts/backtest-revgrowth.mjs on the runner. "Judged once, on the first complete run" now means the first
   complete run of that step: the results are written only if none exist, and the step never scores again.
2. WHAT IS KEPT OF A FILE: every filing of a kept form (10-Q, 10-K, their amendments, 10-QT, 10-KT) with its company
   number, period, form, acceptance time and filer status, and the revenue facts the parser stages for it. Not kept:
   the company's name and SIC code (no rule in entries a to d reads them) and the tags outside the revenue list. The
   script kept those tags for the extras entry (2026-12-08-revgrowth-extras-history), which no code scores yet; that
   entry stays "not yet run" and will need its own pass over the same files.
3. THE FILE LIST is fixed when the step first runs (2012q1 to the newest quarter that has ended then). The script
   worked it out each time it ran; a run spread over days must not gain a file half way.
4. A FILE THAT DOES NOT ANSWER: the script lists any answer but 200 (other than a refusal) as "not published" and goes
   on without it. The server lists a file as not published only on a 404; a timeout or a 5xx is tried again on a later
   pass, and the scoring does not start until every file is stored or 404. A 404 for any file but the newest two
   (which may simply not be published yet) stops the run before scoring until someone has looked at it and either
   asked for the files again or accepted the gap, which the results file then lists. This can only make the history
   more complete, and a test that is judged once is not spent on a history with a hole nobody saw.
5. UNZIPPING: Node's zlib from the zip's own directory instead of the `unzip` program; lines are split by the same
   readline call. The same bytes become the same lines.
6. THE CHANGED-REGISTER GUARD keeps its hashes in the database (kv "revgrowth-history") instead of a file on disk.
7. TIME: the files are read over several passes rather than in one sitting; the newest acceptance time in the files
   ("panelEnd", which decides attrition) is taken over all of them, as before.
8. IF THE SERVER CANNOT FINISH THE SCORING inside its 300-second limit (it cannot be resumed part way), the decision
   rows it kept are downloaded from the site and scored by the registered script on the runner
   (`scripts/backtest-revgrowth.mjs score-rows`), still once. The rows and the scoring code are the same either way.

A difference that DID change what is measured would be a new register entry, not a line here. There is none.

Pace: one request per file to www.sec.gov, one file at a time, at least a second apart (in practice one every 10 to 40
seconds), with the server's declared contact; a 403 or 429 stops every SEC read on the site for a day. The "sec
figures" step asks data.sec.gov at most twice a second. Together at most 3 requests a second against the SEC's stated
limit of 10. 59 requests in all (plus one for each file that has to be read again).
