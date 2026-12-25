# sig13: buy signals, round 13 of 40 (2026-12-25)

Brief: sig13-brief.md; RELAUNCH-COMMON.md; focus-1225.md (G2 buy records graded right, G4 data and formulas correct end
to end; G3 last). Owner decision 2026-12-25 20:47Z: YES to sig12's owner question 2, the blank-check (SPAC) BUY
amendment. Branch `builder/sig13`. Not advice: no orders, no sizing.

Reads: none. This round read no database row and called no route: the expected answer rests on sig12's live count read
by the integrator (`?only=audit1&family=sig12&step=spac`, 2026-12-25 20:01Z, session 2026-12-24). No host was asked, no
browser was opened, nothing was written to the store, no workflow was started. Every test replaces `fetch` with a stub
or runs under scripts/no-real-fetch.mjs.

## The answer

- **Registered first, in its own commit with a ledger row:** `2026-12-25-sig13-blank-check-trust-band`, an input
  amendment of the three records whose pools held trust-band BUYs: `2026-12-20-screener3-opportunities-forward`,
  `2026-12-21-screener4-best-buys-forward` (ranked list, top 10, placebo pool) and
  `2026-12-20-screener2-wide-indicator-forward` (both arms and the placebo pool). Forward only: from the first session
  whose record row is written by a deploy carrying it; rows already written stay as written and are graded as written.
- **The classifier, exactly:** a session row (stock or ADR) is left out when BOTH its stored listed name matches
  sig12's name rule (`acquisition`, `merger corp`, `SPAC` or `blank check` as words, case-insensitive; never a name with
  `ETF` or `fund`) AND its stored close on the session is from $9.50 to $12.50 inclusive. Its verdict is not consulted.
- **Unnamed flat near-$10 listings are OUT of the rule (they stay in the records).** sig12 counted 10 such BUYs on
  2026-12-24 (`flatUnnamedBuys`). A flat price near $10 alone also fits ordinary low-swing stocks, preferred-like
  listings and funds, no corpus was read for a price-only test, and leaving them out would be a new, unjudged filter.
  The check route lists them (`unnamedFlatKept`) so a later entry can judge them on a corpus.
- **Built (G2 and G4):** Opportunities leaves them out after the rows read outside the registered data and before one
  class per company; Best buys leaves them out before one class per company and the order (so they are in neither the
  ranked list, the top 10 nor the placebo pool); the wide forward record leaves them out of the listings it writes, any
  verdict. Each row written under the rule carries `detail.trustBand` (the symbols left out, sorted; an empty list when
  none), and Opportunities and Best buys also `writeCounts.trustBand`, so e2e6's identity still holds:
  buysRead = otherSession + outsideRecord (Opportunities only) + trustBand + oneClass + kept. The Opportunities and Best
  buys pages say "Not read: trades near the cash held in trust" with the names left out.
- **Before and after, on a migrated database (src/lib/sig13/sig13.test.ts):** 19 BUYs, of which AIIA and TVA (thin,
  recorded), LIQA (liquid), SP01 (outside the registered data), plus a NOT A BUY in the band, a fund and an unnamed flat
  listing. Before (main b0389344, research/sig13/failing-first.log): "opportunities record written (18 BUYs)", AIIA, TVA
  and LIQA held, no `trustBand` key. After: 15 BUYs, `trustBand` ["AIIA","LIQA","TVA"], writeCounts adds up; Best buys
  `trustBand` ["AIIA","LIQA","SP01","TVA"], pool 15, none of the four in the top or pool; wide forward 14 listings,
  `trustBand` ["AIIA","LIQA","NBUY","TVA"]; the fund and the unnamed flat listing kept in all three. A row written before
  the rule is not rewritten.

## 1. Inventory

| Figure or record | Where | Check this round | Change |
|---|---|---|---|
| Opportunities record row | estimates screener3-opps-day | migrated database, before/after | trust-band BUYs left out; detail.trustBand; writeCounts.trustBand |
| Best buys record row (top 10, pool) | estimates screener4-best-day | migrated database, before/after | left out before one class per company; detail.trustBand; writeCounts.trustBand |
| Wide forward record row | estimates screener2-wide-day | migrated database, before/after | left out, any verdict; detail.trustBand |
| Opportunities and Best buys pages | the two Screener views | page data carries trustBand; line rendered | names left out, one sentence |
| e2e6 write counts line and identity | e2e6 step=write-counts | unit test | trustBand counted (absent on older rows: 0) |

## 2. Break-it checks

| Check | Finding | Status |
|---|---|---|
| Close $9.50 and $12.50 | left out (inclusive) | tested |
| Close $9.49 and $12.51 with a blank-check name | kept | tested |
| A fund named "SPAC and New Issue ETF" at $10.20 | kept | tested |
| A merged company still named "Acquisition" at $44 | kept | tested |
| A named row with no close | kept | tested |
| Unnamed flat near-$10 BUYs (sig12's 10) | kept, listed by the check | tested |
| A NOT A BUY reading in the band | left out of the wide record only (the other two hold BUYs only) | tested |
| A unit row with a blank-check name | not a stock or ADR, in no record, not counted | tested |
| A row written before the rule | never rewritten (on conflict nothing) | tested |
| e2e6's identity with trustBand | adds up for both records | tested |
| Multiple testing | no tested part added, no bar moved | m unchanged; BH unchanged |

## 3. Upgrades, before and after

| # | Gap | What the owner can now trust | Before | After |
|---|---|---|---|---|
| 1 | G2 | The Opportunities, Best buys and wide forward records no longer grade the cash in a blank-check trust as a buy signal | 12-24: Opportunities and the wide record held AIIA and TVA, priced by their trust | from the first row written after the deploy they are left out, and each row says which were |
| 2 | G4 | How many names each record left out for this reason, kept at the write | not kept | `writeCounts.trustBand` and `detail.trustBand` |
| 3 | G4 | Who the rule removes today, by each record's own filters | sig12's count of BUYs only | `family=sig12&step=trust-band` |

Tests: src/lib/sig13/sig13.test.ts (4) via scripts/sig13-suite.test.mjs; sig12.test.ts's error text updated for the new
step. Failing first on main: the two record tests fail (research/sig13/failing-first.log); the two pure tests pass on
main because their files are new.

## 4. Registrations and scored results

- Registered: `2026-12-25-sig13-blank-check-trust-band` (amendment, running), ledger row in src/lib/test-ledger.ts.
  Expected answer in the entry, written before any code: the check counts 10 to 40 trust-band BUYs on the newest
  session; on each of the first 5 sessions written under the rule Opportunities' trustBand is 1 to 6, Best buys' 10 to
  40, the Best buys top 10 loses no name and its pool 0 on at least 4 of 5; the wide record's trustBand 1 to 30
  symbols; every writeCounts still adds up; unnamed flat near-$10 BUYs stay 3 to 20 and none is left out.
- No older entry was re-scored, no verdict or bar moved. BH: unchanged.

## 5. Dry-run route (integrator, after deploy, inside the window, with the cron secret)

`GET /api/collect?only=audit1&family=sig12&step=trust-band` (optional `&day=YYYY-MM-DD`, `&keep=80`). Read-only.
Expected written first: `day` the newest Screener session; `markedByVerdict.buy` 10 to 40 (22 on 2026-12-24), `notBuy`
and `noReading` not predicted; `wouldLeaveOut.opportunities` 1 to 6 symbols (AIIA and TVA type), `bestRanked` about
the same as `markedByVerdict.buy`, `bestPool` empty or one name, `wideForward` the Opportunities names plus any NOT A
BUY readings in the band; `unnamedFlatKept` 3 to 20 names (10 on 2026-12-24); `records.*.writtenUnderRule` false until
the first row written after the deploy, then true with `leftOut` and (Opportunities, Best buys) `countAtWrite`;
`holdsMarked` on a row written before the rule names the marked listings it still holds (AIIA and TVA on 12-24's
Opportunities and wide rows). A `day` not shaped YYYY-MM-DD answers `{ok:false,error:"day must be YYYY-MM-DD"}`.

## 6. Owner questions

None new. The props gate answer (a) and the gap-spell rule are other rounds' (models, e2e8).

## 7. Not verified

- Nothing was read live: the route and the writers are not deployed; the first row written under the rule is the first
  session written after the deploy (the 12-26 session if the deploy lands before about 05:00Z 12-27).
- How many NOT A BUY readings in the band the wide record will lose: sig12's count read BUYs only.
- The page line was not seen rendered (no browser from this Mac); the page data carries the list and the components
  render it beside the one-class sentence.
- `day=` on an older session reads only the rows still on that session (screener_rows keeps one row per symbol), so it
  is meaningful for the newest session only.

## 8. For the integrator

- Not touched: register entries other than the append, changelog.ts, jobs.ts, collect.ts, audit1.server.ts, package.json,
  migrations, workflows, the price chart files, any file models7, e2e8, src5, models6 or audit25 change (checked with
  `git diff --stat` of their branches and their worktrees' `git status`).
- Touched shared files: src/lib/e2e6/write-counts.ts and e2e6/checks.server.ts (e2e6 merged; e2e8's brief item 3 reads
  write counts but its branch had no change), src/lib/sig12/checks.server.ts and sig12.test.ts (sig12 merged).
- New: src/lib/sig13/ (trust-band.ts, check.ts, check.server.ts, sig13.test.ts), scripts/sig13-suite.test.mjs,
  research/sig13/.

## 9. Ranked next-round list

1. **The first rows written under the rule** (G2): `step=trust-band` after the deploy, and e2e6's
   `step=write-counts&day=` for that session, against the expected answer above.
2. **The first Best buys grade** (12-31 run, G2): the 12-22 to 12-24 rows are graded as written; with `holdsMarked`,
   say whether any of them held a trust-band name (sig12: 12-24's pool 0).
3. **The unnamed flat near-$10 BUYs** (G4): a corpus of 300 or more such rows across sessions, read by name and
   filing type, before any price-only rule is proposed.
4. **The Every stock view's BUY on a trust-band listing** (G3, display only): show the same "not read" words there.

## Skipped as low value

- Changing the Screener's own verdicts for these listings: it would move the $1B+ scan's indicator record and the
  learn5 formula's pool, which the owner did not decide.
- A price-only filter for unnamed flat listings: no corpus, and it would remove ordinary companies.

## Checks

- See the hand-back report for the related-test batches, narrow-tsc and the personal-information grep.

## Changelog lines

- fix: Blank-check companies whose shares trade near the cash held in trust ($9.50 to $12.50) are no longer read as buys in Opportunities, Best buys and the wide forward record from the next written session, so those records stop grading a trust's interest as a signal; each record now lists the names it left out.
- data: Each Opportunities and Best buys record now keeps, at its write, how many blank-check listings it left out, and a new check shows who the rule removes on the newest session.
