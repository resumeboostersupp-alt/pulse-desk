# audit30: independent recheck of 2026-12-28's releases (r1228h to r1228no), and what a visitor now reads

## 0. Did CI test the commit that went live?

Asked because the local pre-release script tested one fixed worktree, even for a release built in another. Each run was read once with `gh run view` and its `headSha` compared with the commit recorded as live.

| Release | CI run | Commit tested = commit recorded live | Result | Jobs |
|---|---|---|---|---|
| r1228h | 52240340184 | bb8cb3e8, same | success | 11 of 11 |
| r1228i | 52246620836 | cbeb1fa0, same | success | 11 of 11 |
| r1228j | 52253797226 | c6fb4a3a, same | success | 11 of 11 |
| r1228k | 52258293354 | d6bb64cf, same | success | 11 of 11 |
| r1228l | 52263213180 | 70497338, same | success | 11 of 11 |
| r1228m | 52267322156 | 242de1f1, same | success | 11 of 11 |
| r1228no | 52273109082 | c0520707, same | success | 11 of 11 |

All seven were first attempts, ended before the release was recorded as live, and are commits on `main`. So the local fault let no untested code out in these seven releases. The full 40-letter commit was compared. Which commit was live comes from the release log, whose "live" line is written only when the site's own version address answers with that commit's first eight letters. This audit did not ask the site for it again.

## 1. Set-aside revenue (sig19)

Read at 12:30Z from the stored copies, as the stock pages read them, with this round's own code. The rules for judging were written before any figure was read. The site counts 173 companies set aside; 164 could be judged here (one row a company, only names in the Every stock list).

| What was found | Companies |
|---|---|
| Right to hide: only a part of sales, or broken quarters | 130 |
| Another measure, not wrong: sales before or after interest cost, or with gains on contracts | 20 |
| Newest quarter looks right and Nasdaq's looks wrong, but our own twelve months are off (below) | 7 |
| A true figure hidden | 4 |
| Not clear without the filing | 3 |

- By reason: second source 78, cash 53, profit 33. The cash and profit checks were right in all but one of their 86 companies, a landowner that takes in cash by selling sites. 60 of the 86 have no second source, so they were judged from the filed figures alone.
- The "another measure" row was split off after reading: the written rules had it only for a lender filed above Nasdaq. Six large banks are the other way round.
- The false hits come from comparing one quarter only.

**Misses.** 60 companies not set aside tripped one of the written tests. Most are true (one-off gains, coin holdings, royalty and drug companies). At least eight are small banks showing fees only. They pass because the checks ask for every quarter or every year, and one weak period lets the company through.

The twelve-month fault found while reading these copies has its own patch and audit: `audit-s.md`.

## 2. The 2026-12-28 close

**What was captured.** One Actions run (52376958435) read 13 pages as a visitor's browser does, every half hour from 20:30Z to 23:30Z, then the site's stored closes. All 91 page reads and 14 check reads came back. The live release was d461a9f8 throughout. The moments between two reads were not seen; the new answer was stored at 22:06Z, between the reads of 22:00Z and 22:30Z.

**The BUY list, worked out again with separate code from the closes the site stores:**

| | Site | This round |
|---|---|---|
| SPY | 738.58, 0.16% above its 200-day average | 0.16% above |
| Stock BUYs | 47 | the same 47 |
| Stocks an uptrend alone would have listed, left out | 512 | 512 |
| First reason given for leaving one out | | 512 of 512 hold; 511 are also the first in my own order, and one is the second share class of a company already listed, by the rule |

29 of the 41 BUYs of 2026-12-24 are still on the list.

**The pages.** On the eight that name a stock's word, every word read agrees with that list at every reading.

| Read at | What the pages said |
|---|---|
| 20:30Z to 21:30Z | the 2026-12-24 answer, 41 BUYs |
| 22:00Z | the 2026-12-24 answer, with that date beside the word or over the list, and "still being checked"; four stocks that already failed read NOT A BUY, as the page says they will |
| 22:30Z to 23:30Z | the 2026-12-28 answer, 47 BUYs |

- **No BUY list went blank.** No page failed to load, and none showed a bare NaN or undefined.
- **Still wrong: the Screener's top line.** At 21:30Z and 22:00Z it read "0 priced at the 2026-12-28 close, 0 measured, 0 with a BUY / NOT A BUY reading", above a full list of 41 BUYs. By 22:30Z it read 11,088. The new close is named before any price for it is counted. It should keep the finished close until the new one has prices. Not fixed here.
- **SPY is close to its line.** A close at or below its 200-day average empties the list. The pages say so, and that would be the rule working, not a fault.
- **Limits.** The closes and the usual daily trading are the site's own stored figures, so this checks the rule and the pages, not the prices. Undervalued was read for its first 100 rows. Single stock pages and phone widths were not read.

## 3. After-fee figures (bp13)

Rows written since the deploy, to 17:00Z on 2026-12-28. Fee, cost and flag were worked out again from the stored bid and ask with this round's own code.

| Rows | Checked | Flagged | Different from mine |
|---|---|---|---|
| Props, two writes | 8 | 4 | 0 |
| Weather, first write | 42 | 14 | 0 |
| Weather, other cities and lows | 54 | 8 | 0 |
| Weather, morning of the day (algo9) | 36 | 11 | 0 |

No quote was over 30 minutes old. A flag says a bet would have paid 2 cents or more after the fee by our own chance less 5 points. It is not evidence that it does.

## 4. New shadows

| Version | First rows | What was worked out again | Result |
|---|---|---|---|
| wx-width-v1 | 42 Weather, 15:38Z | chance from the stored centre and spread | same to 0.0001 |
| wx-models-v1 | the same 42 | chance from its centre; its shift is inside the limit | same |
| wx-joint-v1 | the same 42 | chance; its widening is 1.2 times wx-width's for highs and 1.0 for the low, as the two entries' figures imply | same |
| wx-morning-v1 | 36, six stations | chance; spread is 0.93 of the day-before spread; six ranges add to 1; written in the hour the entry names | same |
| props-shape-v1, line only | 8 Props | its line against the site's own line, solved from the rows | same figures as registered |
| props-shape-v1, the shape | 8 Props | **not worked out again**: the row does not keep the player's games | not verified |
| props-rungs-v1 | 4 Props | at most 8 rungs, chances never rise with the rung, the row's own rung among them | holds |
| own-fees-v1 | 140 | section 3 | same |

- **Nothing from the future:** 709 stored input times on these rows; none is after its row was written. Where the inputs are averages over past days, the row keeps only the result, so those averages are not checked here.
- **Version names** match their entries on every row. No row was written twice.
- **Counts only:** every look asked about says it is closed until its date. No outcome was read.
- **Silent, already with algo14:** the bulletin side reading of the morning rows, 36 of 36 ("no median for the day").
- **A trap for later readers:** on a wx-morning row the column `quoted` holds our own chance. The market's price is in `bid`, `ask` and `crowd`. Its own judge reads those. Code that takes `quoted` for the price, as on other Weather rows, would compare us with ourselves.
- **Old, seen in passing:** rows on the weekly gas price keep the exchange's title for one level beside another ("Will average gas prices be above $3.5400?" on the 3.34 contract). Grading follows the contract name. "What changed" on Today already repairs the title; the other surfaces were not checked.

## 5. Wording

Read in the source of r1228w, not in a browser.

**One thing, two names.** The badge of a stock BUY reads LEANS UP, because the site keeps the word BUY for a rule whose live record has passed. The sentences around it say BUY: the line on SPY and the close, the rule and record notes, "The 41 stock BUYs have moved like...", the column notes "BUY or NOT A BUY", the "Buys only" button, and the changelog, which uses both. It is one thing. **Proposed name: LEANS UP**, everywhere a stock's unproven answer is meant, because it is the word that does not claim proof. "NOT A BUY" would then need a partner word, so this is a decision for the owner. Nothing was changed about it.

**Reworded in audit30-b** (words only; the tests that pin them follow):

| Where | Was | Now |
|---|---|---|
| Stock lists, while a close is checked | "it keeps its 2026-12-24 word" | "each stock shows its answer from the 2026-12-24 close" |
| Stock lists, SPY line | "at or below it no stock is a BUY" | "When SPY closes at or below that average, no stock is a BUY" |
| Past figures | "how sure this is was not worked out" | "we have not worked out how sure this is" |
| BUY note | "trailed SPY by 6.8 points" | "trailed SPY by 6.8 points on average" |
| BUY list | "(any 41 easily traded stocks: usually about 4)" | "(any 41 easily traded stocks usually move like about 4)" |
| Revenue comparison | "only part of its sales" | "a revenue figure we set aside because it may be wrong or only part of its sales" |
| Weekly progress | "a t past the 5% point for that many days (2.8 on 5 days, 2.4 on 7)" | "only when chance alone would give a gap that clear less than 1 time in 20" |
| SEC pause | three clauses, the end date last | the end date first |
| Bets board with no BUY | "no price we hold leaves a gap after fees that our written rule accepts" | "no price clears our rule after fees" |

**Listed, not changed.** The note under a stock BUY runs to five or six sentences; its rule and record could sit behind a tap. "t 1.3" beside a past figure means nothing to a first-time visitor. "Sales not read in full" on the key figures does not cover every reason a figure is set aside.

## 6. Looking back over audit21 to audit30

Read from the nine earlier audits' changelog lines and this one's.

- **A judged forecast score that got better because of them: none.** They are checks, and not one claims it. The learning engine's own tally on 2026-12-28 is the same for the whole site: nine rounds, no shown chance better yet, and none of its 33 forward entries judged on new days.
- **What paid most: working a shown figure out again from stored data.** It found the futures day measured on the wrong contract (audit29), rents missing from landlords' sales (audit29), the squeeze records reading a chart a session early (audit26), five station-hours given a false morning high (audit28), and 48 twelve-month sales that could not be trusted (audit30).
- **What found nothing, twice or more:** the stock bar reader's missing sessions (audit24, 25 and 26: 0 missing each time it was counted) and grading done again by hand (audit27 and 28: no grade differed). Stop repeating both unless their code changes.
- **What helped only the work itself:** counts of who asked an exchange for what (audit21, 22, 25, 27, 28) and tests that failed on a busy machine (audit25, 26, 27). Fix these when they get in the way; they do not need a round.

## Next rounds

1. Company figures against the filings themselves, on a small sample, once the SEC pause has ended. Every company check so far compares stored copies with each other.
2. The quality and value history for the same year-against-quarters fault. It keeps its own copies, which were not checked here.
3. Keep the nine-month figure in the stored copy, so the twelve months can be worked out exactly instead of hidden.

4. The Screener's top line between the close and the first prices for it (section 2).

## Still wrong or not verified

- **Set-aside sales:** seven of the eight small banks of section 1 were not caught by audit30-s, and four companies' true sales were hidden. No rule found yet says why without a list of names. sig20 has changed company figures since; these were not read again after it.
- **The Screener's top line** after the close, above.
- **Two names for a stock BUY** (section 5): the owner's decision.
- **Not verified:** company filings themselves; the props-shape chance; the past-day averages behind the Weather inputs; how many stored rows used a wrong twelve-month figure, beyond the counts the site keeps.

## Changelog lines

- data: The stock BUY list of the December 28 close was worked out again from the stored closes with separate code. All 47 names and all 512 reasons for leaving a stock out hold.
