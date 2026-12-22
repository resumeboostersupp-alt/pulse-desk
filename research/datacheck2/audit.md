# datacheck2: the standing check's open items, cause by cause

Owner 2026-12-22: "make sure all of our data doesn't have any bugs and is showing in real time and all tables and charts
are correct". Base: refs/remotes/origin/main 3a1b0ad8. Reads (read-only, in the database window, copies outside the
repo): 22:00Z and 22:30Z `/api/collect?only=datacheck` (formulas, prices, dividends, bets, pairs), `only=audit1&family=`
dividends|prices|formulas `&n=50`, `only=pipeline7&step=splits` (dry run), per-symbol reads of 318 of the 436 splits
Marketstack lists and Yahoo does not, and the bar-spike read of 12 pack bars each. No page was opened, no outside host
asked, nothing written to live data. Failing-first output for each fix: research/datacheck2/failing-first.log.

Two register amendments, in their own first commit, before any code: 2026-12-22-datacheck2-one-basis-one-payment
(items 1 and 2) and 2026-12-22-datacheck2-pair-keys-once (item 4). No pass rule, draw or verdict changes.

## 1. f-scan-returns: 15 of 29,588 scan rows (red)

- **Cause.** The nightly scan (ledger.server.ts collectScreen, about 21:40Z) measured ret5, ret20, z and the 63-session
  flags from Yahoo's chart as it came. The chart lacks two share changes the long store holds: CBSH's 5% stock dividend
  of 2026-12-01 (price_adjustments 0.952) and EMBJ's 4-for-1 of 2026-11-16 (closes_daily already on the new basis). The
  06:33Z remeasure (pipeline7 rule 4) measures from closes_daily × adj_factor and put the rows right. Each evening the
  scan rewrote its ten newest rows wrong again, so the figure flipped twice a day.
- **Reached.** 15 rows. CBSH 10 (12-09 to 12-22), e.g. 12-09 ret20 shown -14.4%, right -10.2%; 12-22 -16.7%, right
  -12.6%. EMBJ 5 (12-09 to 12-15): -75.4% shown, right -1.6%. On screen: the Screener's 20-session move, the z-score and
  the 63-session high/low flags of both stocks, wrong from the evening scan until the next morning.
- **Fix.** src/lib/datacheck2/scan-basis.ts onStoreBasis: before measuring, a chart close the store holds at the same raw
  close (within 0.5%) is multiplied by that day's adj_factor. A chart close that already equals stored close × factor, or a
  day the store lacks, is used as it is. The stored close is still the close as read. This is the remeasure's basis, so
  the two now write the same figures.
- **Test.** src/lib/datacheck2/scan-basis.test.ts (5). On main's rule CBSH and EMBJ fail (-14.4% and -75.0%).
- **After deploy.** The standing check should read `formulas:f-scan-returns 0` after the first scan and then the first
  remeasure. There is no route to run. The next scan writes the rows by the new rule.
- **Not verified.** I did not read EMBJ's pre-split closes_daily rows themselves, only the check's figures.

## 2. ms-div-near-duplicate: 496

- **Cause.** Marketstack lists one payment on two ex-days a session apart, with the same amount: BMW.XETRA 1.9 on
  2021-05-13 and 05-14, AMGN 1.76 on 2021-02-11 and 02-12, JKHY 0.55 on 2024-05-24 and 05-28. Before T+1 the record day
  was the session after the ex-day, so the later row is the record day listed again. Yields do not use Marketstack
  (they use Yahoo), but five readers did. They took both rows: the Dividends drawer's payment list, the catalyst
  calendar's ex-dividend days, the nightly dividend comparison (reconcile dividendKind), the accuracy truth table and
  the missing-payments list.
- **Fix.** Migration 0350 adds the view marketstack_dividends_once. Every row stays, and a later copy carries
  `repeat_of`, the ex-day of the copy that is kept (same listing, amount within 0.1%, ex-days at most 4 days apart, the
  earlier kept). All five readers take `repeat_of is null`. The ms-explorer research view stays raw. The check now counts
  only pairs that both pass the view.
- **Test.** src/lib/datacheck2/dividends.test.ts (PGlite, all migrations). On main the drawer loader returned both BMW
  rows and the check counted 2; on the branch it returns 1 and counts 0. A weekly payer's equal payments a week apart
  stay two payments.
- **After deploy.** `dividends:ms-div-near-duplicate 0`. Read-only check:
  `curl -sS -H "Authorization: Bearer $(cat ~/.config/pulse-desk/cron-secret)" "https://pulse-desk-kappa-two.vercel.app/api/collect?only=datacheck&checks=dividends"`.
- **Not verified.** Whether any of the 496 is in fact two payments. Same amount, at most 4 days apart, is the
  rule. Equal monthly or weekly payments are at least 7 days apart.

## 3. div-event-yield 113, marks-impossible 18, ms-div-dates 7

- **div-event-yield (one payment over 25% of its close).** Read all 50 examples. Most are real specials: AD 23 on
  2025-08-20 (a special after a sale), NLOP's three liquidation payments in 2026, AIV's 2025-26 sale proceeds, QXO's
  2024 special, KEN, DOYU and HUYA specials. Some are a spin-off or merger value stored as cash, e.g. BKR 17.5 in 2017,
  CCEP 14.5 in 2016, KDP 103.75 in 2018 (4.3 times its close), DXC 9.08, LDOS 13.64. One is a repeat: KEN 12.35 on
  2018-03-07 and 03-08. A few are clearly wrong rows: NORD 90 against a 15 close, CBIO 143 against 55, AVZO 27.8 against
  5.30, AACG 6 against 2.17. The check now gives each row a cause from Marketstack: 'not US dollars', 'Marketstack lists
  the same payment (a real special)', 'Marketstack lists another amount', 'Marketstack lists no payment within 10 days'
  or 'no second source'.
- **What the yield does with them.** The Dividends tab already marks a trailing yield of 25% or more "check the figure"
  (TRAP_EXTREME), sorts it last, and Undervalued drops it. So no such row shows as a plain high yield.
  - I did **not** change the trailing-yield formula to leave the errors out. dividend_marks is read by registered tests,
    so that change needs its own amendment and a rule for which second-source verdict counts as an error.
  - Proposed rule: leave out a payment over 25% of its close when Marketstack lists no payment within 10 days or another
    amount, and say "one payment left out: no second source lists it". Whether to do it is the integrator's call.
- **marks-impossible 18 (a yield of 50% or more on this month's mark).** These are the same rows seen from the marks:
  - Sale proceeds and specials counted as yearly yield: AD (62% on the 23 special), NLOP, AIV, AIOK.
  - Price far below the payment: PARA (590 times its close), GMEX (16,016 times), ABR at a 0.625 close.
  - A fund paying out capital: OXLC.
  All 18 show "check the figure" and are not ranked. The fix is the formula rule above.
- **ms-div-dates 7 ('declared after ex-day').** LU, CPLB and five Bank of Montreal ETFs on 2022-08-01, declared 08-03.
  Marketstack's declared day is a correction or re-announcement date. No reader uses declared_day for a figure on
  screen, so I made no change: low value.

## 4. pairs:periods-differ, 17 of 316, should fall to 0

- **22:30Z read.** periods-differ is 0, but the pair count fell from 316 to 121, so the 0 is partly lost pairs.
- **Cause.** datacheck1 added the covered year to the pair key (' | y<year>'). A row gets the new key only when it is
  read again. Kalshi's rows come round within a lap. Polymarket re-reads only its 600 most traded events each half hour,
  so a quiet Polymarket question keeps its old key and loses its Kalshi partner. On screen, the cross-exchange pair, its
  gap and the best-bet lock-in are missing for those questions.
- **Fix.** `GET /api/collect?only=pipeline7&step=rekey-pairs` (src/lib/datacheck2/rekey.server.ts; read-only unless
  `apply=1`, which is the integrator's write). It gives each open Kalshi or Polymarket row still on an old key the key
  the reader would write now, built from the row's own stored event and close: `periodYear(event, closes_at)`. It writes
  match_key only, only on open rows, and only where the row still holds the key it read.
- **Test.** src/lib/datacheck2/rekey.test.ts on datacheck1's 50 hand-checked pairs: the re-keyed old key equals the
  reader's new key on both exchanges, 50 of 50. With Kalshi on new keys and Polymarket on old ones the 50 make 0 pairs
  (main, until each row is read again). Re-keyed they make 46, and none of the four that span different years.
- **Dry run should print.** `oldKeys.polymarket` in the thousands, `oldKeys.kalshi` near 0, `rekeyed.polymarket` close
  to `oldKeys.polymarket` (a row whose words and close name no year keeps its key), `pairs.now` about 121 and
  `pairs.after` about 316 less the 17 different-year pairs, `wrote 0`.
- **After an apply.** pairs about 300, `pairs:periods-differ 0`.
- **Not verified.** The live count of old keys. I made no read of this route; it was built after the window.

## 5. Prices standing items

All of these are known, with a cause. Only one check changed.

- **closes-step-no-cause 16 (22:30Z).**
  - 9 are new levels that held: ABVX +586% on 2025-07-23 (trial data), KRSA, QURE, DMRA ×2, MFP, MLTX, REPL, VOR.
  - 5 came back within a few sessions: ASST, BMNR, BULL, MAAS, RGC 2025-03.
  - 2 have a split Marketstack lists: JBIO, and RGC 2025-06.
  - **Fix.** A step that Marketstack's as-traded closes show for the same two sessions, within 2% in logs, is now left
    out as a real move.
  - **Test.** In dividends.test.ts: on main, ABVX and KRSA both count; on the branch only KRSA does.
  - **After deploy.** The count should fall by the real moves Marketstack holds. Old steps where Marketstack holds no
    closes stay listed.
  - **Not verified.** Which of the 16 Marketstack holds; I read no marketstack_eod rows for them.
- **closes-gaps 1.** SENEB holds 58 of 62 sessions. Yahoo returns no bars for 4 sessions of the class B share. No store
  has them, and we do not fill them in.
- **closes-vs-screen 4 and screen-ret1 4.** MGRT 12-03/04 and AIIR 11-30/12-01: two copies of one day 2 to 3% apart
  (scan 132.2 against 135.8). pipeline8 found this before. There is no third store to settle it, and formulas2 already
  shows no move when two copies disagree and are unsettled.
- **points-step 1.** TON-USD 2026-12-02 20:02Z at 0.00147 then 0.93: one bad crypto tick from the source. The next point
  is right, and the chart's step guard skips it.

## 6. best-leg-fee

- **22:30Z.** 0 of 90 (4 before polish1), so it is fixed.
- **KXETHY's stored fee type.** Not read. No read-only route serves kv kalshi-series-fees and the 22:30Z examples were
  empty, so its row was not among the legs. polish1's reading stands: a fee of 0 means Kalshi published that series as
  fee-free. **Left:** one read of kv kalshi-series-fees (integrator).

## 7. prev-close: GLTR and MECPF

- **What is stored.** universe_names held MECPF's previous close at 0.007 at 22:01Z, so the 15:30Z prev-undo stayed.
- **Where the "stored" figures come from.** 0.154 and 15.423 are the universe_bars pack. When closes_daily lacks the
  stock, the prev-repair judge reads the pack.
  - GLTR's pack reads about 15 on every day from 12-07 to 12-22, 10 times below the row's 151.7. The row's price_day has
    stayed at 12-18, which looks like the stepGuard holding a >3x change.
  - MECPF's pack is 0.005 to 0.007 up to 12-11, then 0.112 to 0.167 from 12-14. The row's 0.005 on 12-18 is 22 times
    below the pack.
- **What rewrites it.** Nothing. judgePrev's step limit classifies both as "apart" and never writes them.
- **Change.** No code change: the guard is right to refuse.
- **Not verified.** Whether GLTR's 10x is a real 10-for-1 on Yahoo's side, or MECPF's 20x a reverse split. Neither is
  in Marketstack's split list as read. **Left:** the split census below covers MECPF-like cases once deployed.

## 8. Splits Marketstack lists that Yahoo does not (436)

- **Cause of the label.** Of 1,498 Marketstack splits, 1,005 are confirmed and 456 are not recorded. 436 of those were
  labelled "not in Yahoo's split list (spin-off)". But Yahoo's split list is read only with a dividend payer's profile.
  - Of the 318 of the 436 I read, 221 have no dividend_profiles row at all. Taken over all 436, that is 348 with no Yahoo
    list stored; 317 of those are reverse splits.
  - A spin-off has a ratio near 1, so 371 reverse splits (ratio < 1) cannot be spin-offs.
  - **Fix.** splits.ts now says "no Yahoo split list stored for the stock" when none is stored.
  - **Test.** split-census.test.ts and the pipeline7 tests.
- **Measured sample (from this Mac's reads).** Only 19 of the 436 had the site's own closes on both sides of the day in
  what I read:
  - 13 no step: no jump in the site's closes, so Yahoo's series is already on the new basis, or no split happened. These
    show no false move.
  - 1 shown as a move: ZYN's 1-for-12 of 12-18, read as an 11.4x jump that holds (0.222 to 2.54).
  - 5 unclear: the split day is in the future (BDRX 2027-01-06, IQ, JZ, RWT, YOUL).
  This is not the ≥300 corpus. The rest are older than the 12 pack bars or have no closes stored.
- **The ≥300 measurement.** `GET /api/collect?only=pipeline7&step=split-census&n=300` (read-only). It draws a fixed 300
  by hash, judges each from the stock's own closes (closes_daily × adj, else the pack) and Marketstack's as-traded
  closes, and prints byLabel, reverseSplits.byLabel, withNoYahooList, and wouldRecord (the shown-as-move rows).
  - It should print `sampled 300` and `unlisted 436`. From the 19 above I expect a large no-step share, a few percent
    shown-as-move, and unclear for future and pre-pack days.
- **What an unrecorded real split does on screen** (the ZYN case):
  - The 1-day, 5-day and 20-session moves read about +1,040%.
  - The 52-week range and the 63-session high flag take the post-split price as a new high.
  - The ratings' momentum and surge inputs fire on it.
  - On Every stock, the price stepGuard holds the shown price at the pre-split level until the step is confirmed, so the
    price goes stale, as with GLTR.
  A no-step split does none of this.
- **Proposed rule.** Record the split (price_adjustments) only when the stock's own closes show a jump of the split's
  size that holds for 5 sessions (shown-as-move). Record nothing when there is no step, and wait when it is unclear.
  pipeline7 splits would apply it; the census's wouldRecord list is the live dry run of this rule. I have not wired
  this rule into the nightly repair. **Left:** it should follow the census's numbers.

## Changelog lines

- fix: The Screener's 20-session move, z-score and 63-session flags no longer flip each evening for a stock with a stock dividend or split that Yahoo's chart lacks (CBSH, EMBJ).
- fix: A dividend Marketstack lists on two ex-days a session apart is counted once in the Dividends drawer, the ex-dividend calendar and the dividend checks.
- data: A payment over a quarter of its share price now says whether a second source lists it, so a real special can be told from a wrong row.
- fix: A quiet Polymarket question gets its Kalshi pair back once its stored key is brought up to date (a repair, run by hand).
- data: A split no Yahoo list is stored for is no longer called a spin-off; a read-only census measures how many are real.
- data: A price jump that Marketstack's own closes show too is no longer listed as an unexplained step.

## Skipped as low value

- ms-div-dates 7: no figure on screen uses declared_day.
- The trailing-yield formula change for wrong payments: it needs its own amendment, so I proposed it and did not build it.
- The no-as-of tables datacheck1 listed: that work is the integrator's or uiux3's.
- Reading KXETHY's fee kv row: there is no read-only route for it.

## Not verified, left

- No route of this branch has run live: split-census, rekey-pairs, the view and the scan rule wait for deploy.
- Every test ran on this Mac, normally and under clock-ahead (see the report).
