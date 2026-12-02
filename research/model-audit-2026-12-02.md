# Model audit of 2026-12-02

Written by a ten-agent run: three audits of the outside readers against live questions, one of every on-screen number, one synthesis of all past results; four verifiers; one judge.

```
PULSE DESK MODEL AUDIT: FINAL JUDGEMENT (2026-12-01)

I edited nothing. To check the exact id strings and the write path, I read src/lib/outside/*.ts, src/lib/outside/types.ts, src/lib/outside-ledger.server.ts and migrations/0011_outside_marks.sql. Everything below comes from the four verified audits and the synthesis of past results.

One fact shapes every recommendation. The outside_marks table stores venue, id, source, day, at, event, outcome, chance, bid, ask and closes_at. It does not store the reader's `method`, `detail`, or the question's rules. So a filter that depends on how a chance was made has to run inside markOutside before the row is written. Rows already written can only be filtered by source id and by date.

======================================================================
1. WHAT WAS WRONG AND IS NOW FIXED (most serious first)
======================================================================
Faults that would have put false entries into the record or shown a false "market is wrong":

1. Stale quotes in the record. A question counted as "live" if the exchange returned any of its markets. Outcomes the live answer left out kept their stored bid and ask, which could be hours old, and marks were written with them. Fixed: each outcome now has a `fresh` flag, and markOutside skips outcomes that are not fresh.
2. A mark could be filed under the wrong outcome when two outcomes shared a label. Fixed: the label must match exactly one outcome.
3. Fed futures with no decision date. The reader used next month's contract and said 84 in 100 where 94.6 was right; this is the fault you found by hand. Fixed: no chance without a decision day. Dates written as "9th" or "8 to 9" are now read.
4. S&P "touch" questions (Cboe). One symmetric bell curve on the VIX was doubled for touches. It said 23 against the market's 9 for hitting 8,000 and 0.6 against 11 for falling to 6,200. Fixed: no chance on touch questions, and no chance for any level more than one typical move from the index.
5. Coin "touch" questions (Deribit). Biased in a set pattern: 5 to 8 points too high near the price and too low for big falls. Fixed: no chance on touch questions.
6. Coin questions closing within 12 hours (Deribit). Polymarket settles on Binance's dollar-coin price, about 0.25% away from Deribit's index. Near the price that put the reader 9 to 20 points off. Fixed: no chance with under 12 hours left, and none beyond 3 typical moves. The verifier raised the auditor's limit of 2 to 3, because the reads between 2 and 3 typical moves were accurate.
7. Same-day temperature questions (weather models). The ensemble ignored readings the station had already taken. It said 65% on a range Austin had already passed. Fixed: no chance on the station's own current day.
8. Temperature question took the wrong day. When the title had no date, the first date in the rules was used, which could be the report's issue date. Fixed: the date after "for" wins, and otherwise there is no match. The verifier fixed an over-tightening in the auditor's version.
9. CPI "by March / before June / any month" deadline questions. These were read as one month's figure. Fixed with a deadline guard (title only).
10. ESPN on spread and margin questions without "spread" in the title. A full-game win chance was put against a cover-the-spread question, a false edge of 15 to 26 points. Fixed: when the rules settle on a margin, total, half, period, regulation or first to score, the read is context only.
11. ESPN part-game markets (1H/1Q/2H moneylines, race to 10). These passed the title filter. Fixed: refused.
12. Yes/no markets elsewhere paired with one side of an "A vs B" or "A at B" question. A YES price could land on whichever team was listed first. Fixed in Manifold, PredictIt and Smarkets; the verifier added the "at" form.
13. PredictIt last-trade prices used as chances, even outside the current quote (Le Pen 51 against a 50/66 quote). Fixed: a last trade is context only.
14. Open gaps on the board showed the first triggering mark, possibly days old, even after the gap had closed. Fixed: the board now uses the latest mark, and only if it still triggers.
15. The record query cut off at 20,000 rows, oldest first, so the newest marks would have been dropped silently in about two weeks. Raised to 400,000 as a stopgap.
16. Misleading text on screen. The cheap-yes lean was shown as live, but it came from how the samples were chosen. The cheap-yes tally said "Passed." The Polymarket audit was cited on the Kalshi tab. Pairs set aside as not the same bet were counted in the gap tally and the gap log. The sell-trigger price on the action board did not match the holdings card. "No stop-and-target plan beat holding" was false in raw averages. The cut-winners 12-month arm was quoted as evidence when it gives no answer. "will" was counted as a word of likelihood in headlines. Typed-in "none passed" and "one time in four" claims. All fixed to read from the results files.
17. Smaller matching faults, all fixed. BLS showed the month-over-month change on 12-month questions. Wikipedia matched nationwide polls to one-state questions. Hacker News counted "alphabet" as Alphabet. A Canada headline was matched to US inflation. The weather day used daylight time in summer. Kalshi bracketed sub-titles were not read. A no-date ESPN game could match the week's rematch.

Arithmetic: every remaining chance was re-derived independently (15 market-implied, 83 other forecasters, 12 nowcast, 213 weather rows) and all agree. Every fault was in matching, timing or method, not in arithmetic.

Still open:
A. Nothing is committed or deployed. The live collector still runs the old code, so until deploy it writes stale-quote marks, Fed 84s, touch chances and the rest. This is the most serious open item.
B. Weather models ('open-meteo-ensemble') run 2 to 4°F cold on highs. The top range was 23 to 86 points above the price on all 7 live questions and missed in 5 of 7 cities on Dec 1. This is a known bias of the source, not a code bug, and it is not fixed.
C. ESPN's model ('espn-predictor') was 8 to 15 points from every market on 5 of 8 NFL games. family() merges it with espn-moneyline into one "espn" score.
D. Cboe "where it ends" chances still use a symmetric VIX bell curve. There is 1 live read and no calibration.
E. Smarkets accepts a buy/sell gap up to 15 points (smarkets.ts midChance, 1500). That is wider than the 5-point entry bar.
F. Ledger scoring: the "all sources" standard error counts one question as several blocks. Log loss counts every id in a family on the same bet. verdictOf can stay "filling in" forever when t is between 1 and 3. outsideRecord still loads every row into memory.
G. register.json says marks carry the "stored bid and ask". The code writes the live quote, and only for fresh outcomes. This needs a dated note.
H. Too strict but safe: Fed questions without a date, including Kalshi's "December 2026 meeting" (an FOMC calendar would restore them). BLS is blind on 12-month CPI because of the October 2025 gap. Polymarket temperature questions are declined by design (they settle on METAR readings). Titles with one content word don't match. "Los Angeles C" doesn't match the Clippers. The 12-hour floor may be too strict for Kalshi crypto, which settles on CF Benchmarks; this cannot be tested while Kalshi refuses this machine.
I. Kalshi was never called. Real Kalshi rules for games, weather and the Fed were seen only as synthetic copies.

======================================================================
2. WHAT TO KEEP OUT OF THE FORWARD RECORD
======================================================================
Implement this in markOutside (src/lib/outside-ledger.server.ts) inside `for (const read of reads)`, after the existing chance and chanceFor check and before the insert. Use `read.id` exactly as emitted, and `detail` and `question` as already built.

A. Excluded reader ids (never write):
- "manifold": play money with as few as 20 traders; favourites run about 2 points low (10 on the Iran question). Nothing is at stake behind the number.
- "espn-predictor": a rating model, not a price. It was 8 to 15 points from every market on 5 of 8 games, so it would flood the record with predictable losses.
- "open-meteo-ensemble": raw ensemble share, 2 to 4°F cold. Every mark would buy the colder range against the favourite. Re-admit only under a separately registered bias correction.
- any id starting with "cboe-" (cboe-vix, cboe-vix1d, cboe-vix9d and so on): a symmetric VIX bell curve leans toward too much movement, and there is no calibration.

B. Kept ids with conditions (backstops; the fixed readers already enforce most of these, but the filter guards against regressions):
- ids starting with "deribit-dvol-" (deribit-dvol-btc, deribit-dvol-eth):
  - skip if detail.closesAt is under 12 hours away;
  - skip if read.method contains "doubled" or the question is a touch question (title matches /\b(hit|reach|touch|dip|fall to|down to|up to)\b/i);
  - skip if read.method is missing.
  Reason: the Binance vs Deribit gap near close, and the bias of the doubled bell curve.
- "fed-futures": write only when read.method contains the decision-date formula ("removed the N days before the decision", or the reader's equivalent wording). Skip any method that says it took a contract's price as the rate after the meeting. Reason: the 84-for-95 fault.
- "predictit": write only if read.method is present (the quote middle, at most 10 cents wide). Reason: last trades are stale.
- "smarkets": the read carries no spread. Either lower midChance's limit from 1500 to 1000 in smarkets.ts (a reader change, not a rule change), or skip smarkets until that is done. Reason: the middle of a 15-point gap is uncertain by more than the 5-point bar.
- "espn-moneyline": write only for full-game winner questions. Skip if `${detail.title} ${detail.rules}` matches /spread|handicap|margin|by more than|total|over\/under|combined|half|quarter|period|1H|2H|1Q|2Q|3Q|4Q|regulation|race to|first to score/i. Also skip if the game has started. The reader returns nothing after kickoff today, but Kalshi game questions stay open for days, so the filter should also skip when the reader's asOf or the ESPN game start is earlier than the mark time.
- "cleveland-nowcast": keep. When the results are read, score its several chances on one question as one block.

C. Question shapes to skip for every reader:
1. Any outcome that is not fresh, or whose label matches more than one outcome. Already implemented.
2. Quotes that are not two-sided or are wider than 10 cents. This is already the registered entry rule; keep it.
3. A chanceFor that names the second side of a two-named-sides bet. Keep dropping these rather than guessing.
4. Single-outcome "A vs B" or "A at B" questions answered from a yes/no market elsewhere (manifold, predictit, smarkets). The readers now refuse these; the filter is a backstop.
5. Rules that settle on a margin or spread, a total, part of a game, regulation time, or first to score. Applies to every sports reader.
6. Deadline questions ("by <month>", "before", "any month", "at any point") for cleveland-nowcast and bls. Also check the rules, not only the title.

D. Rows already written: drop every outside_marks row with `at` earlier than the deploy time of these fixes. The table has no method column, so the bad rows cannot be told apart from the good ones. If the deploy time cannot be pinned, drop all rows with day <= the deploy day.

Does this change the registered test? Yes. It narrows which marks are written; it does not change entryFor, feeAt, resultOf, tally or verdictOf. That is allowed only if it is recorded as a dated amendment before any mark has settled. The record has no settled rows yet, so the window is open, but only until the first included question settles. Questions close as soon as 1 hour after a mark, so record the amendment the same day as the deploy.

Draft amendment for research/register.json, entry 2026-12-02-outside-forward (the owner adds it; I did not edit the register):

"Amendment 1, dated <deploy date>, made before any outside mark settled. Reason: an audit of all sixteen readers against 1,256 live and 77 synthetic questions found faults in matching, timing and method that would write marks measuring a reader fault rather than the source. Changes: (1) Data: marks carry the exchange's live best bid and ask at the moment of reading, written only for outcomes the live answer included and only when the reader's outcome label matches exactly one outcome. This replaces 'stored bid and ask'. (2) Marks are not written for the sources manifold, espn-predictor, open-meteo-ensemble or any cboe-*. They are not written for deribit-dvol-* within 12 hours of close, on touch questions, or with no method. They are not written for fed-futures unless the decision-date method was used, for predictit without a quote-middle method, for espn-moneyline on anything but a full-game winner before kickoff, or for questions whose rules settle on a margin, total, part of a game, regulation time or first to score. (3) Every mark written before <deploy timestamp> is excluded from scoring, because the old code could write stale quotes and faulty chances. (4) espn-moneyline is scored as its own family. The 'all sources' tally counts one block per question, not per question and source. The entry rule, fee, scoring and verdict thresholds are unchanged. No mark had settled when this amendment was made."

Optional second amendment, decided now while it is still clean: a stopping rule for verdictOf, for example "at 300 blocks, a t below 3 is reported as NOTHING FOUND AT THIS SIZE". Without one, the verdict can stay "filling in" indefinitely.

======================================================================
3. THE MODEL CARD (one page)
======================================================================
A. The stated prediction (every Kalshi or Polymarket question)
- What it is: the exchange's own price (the live middle of bid and ask, or the last trade).
- Accuracy, Polymarket a day before close: Brier 0.12 and log loss 0.36 on 7,081 settled bets (Dec 2025 to Jun 2026). Brier 0.16 to 0.20 on 992 high-volume 2026 bets.
- Calibration is close in the middle; the ends are mixed from sample to sample.
- Five registered corrections all failed to beat the price: stretch, shrink, banded, by category (worse, t −3.6 / −2.6), and dividing a field by its sum. So the price is shown as it is.
- Unknown: Kalshi calibration in general (3 bets read before the 429; one day; one month of weather where the crowd scored Brier 0.095), and anything more than a day ahead.

B. "What outside sources say" (16 readers)
- What it is: each reader's chance for one named outcome, or context with no chance.
- Agreement with the exchange on live questions after the fixes (gap = reader minus price, in points):
  - Deribit "price at a set time" coin questions: 90 reads, average miss 1.5, none 5 or more.
  - Fed futures (dated): 3 reads, average miss 0.85.
  - ESPN bookmaker line: 23 reads, average miss 0.7.
  - PredictIt middle: 9 reads, average miss 2.0.
  - Smarkets: 6 reads, average miss 2.0.
  - Manifold: 12 reads, average miss 2.2, and runs low on favourites.
  - Cleveland Fed nowcast (CPI and PCE): 24 reads, average miss 8.9. This is a real disagreement: the nowcast sits about 0.1 point above the market, and its recent misses ran low.
  - ESPN model: 8 reads, average miss 8.6.
  - Weather ensemble: about +53 on the top range, a known cold bias.
- Close agreement shows the matching and arithmetic are right. It says nothing about whether the source beats the price.
- Measured against outcomes: only the weather model (Brier 0.115 to 0.153 against the crowd's 0.095) and the NFL props model (0.153 against 0.145). Both were worse than the crowd.
- Unknown: whether any reader is more accurate than the price. The forward record (below) and the 36,687 settled Kalshi outcomes on disk are the two ways to find out.

C. "Who to pick" / "Where the market may be wrong"
- What it is: an outside chance at least 5 points better than the asking price after fees.
- Accuracy: none measured. The forward record has no settled rows.
- Known cost: on Kalshi, buying the likelier side at the ask lost about 9 cents per $1 (one day, t −4.3).
- Power: at 100 questions, a real 5-point edge would be declared usable about 2% of the time, and NOTHING FOUND about half the time. Every line on this board is an untested claim until the record fills. Read it as "a source disagrees", not "a bet".

D. Cross-exchange "provably wrong" pairs
- What it is: arithmetic, not a forecast.
- Known faults: the rules-date reader takes the last date; the ladder fee ignores the series multiplier.
- Earlier tally: 35 of 59 pairs paid after fees; one beat T-bills, by $0.20.

E. Stock side (ten-month rule on nine funds, holdings tracker)
- US 1927-2025: its smaller falls could not be told apart from simply holding less stock (t 1.63 / 1.84).
- Funds 2008-2026: 5.3% a year against 6.4% for holding.
- Selling at +20% did worse than a random sale (confirmed).
- Faded or failed: turn of month, low variance, pullback, the daily 200-day check, the 10% stop, trend age.
- Too few to tell: deep break and vol share.
- No chance of a flip is shown, because its calibration failed.
- No stock-picking signal is usable.
- Unknown: sell rules for single stocks, and bond, gold and commodity funds.

======================================================================
4. HINTS, NOT FINDINGS (five worth a clean test)
======================================================================
Luck baseline: about 600 of the roughly 1,390 figures examined could be pure noise. Luck alone would put about 28 above |t| 2, 7 above 2.5 and 1 or 2 above 3. Only a family that keeps its sign across separate samples counts as a hint.

1. The weather ensemble's cold bias can be corrected per station. This touches every Kalshi temperature question.
   - Test: rebuild each station's past ensemble high, from forecasts archived at the time, for the KXHIGH outcomes in data/cache/accuracy-kalshi.json (17,464 outcomes, 7 cities, never scored). Fit a model-minus-report offset on 2021-2024 and score calibration on 2025-2026.
   - Odds: the bias is real, about 0.9. The corrected model beats the crowd, about 0.05.
   - Luck: not a luck question. The direction was the same at every station checked.
2. Cheap "yes" on Polymarket comes true more often than its price.
   - Test: Polymarket markets ending 2025-01-01 to 2025-12-19 (never read), same filters as the cheap-yes test, a 3-SE bar, power stated in advance.
   - Odds: 0.2. It was looked at four times and the largest sample pointed the other way.
   - Luck: with 4 looks, at least one at t > 2 happens by luck about 1 time in 5.
3. Polymarket near-certain bets (90-100) fail more often than priced.
   - Test: the 824 never-scored cases in polymarket-cheap.json (Jun-Aug 2026), band 0.9-1.0. Use 2025 markets if that is too few.
   - Odds: 0.15.
   - Luck: about 100 band and category z's were examined, so about 5 above 2 are expected.
4. The flip-chance formula over-forecasts flips.
   - Test: Yahoo N225, FTSE, GDAXI and HSI daily (unused). Same formula, Spiegelhalter z, and mean forecast minus observed, by half.
   - Odds: 0.55. The same sign showed in 4 of 4 halves; by luck that happens about 1 time in 8.
   - Payoff if it holds: a flip chance could be shown again, after recalibration.
5. The out-state swing is higher (missed only in the funds' first half).
   - Test: the same world indices, same comparison.
   - Odds: 0.9. It was underpowered, not contrary; this is close to settled and would back the stock card's "caution" wording.
   - Luck: low, because the industries gave t 6.55 / 11.58.

======================================================================
5. WHAT TO DO NEXT, RANKED
======================================================================
1. Deploy the fixes today, plus the markOutside filter from section 2, and record Amendment 1 before any mark settles.
   - Why first: every mark written until then may be poisoned, and the amendment is clean only before the first settlement.
   - Touches: every forward mark and every board line.
   - Effort: low. Run the reader tests and tsc first, then commit, push and deploy (not done here because of this run's limits).
2. Add columns to outside_marks for method, the reader's asOf and the question's rules length or hash. This is a forward-collection step.
   - Why: today no written mark can be audited for how its chance was made, so every future fault forces a drop by date.
   - Effort: low (one migration and one insert line).
3. Score the readers against data/cache/accuracy-kalshi.json, with no Kalshi request.
   - Order: cleveland-nowcast on 292 CPI outcomes (its archived nowcasts), fed-futures on the Fed series (archived ZQ prices), deribit and cboe on the INXU and financial series (cached VIX CSVs and Coinbase daily), and the weather ensemble on KXHIGH (hint 1).
   - Why: it is the only way to learn whether a reader is calibrated before the forward record fills, and the record will take months at its power.
   - Effort: medium to high (rebuilding inputs as of each date). Register each test first.
4. Fix the ledger's scoring.
   - Split espn-moneyline from espn-predictor in family().
   - Count one block per question in "all sources".
   - Dedupe log loss per family per bet.
   - Compute entries and the latest marks in SQL instead of loading 400,000 rows.
   - Add the stopping rule as a dated amendment.
   - Why: without these the verdicts will overstate certainty, and the read will silently drop rows again.
   - Effort: medium.
5. Add a checked FOMC calendar (2026 to early 2027 dates as published) to fed-futures, and lower Smarkets' gap limit to 10 points.
   - Why: restores accurate Fed chances on Kalshi-style questions with no date (the Fed reader matched within about 1 point when dated), and removes loose Smarkets middles.
   - Effort: low.
6. Forward collection where history is spent.
   - Keep the Becker Kalshi archive download going and register kalshi-longshot-fills before reading it.
   - Start a daily snapshot of Kalshi and Polymarket prices more than a day before close, once Kalshi answers again, so forecasts made earlier than a day ahead can be calibrated.
   - Why: Kalshi calibration and longer horizons are the biggest unknowns on the card.
   - Effort: low per day, slow to pay off.

Files referred to: /Users/campbellaabbott/Documents/GitHub/pulse-desk/src/lib/outside-ledger.server.ts (markOutside around lines 48-60, family() at line 67), /Users/campbellaabbott/Documents/GitHub/pulse-desk/src/lib/outside/smarkets.ts (midChance, limit 1500), /Users/campbellaabbott/Documents/GitHub/pulse-desk/migrations/0011_outside_marks.sql (no method column), /Users/campbellaabbott/Documents/GitHub/pulse-desk/research/register.json (amendment target), /Users/campbellaabbott/Documents/GitHub/pulse-desk/data/cache/accuracy-kalshi.json.
```
