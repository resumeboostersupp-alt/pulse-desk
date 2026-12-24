# sig7: buy signals and indicators audit, round 7 of 20 (2026-12-24)

Owner, 2026-12-23: "Can we audit our buy signals and indicators 20 times as well". This is round 7 of the signals
track. Brief: sig7-brief.md (owner decisions A and B approved 2026-12-24), from sig6's ranked list. Branch
`builder/sig7`. Not advice: no orders, no sizing.

Reads: through read-only routes with the cron secret, answers kept outside the repo, each inside the database window
and checked against `date -u` first: 2026-12-24 15:30:13Z to 15:30:28Z (`/api/version` a54291e2 = main with sig6,
`mode=sig4-value-lists`, `sig4-si-change`, `sig5-si-change-grade&dry=1`, `sig4-best-first-grade`, `sig5-picks-readiness`,
`sig6-liquidity`, `sig6-on-time`, `/api/collect?show=screener4-best-day&limit=3`, `show=screener3-opps-day&limit=2`).
The 12-24 session's records (written after about 05:00Z 12-25) were not read: they did not exist at hand-back. No refused host was asked, no browser was opened, nothing was written to the store, and no workflow was
started. Every test replaces `fetch` with one that throws and ran under scripts/no-real-fetch.mjs.

## The answer

- **The Best buys pool collapse has one cause: the $1B+ scan's packs are short.** `sig6-liquidity` on session 12-23:
  585 stock BUYs, 59 liquid, 248 unknown; 235 of the unknown are $1B+ scan stocks and every one is on the "session"
  basis (fewer than 5 stored volumes; the scan packs were refilled from 12-21). Not one scan BUY read liquid, so the
  pool (59, from 269 on 12-22) was all outside the scan. Owner decision B, registered first with this observed reason:
  such a name now reads on Marketstack's stored dollar volume (no new request), basis "marketstack-scan". Without it
  the packs fill on their own by their fifth session (12-26 or 12-28); with it, a refill like this one cannot empty the
  pool again.
- **Two share classes of one company were two names.** The 12-22 pool held BRK-A and BRK-B, and BH-A and BH; 12-23's
  held BH-A (in the top 10) and BH; both Opportunities records hold both pairs. Owner decision A, registered first:
  one class per company (the SEC's company number from the stored ticker list), the most liquid kept, from the next
  written session; the 12-22 and 12-23 records stay as written.
- **235 large companies were labelled "hard to trade".** A BUY with no liquidity reading (the 235 above) was listed as
  "hard to trade (under $1M a day or no volume stored)" although its volume was stored and it was a $1B+ company. It
  now says its trading is not measured yet, and why; "hard to trade" is kept for names measured under $1M a day.
- **sig6's two new reads ran live and matched their written expectations**: `sig6-on-time` late 4 (the model portfolio
  2026-11, Plays 2026-10, the two 12-04 buying-window slots), non-session 0; month-end window 2027-01-01T00:00Z to
  2027-01-04T13:30Z (85.5 h), no refusal covering it.
- **The first Best buys grade is ready to read**: `sig4-best-first-grade`: 12-22 (pool 269, top 10 all tier B, no
  sub-$10 name) grades at 5 sessions on 2026-12-30; 12-23 (pool 59, 2 sub-$10 names) on 12-31; SPY stored through 12-23.
  Neither is touched by A or B (written before them).

## 1. Inventory (sig1's table as updated by sig2 to sig6; rows changed this round)

| Signal shown | What changed this round | Live record (reads above) | Display vs verdict now |
|---|---|---|---|
| Best buys (Screener) | one class per company (A); scan liquidity (B); "not measured" wording | best-day 12-22: pool 269, top AMZN META CRWD ANET ABT DHR CVNA FFIV DG CTAS; 12-23: pool 59, top MLAB PUBM PAYS OSPN EVC NXDR MTW PDEX MXCT BH-A; 0 graded | gated as before; **"hard to trade" for unmeasured names** (fixed) |
| Opportunities (Screener) | one class per company (A); scan liquidity (B); wording | opps 12-22 375 BUYs, 12-23 441 (58 liquid); 0 graded | as before; same wording fix |
| Liquidity reading (every Screener row) | B: scan stocks read on Marketstack's figure when the pack gives none | 12-23: in scan 235 session/unknown, 0 liquid | the basis is named on the row ("Marketstack's last session") |
| Buying windows, closed list | marks windows opened before the record | 54 windows of 12-04 | **listed with no word that they predate the record** (fixed) |
| Undervalued list in force | none | `sig4-value-lists` 15:30Z: 1 kept (day 12-23, built 14:38:12Z, 436 BUYs); records of 12-21 to 12-23 name no list (written before sig4) | the 12-24 records should name 2026-12-23 (not read: written after hand-back) |
| Short-interest change record | none | 0 records, 0 would be written, 0 waiting (stored through 12-23; FINRA's 12-15 settlement not yet first seen) | not shown |
| Model portfolio and Plays month-end | none (sig6) | `sig6-on-time`: both December rows null, window 85.5 h, no refusal | matches |
| Picks month-end | none (sig5) | `sig5-picks-readiness`: 2026-12 due, 0 rule flags, 0 lists, the last 9 notes "history already holds 2026-11" | matches |
| sig-12 (FINRA short volume) | none (decision C) | VOID in its own results file; p = 1 in the family BH file with the note | confirmed: the note names sig-12 and why |
| Every other row | unchanged since sig6 | | as sig6 left them |

## 2. Break-it checks

| Check | Finding | Status |
|---|---|---|
| Liquidity/capacity: the pool's basis | 12-23: 235 scan BUYs unknown on the session basis, 0 liquid; the pool is all non-scan | **fixed forward** (B, upgrade 3); sig7-check reads it after deploy |
| Double counting: share classes | BRK-A/BRK-B, BH-A/BH in pools and records | **fixed forward** (A, upgrades 1, 2) |
| Display: "hard to trade" | 235 $1B+ names called hard to trade | **fixed** (upgrades 4, 5) |
| Look-ahead: B's Marketstack figure | one session's close x volume, the last session read, never later than the scored one; may be older | stated in the register; age counted by sig7-check (upgrade 8) |
| Look-ahead: rows written late | `sig6-on-time` live: 4 late (all known, all handled by sig6), 0 non-session | fine |
| Buying windows before the record | the closed list showed the 12-04 windows bare | **fixed** (upgrade 6) |
| Costs, sub-$10 | 12-23 top 10: NXDR, MXCT under $5 | sig4's own-cost line from 10 graded sessions; unchanged |
| Multiple testing | no tested part added (two amendments) | m unchanged; BH unchanged |
| Staleness: Nasdaq Trader pause (12-24 06:07Z) and api.nasdaq.com (since 12-08) | unchanged; not lifted | as sig6 |
| Regime and halves | nothing graded yet in either record | n/a |

## 3. Upgrades, before and after

"Before" is research/sig7/failing-first.log: this round's 8 tests on main a54291e2's code with only src/lib/sig7/
copied in (4 fail: the scan liquidity read, the one-class page and record fixture, the closed-window mark, the
"not measured" wording; the new pure modules pass). "After" is the same 8 passing (src/lib/sig7/sig7.test.ts through
scripts/sig7-suite.test.mjs), normally and 120 days ahead.

| # | What the owner can now trust | Before (evidence) | After (evidence) |
|---|---|---|---|
| 1 | Best buys counts a company once: its top 10 and placebo pool cannot hold two classes of it | 12-22 pool held BRK-A and BRK-B, BH-A and BH; fixture: page BH-A, BH, ALN | page ALN, BH (BH-A left out, named in one sentence); record pool ALN, BH, `oneClass: [["BH-A","BH"]]` |
| 2 | Opportunities counts a company once | 12-22 and 12-23 records hold both pairs | fixture: record 2 BUYs (ALN, BH); page `oneClass` and sentence |
| 3 | A $1B+ company is no longer left out of the pool for want of 5 stored sessions | 12-23: 235 scan BUYs unknown, pool 59 | `liquidityRead`: session-basis scan stock with a $4M Marketstack figure reads liquid, basis marketstack-scan; outside the scan unchanged (9 cases) |
| 4 | A BUY whose trading is not measured is not called hard to trade | why: "hard to trade (under $1M a day or no volume stored)" for every untradable row | unknown: "its usual trading is not measured yet (fewer than 5 stored sessions of volume, or none)"; thin: "hard to trade (under $1M a day)" |
| 5 | The row mark and the list button say the same | " · hard to trade" on every untradable row; button "BUYs that are hard to trade" | " · volume not measured" or " · hard to trade"; button "hard to trade or not measured yet" (both pages) |
| 6 | The closed-window list says which windows predate the record | 12-04 windows listed bare | "(before the record)" on each, and "N of these windows opened before the record began on 7 December 2026 ...: they count in no signal's own line" (N the listed ones) |
| 7 | One read shows whether one class per company is acting, and on how many names | none | `mode=sig7-check`: the SEC list's size and age, how many BUYs it names, the classes left out |
| 8 | One read shows how the scan stocks' liquidity was read and how old Marketstack's figure is | `sig6-liquidity` counts bases only | `sig7-check.scanLiquidity`: bases, marketstack-scan count, what the stored figure makes of each unknown, the figure's age (same session, up to 5 sessions, older) |
| 9 | The Screener row says where a scan stock's liquidity came from | a marketstack-scan basis would read "one stored session" | "Marketstack's last session" |
| 10 | Two owner decisions are in the register before any outcome | not registered | 2026-12-24-sig7-one-class-per-company, 2026-12-24-sig7-scan-marketstack-liquidity (sig7-a, own commit, with test-ledger rows and expected answers) |

## 4. Registrations and scored results

Registered first, in commit "sig7 registration" (research/register.json and test-ledger rows; patch sig7-a.mbox,
handed back early with sig7-a.READY), before the code that uses them and before any affected row is graded:
- **2026-12-24-sig7-one-class-per-company** (owner A). Expected, written first: 1 to 2 companies a session, the pool
  loses 1 to 2 names, the top 10 at most 1, the Opportunities record 1 to 2 rows; nothing if the SEC list is not
  stored; no graded row changes.
- **2026-12-24-sig7-scan-marketstack-liquidity** (owner B, after reading sig6-liquidity). Expected: while the scan
  packs are short most of the 235 read liquid and the pool goes back toward about 270; once they hold 5 volumes
  almost no name reads marketstack-scan.

**Scored: nothing.** No entry of this round has an outcome; no older entry was re-scored, no verdict or bar moved. BH:
unchanged (no tested part added). New signal ideas: none (none that stored data answers without a new fetch).
Decision C: sig-12 stays p = 1 in the family BH file; its note (sig5) names sig-12 and why. Confirmed, nothing changed.

## 5. Dry-run routes (integrator, after deploy, inside the window, with the cron secret)

All read-only; nothing is written.
- `GET /api/jobs?mode=sig7-check`. Expected after the deploy: `oneClass.secList` not null (if null, rule A does
  nothing: the SEC list is not stored), `leftOut` 1 or 2 (BH, maybe BRK); `scanLiquidity.marketstackScan` near the
  scan's BUY count on a build before the packs reach 5 volumes, near 0 after; `wouldRead.liquid` the names B would
  settle on rows built before the deploy.
- `show=screener4-best-day&limit=1` and `show=screener3-opps-day&limit=1` on the first session written after the deploy:
  detail holds `oneClass`; rows read with basis `marketstack-scan` only for scan stocks.
- `mode=sig6-liquidity` the same day: `inScanUnknown` near 0.
- From sig4 to sig6, unchanged: `sig4-best-first-grade` after the 12-30 close (12-22 at 5 sessions); `sig6-on-time` on
  12-28 (non-session must stay 0 after Christmas), 12-31, 01-01 after 00:30Z, 01-04 before 13:30Z; `sig5-picks-readiness`
  12-31, 01-01, 01-04; `sig4-value-lists` after the next build; `sig5-si-change-grade&dry=1` once FINRA's 12-15
  settlement is first seen.

## 6. December month-end read plan (brief item 3)

| When (UTC) | Read | Expected |
|---|---|---|
| 12-28 13:30 to 13:39 or later window | `sig6-on-time` | `notSession` 0 (no session row dated 12-25); `late` still 4 |
| 12-31 any window | `sig5-picks-readiness`, `sig6-on-time` | `refusalCoversWindowOpen` false for both; no stage yet |
| 01-01 after 00:30 | the same | Picks lists and rule flags for 2026-12 written; `monthEnd.modelPortfolio.row` and `plays.row` with `onTime: true` |
| 01-04 before 13:30 | the same | anything still missing is late from 13:30 (cut-off) |
| 12-30 after the close, next window | `sig4-best-first-grade` | 12-22 graded at 5 sessions (`graded` set, `decidedNow` shown); figures not shown before 10 graded sessions |

## 7. Owner questions

1. None new to decide now. If `sig7-check` shows the SEC ticker list is not stored, rule A does nothing until a stock
   page loads company figures (which refreshes it); say whether the list should be refreshed by the collector (one SEC
   request a month) instead.

## 8. Not verified

- Nothing was deployed; every "after" is from tests on in-memory Postgres or pure code. No page was seen rendered.
- Whether the SEC ticker list (kv 'sec-tickers') is stored on the live database, and how many BUYs it names.
- How many of the 235 scan stocks Marketstack holds a figure for, and how old those figures are (sig7-check).
- The 12-24 Best buys and Opportunities records (pool, basis, valueAsOf): written after this hand-back; first item of the next round.
- ux1.test.ts's timing test ("ten years of daily closes replay in well under a second", 3 s bar) failed twice inside a
  12-file batch on this loaded machine (6.4 s, 3.0 s) and passed alone both ways; the file is not touched here.

## 9. For the integrator

- Not touched: files audit20, tabs42 and weak7 change (checked against their branches and worktrees before each
  commit), the price chart files, changelog.ts.
- research/register.json and src/lib/test-ledger.ts take appends only. No results file, no package.json change
  (scripts/sig7-suite.test.mjs), no migration, no workflow change.
- Apply sig7-a first. B changes screener_rows.liquidity for scan stocks from the next build; A changes what the next
  written Best buys and Opportunities records hold. Ideally both are live before the 12-26 session's records.

## 10. Ranked next-round list

1. **Read `sig7-check` and the first records written under A and B** (detail `oneClass`, rows with basis
   `marketstack-scan`, `sig6-liquidity` `inScanUnknown` near 0); if the SEC list is not stored, owner question 1.
2. **The first Best buys grade** (`sig4-best-first-grade` after the 12-30 close, 12-22's row at 5 sessions).
3. **December's month-end**: `sig5-picks-readiness` and `sig6-on-time` on 12-31, 01-01 and 01-04 (section 6).
4. **Christmas**: `sig6-on-time` on 12-28: no session row dated 12-25.
5. **The kept Undervalued list in the records**: the 12-24 records should name valueAsOf 2026-12-23.
6. **The first short-interest change record** (FINRA's 12-15 settlement, first seen after 12-23).
7. **The learn5 formula's pool keeps both share classes** (registered unchanged); the Best buys page's formula line can
   name a class the list left out. Display only; low.

## Skipped as low value

- Refreshing the SEC ticker list from the collector: a new scheduled request; the stored list is used as it is.
- Rewriting the sig-12 note's "how it enters is the owner's decision" now that the owner decided: it is a generated
  file and the note is still true in substance.
- A new signal idea: none that stored data can answer without a new fetch.

## Checks

- `node scripts/related-tests.mjs` on main a54291e2 + sig7: 422 files, 36 batches of 12 under scripts/no-real-fetch.mjs:
  3,054 tests normally and 3,054 with scripts/clock-ahead.mjs as well. Normally 2 batches failed first: sig4.test.ts
  greps the records' JSON literal (fixed by keeping the literal, commit "the records' JSON keeps the literal"; the 35
  files around it re-run, 0 failed both ways) and ux1.test.ts's timing test (load; passes alone both ways).
- After the rebase onto 1f2e6b6e (tabs42 merged): the 68 files new to the related list, tabs42's tests and every tabs,
  test-list, test-ledger, test-figures, sig7 and screener test: 419 tests, 0 failed, both ways.
- `node scripts/narrow-tsc.mjs`: exit 0 (16 changed TypeScript files).
- CI on builder/sig7 (run 51626985541, head e3b13951): success.
- Failing first: research/sig7/failing-first.log (4 of 8 fail on main's code).

## Changelog lines

- fix: Best buys and Opportunities now list one share class per company, keeping the more liquid one (for example BH, not both BH-A and BH), so a company is no longer counted twice in the list or its live record; sessions already recorded stay as written.
- fix: Large companies whose trading history on the site is shorter than five sessions now read their liquidity from Marketstack's stored daily dollar volume, so the Best buys list is no longer emptied of $1B+ names after a history refill (on 23 December all 235 such buys were left out).
- fix: A buy whose trading is not yet measured is now labelled "volume not measured" instead of "hard to trade"; hard to trade now means measured under $1M a day.
- fix: The Buying windows tab's closed-window list marks windows opened on 4 December, before the record began, and says they count in no signal's own line.
- data: A read-only check for the operator shows how many share classes the one-class rule leaves out, and how the large companies' liquidity was read and how old the Marketstack figure is.
