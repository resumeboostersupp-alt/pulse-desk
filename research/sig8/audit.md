# sig8: buy signals and indicators, round 8 of 40 (2026-12-24)

Brief: sig8-brief.md (same rules as sig7), from sig7's ranked list, plus W14 of research/models1/audit.md (indicators
implemented several times with different conventions). Branch `builder/sig8`. Not advice: no orders, no sizing.

Reads: through read-only routes with the cron secret, answers kept outside the repo, each inside the database window
and checked against `date -u` first: 2026-12-24 21:32:32Z to 21:33:10Z (`/api/version` dfd25842 = main with sig7 and
e2e1, `mode=sig7-check`, `show=screener4-best-day&limit=1`, `mode=sig6-liquidity`, `mode=sig4-value-lists`) and
22:00:13Z to 22:00:14Z (`mode=sig4-si-change`, `sig5-si-change-grade&dry=1`, `sig6-on-time`). No refused host and no
new host was asked, no browser was opened, nothing was written to the store, no workflow was started. The 12-24
session's Best buys and Opportunities records are written about 05:00Z 12-25, after this hand-back: their read is
registered (below) and is the first item of the next round. Every test replaces `fetch` with one that throws and ran
under scripts/no-real-fetch.mjs.

## The answer

- **The owner's conditional SEC refresh is not needed, so it was not added.** `sig7-check` (21:32Z): the SEC ticker
  list is stored (written 2026-12-05T19:25Z, 10,341 tickers, 19.1 days old) and names 390 of the session's 477 stock
  BUYs. One class per company is acting on the live data: 5 classes left out (FOX for FOXA, LILA for LILAK, BRK-A for
  BRK-B, BH-A for BH, HTHIF for HTHIY). The condition ("no stored list") is false, so no request was added. The list
  is refreshed by the stock page's company lookup once it is 30 days old (from 2027-01-04T19:25Z); the one-class rule
  reads it at any age. sig7-check now prints the list's age and that date.
- **The Best buys pool is back.** `sig6-liquidity` on session 12-24: 477 stock BUYs, 338 liquid, 0 unknown, 0 scan
  stocks unknown (12-23: 59 liquid, 235 scan stocks unknown). The scan packs hold 5 volumes again: all 270 scan BUYs
  read on the "usual" basis, 269 liquid, so sig7's Marketstack fallback reads nothing today (0 on "marketstack-scan"),
  as its registration expected once the packs filled.
- **The site showed two different RSIs for the same stock under one name.** The Signal card (and the BUY rule behind
  Best buys and Opportunities) and the Screener use Wilder's RSI; the Swing setups chip and its pullback words use simple
  14-change averages (the convention their own test read). On 316 cached daily histories (last 500 sessions each,
  157,886 stock-days, no network) the two sit in different 30/50/70 bands on 32% of days (median gap 5.6 points, 90th
  percentile 13.8), and the simple one reads "under 30" on 16,999 days against Wilder's 5,637. Neither page said which
  one it showed. Both now do; neither figure was changed (each feeds its own registered test).
- **Every other shown indicator matches its words and its test**: the Swing tab's ATR (simple mean, says so), Swing
  round 2's ATR and RSI (Wilder's, says so), the Screener's RSI (Wilder's over the newest 100 closes, within 0.2 points
  of the full-history figure its test read), the price chart's maths line (Wilder's RSI/ATR/ADX, SMA-seeded EMA,
  population standard deviation). The two MACD seeds (Signal card and chart: SMA-seeded; Explosive list: first close)
  never gave a different histogram sign after a stock's 60th session (0 of 157,886); 1.0% of a new listing's first 120
  sessions differ, and the Explosive list needs a year of closes. ATR simple against Wilder: median ratio 0.995 (10th to
  90th percentile 0.89 to 1.11). These are now pinned by tests.
- **Still nothing to grade.** The short-interest change record: 0 records (FINRA's 12-15 settlement still not first
  seen). `sig6-on-time`: late 4 (all known), non-session 0. The kept Undervalued lists: 12-23 (built 14:38Z 12-24) and
  12-24 (built 21:09Z); the 12-24 records should name 2026-12-23 (registered expectation).

## 1. Inventory (sig1's table as updated through sig7; rows changed or re-read this round)

| Signal shown | What changed this round | Live record (reads above) | Display vs verdict now |
|---|---|---|---|
| Best buys / Opportunities | none (A and B from sig7 are live) | session 12-24: 477 BUYs, 338 liquid, 5 classes left out by A; newest record 12-23 (pool 59, written 05:02Z 12-24, before A) | as sig7 left them; 12-24 record read registered |
| Signal card RSI chip | names Wilder's | Wilder (indicators.ts rsi), same as its test | **unnamed** (fixed: "RSI (14, Wilder)") |
| Swing setups RSI (chip and words) | words name the simple averages; chip by patch | simple (signals.ts snapAt), same as its test (scripts/backtest.mjs) | **unnamed, and a different figure from the Signal card's** (fixed in words; chip: sig8-desk-setup-rsi.patch) |
| Screener RSI | none (e2e1 moved it to Wilder's) | 100 newest closes, within 0.2 points of full history | matches; pinned |
| Swing tab ATR, Swing round 2 ATR/RSI, price chart maths line | none | as named | matches; pinned |
| MACD (Signal card, chart, Explosive list) | none | two seeds, no sign difference after 60 sessions | not named; reason recorded in conventions.ts |
| Short-interest change record | none | 0 records | not shown |
| Every other row | unchanged since sig7 | | as sig7 left them |

## 2. Break-it checks

| Check | Finding | Status |
|---|---|---|
| Same name, different figure (W14) | RSI: Signal card/Screener Wilder vs Swing setups simple: other band on 32% of stock-days | **fixed** (named on both; figures unchanged, each as its test) |
| Display agrees with the test it cites | every surface's test script reads the shown function (conventions.ts `testRuns`) | pinned by test |
| Owner conditional (SEC list refresh) | list stored, 19.1 days old | not added (condition false) |
| Liquidity basis | 0 unknown, 0 marketstack-scan on 12-24 | fine (packs filled) |
| Double counting | 5 classes left out on the live data | acting; records from 12-24 on |
| Look-ahead: the Undervalued list read by the 12-24 records | the 12-24 list was built 21:09Z 12-24, after the session's 18:00Z close (half day); the rule picks the 12-23 list | expected 2026-12-23 (registered) |
| Multiple testing | no tested part added (one descriptive read) | m unchanged; BH unchanged |

## 3. Upgrades, before and after

"Before" for 3 to 5 is research/sig8/failing-first.log: src/lib/sig8/sig8.test.ts on main dfd25842's asset-signal.ts and
signals.ts: 3 of 6 fail (the chip's words, the chip label, the setup words). "After" is all 8 passing (through
scripts/sig8-suite.test.mjs), normally and 120 days ahead.

| # | What the owner can now trust | Before (evidence) | After (evidence) |
|---|---|---|---|
| 1 | The conditional SEC refresh is settled on the live data, not guessed | sig7 could not tell whether the list was stored | `sig7-check`: stored 2026-12-05, 10,341 tickers, names 390 of 477 BUYs; no request added |
| 2 | One class per company acts on today's BUYs | sig7's fixture only | live: 5 pairs left out (FOX, LILA, BRK-A, BH-A, HTHIF) |
| 3 | The Signal card's RSI says which RSI it is | chip "RSI (14)" | "RSI (14, Wilder)" (`RSI_LABEL`), the same figure as the Screener and the test |
| 4 | The Swing setups reading says its RSI is the simple one | "with RSI in the middle of its range", "RSI is extreme" | "RSI (14, simple averages)" in both readings |
| 5 | The setups chip says the same (patch, desk.tsx is uiux8's) | chip "RSI 25" | "RSI (simple) 25" with a hover naming the difference: ~/.config/pulse-desk/patches/sig8-desk-setup-rsi.patch (applies to main and to uiux8's desk.tsx) |
| 6 | Every shown indicator is held to its convention and to the code its cited test ran | none (models1 W14 listed the duplicates) | src/lib/sig8/conventions.ts: 7 surfaces; tests work each figure out independently and read each test script's import |
| 7 | How far the conventions apart actually read, measured | "duplicate implementations differ by convention, not by error" | research/sig8/conventions-measure.json: RSI other band 32%, simple under-30 3.0x Wilder's; ATR ratio 0.995; MACD sign 0 differences after 60 sessions |
| 8 | sig7-check says when the SEC list is next refreshed | at and size only | `ageDays`, `refreshableFrom` (30 days, as company-fundamentals.server.ts), `pastRefreshAge`; the note says the age |
| 9 | The price chart's maths line matches indicators.ts | text only | test: SMA-seeded EMA, population sd Bollinger, Wilder RSI/ATR worked out independently |
| 10 | The first records under A and B are read against an answer written first | not registered | 2026-12-24-sig8-first-one-class-records-read (sig8-a, own commit, test-ledger row) |

Upgrades 1, 2 and 10 are reads and a registration; 3, 4, 5 and 8 change what a page or a route says; 6, 7 and 9 are
checks. No figure, verdict, rule or record changed.

## 4. Registrations and scored results

Registered first, in commit "sig8 registration" (research/register.json and its test-ledger row; patch sig8-a.mbox),
before either record it reads exists:
- **2026-12-24-sig8-first-one-class-records-read** (descriptive). Expected, written first: Best buys 12-24 holds
  `oneClass` with 4 or 5 of the 5 pairs above (BRK-B kept), pool 325 to 338 with no two classes of one company, a top 10
  with no left-out class, valueAsOf 2026-12-23, no row on "marketstack-scan"; Opportunities 12-24 the same pairs and
  valueAsOf 2026-12-23. An empty `oneClass` would be a fault (the list unread at the write).

**Scored: nothing.** No older entry was re-scored, no verdict or bar moved. BH: unchanged (no tested part added). The
conventions measurement is descriptive and was run before any registration could have been written for it, so it is
reported as a finding, not registered.

## 5. Dry-run routes (integrator, after deploy, inside the window, with the cron secret)

All read-only; nothing is written.
- `GET /api/jobs?mode=sig7-check`. Expected: `oneClass.secList` `{ at: "2026-12-05T19:25:42.177Z", tickers: 10341,
  ageDays: about 20 to 21 on 12-25/26, refreshableFrom: "2027-01-04T19:25:42.177Z", pastRefreshAge: false }`; the note
  says "(N days old)"; `leftOut` about 5; `scanLiquidity.unknown` 0.
- After 05:30Z 12-25: `/api/collect?show=screener4-best-day&limit=1` and `show=screener3-opps-day&limit=1`: the 12-24
  records against the registered answer (section 4).
- Unchanged from sig7: `sig4-best-first-grade` after the 12-30 close; `sig6-on-time` 12-28 (non-session 0), 12-31,
  01-01 after 00:30Z, 01-04 before 13:30Z; `sig5-picks-readiness` 12-31, 01-01, 01-04; `sig5-si-change-grade&dry=1`
  once FINRA's 12-15 settlement is first seen (0 records at 22:00Z 12-24).

## 6. Owner questions

None new. (The conditional SEC refresh is not needed: the list is stored.)

## 7. Not verified

- Nothing was deployed; the chip label and the words were not seen rendered (no browser from this Mac).
- The desk.tsx chip patch is not in this branch (uiux8 edits desk.tsx); it applies cleanly to main's and uiux8's file.
- The conventions measurement uses the raw (unadjusted) closes of the 316 cached Yahoo histories on this machine, not
  the live store; the RSI gap is a property of the two formulas, so the store's closes should give a similar share.
- The 12-24 records (registered read): written after this hand-back.

## 8. For the integrator

- Not touched: files uiux8, audit21, weak7 and weak7-r2 change (checked against their branches and worktrees before each
  commit), the price chart files (read by a test only), changelog.ts.
- research/register.json and src/lib/test-ledger.ts take appends only. No results file, no package.json change
  (scripts/sig8-suite.test.mjs), no migration, no workflow or schedule change, no new request.
- Apply sig8-a, then sig8-b, then (after uiux8, or before it: it applies to both) sig8-desk-setup-rsi.patch.

## 9. Ranked next-round list

1. **Read the 12-24 Best buys and Opportunities records** against 2026-12-24-sig8-first-one-class-records-read.
2. **The first Best buys grade** (`sig4-best-first-grade` after the 12-30 close, 12-22 at 5 sessions).
3. **December's month-end** (`sig5-picks-readiness`, `sig6-on-time` on 12-31, 01-01, 01-04) and **Christmas**
   (`sig6-on-time` on 12-28: no session row dated 12-25).
4. **The first short-interest change record** (FINRA's 12-15 settlement).
5. **The Best buys row reasons ("RSI 55")**: they are the Signal card's Wilder figure; if the owner wants the convention
   on every row it is one word in tagReason, but it adds words to every row, so it was left out here.
6. **The SEC list's age** reaches 30 days on 2027-01-04: check `pastRefreshAge` and whether a page lookup refreshed it.
7. One shared indicator module the next time an indicator-based version is registered (models1 item 8), now with
   conventions.ts as its checklist.

## Skipped as low value

- Naming the MACD seed on the Signal card and the Explosive list: no sign difference after 60 sessions.
- Moving the Swing setups to Wilder's RSI: its registered tests read the simple one; a change would be a new version
  with nothing measured to gain.
- A monthly SEC list refresh from the collector: the owner's condition (no stored list) is false.
- The learn5 formula line naming a left-out class (sig7 item 7): display only, rare.

## Checks

- Related tests (`node scripts/related-tests.mjs`, 463 files, batches of 12 under scripts/no-real-fetch.mjs): see the
  hand-back report for the counts, normally and with scripts/clock-ahead.mjs.
- `node scripts/narrow-tsc.mjs`: exit 0 (7 changed TypeScript files).
- Failing first: research/sig8/failing-first.log (3 of 6 fail on main's code).
- The diff was grepped for personal names, local paths and mail addresses: none.

## Changelog lines

- fix: The Signal card's RSI chip now says it is Wilder's RSI, the same figure the Screener shows and the indicator test scored, so it can no longer be mistaken for the Swing setups' simpler RSI, which sat in a different 30/50/70 band on about a third of stock-days.
- fix: The Swing setups' pullback and stretched readings now say their RSI is worked from simple 14-day averages, the figure their own test used, so a reading of 28 there is not read as the Signal card's 28.
- data: A read-only check now shows how old the stored SEC ticker list behind the one-class-per-company rule is and when it can next be refreshed; on 24 December it was 19 days old and named 390 of 477 buys, leaving out 5 duplicate share classes.
