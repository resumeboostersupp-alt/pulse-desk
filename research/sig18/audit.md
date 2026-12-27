# sig18: signals, round 18 of 50 (2026-12-27; focus G1, G2)

Base refs/remotes/origin/main dec5269b (also the live build at the reads). Live reads were made inside a database window,
each after a `date -u`, through read-only routes. No host other than the site was asked and nothing was written.

Register (sig18-a, alone in its commit with its ledger rows, entered 18:20Z before any code or live read of the round):
`2026-12-27-sig18-blank-check-form-label` (a test, not read yet) and `2026-12-27-sig18-props-wide-gap-label` (descriptive).

## What is new since sig17

- The weekly scorecard is live, so its registered expected answer can be checked for the first time (below).
- The SEC filings store takes writes again (its size cap was raised on 2026-12-26). The 18:09Z collector run says "all 5475
  companies read in the last 30 days"; the table holds 1,988,139 rows. So form history exists to label from.
- No earlier round labelled blank checks from forms, or told the reader of the Props table what a wide gap has meant.

## Live readouts (2026-12-27, 18:30Z window)

| Read (UTC) | Result |
|---|---|
| 18:30:06 `/api/version` | build dec5269b |
| 18:30:07 `mode=sig17-scorecard` | ok, 1.2 s, `notes` [], no NaN, Infinity or undefined |
| 18:30:09 `mode=bp-scoreboard` | every group's total equal to the scorecard's; Props 84 closed with no outcome + 837 waiting = 921, Weather 0 + 90 = 90, Economy 17 |
| 18:30:10 `only=db-audit` | the filings line above |
| 18:30:14 `family=sig12&step=trust-band&keep=400` | newest session still 12-24: 259 marked, 22 BUYs; none of the three records is written under the rule yet; 10 unnamed flat near-$10 BUYs kept |

## Item 2: the live scorecard (a reading, not a gain)

All weeks, our miss score against the price's (gap above 0: the price was closer):

| Group | Graded | Days | Ours | Price | Gap | t |
|---|---|---|---|---|---|---|
| Props | 3,644 | 16 | 0.2183 | 0.2091 | +0.0091 | 2.70 |
| Weather | 1,099 | 28 | 0.1214 | 0.0988 | +0.0225 | 4.81 |
| Climate | 30 | 2 | 0.1189 | 0.0640 | +0.0548 | 3.82 |
| Economy | 0 | 0 | | | | |

Gap by ISO week (rows; t):

| Group | W49 | W50 | W51 | W52 (newest, not finished) |
|---|---|---|---|---|
| Props | +0.0080 (195; 0.52) | +0.0068 (1,185; 3.72) | +0.0056 (1,147; 0.87) | +0.0154 (1,117; 5.81), 106 waiting |
| Weather | +0.0373 (226; 3.24) | +0.0075 (292; 1.01) | +0.0328 (294; 3.41) | +0.0157 (287; 2.85), 6 waiting |
| Climate | +0.0548 (30; 3.82) | no row | no row | no row |

Did any gap move? Not measurably. From W51 to W52 Props went from +0.0056 to +0.0154 (further from the price) and Weather
from +0.0328 to +0.0157 (closer). Using each week's own clustered error, the two changes are about 1.4 and 1.5 standard
errors, under the 2 used everywhere else. The price was closer in every group with a graded row and in every week with one.

sig17's registered expected answer: (a) totals equal: met. (b) Props gap above 0 in at least 3 of 4 weeks, at most 2 read
"the price closer", none "ours closer": met (4, 2, 0). (c) Weather gap above 0 in every week of 30 rows, at least 2 "the
price closer": met (4 of 4, 3). (d) Climate and Economy under 300 rows: met. (e) Bitcoin 15 minutes counts only, under 500
quoted: met (1,402 graded, 45 with a stored quote, sealed). (f) at least 150 judged: met (188); at least 100 waiting with a
date: missed (82). (g) no broken figure: met.

## Item 1: a blank-check label from SEC form history (registered and built, NOT READ)

The label uses only stored form types, dates and 8-K item numbers. Operating: any 8-K with item 2.02 (results) or 5.06 (end
of shell status). Blank check: otherwise, a listing prospectus after an S-1 or F-1, with 8-Ks in the 14 days from it that
hold items 1.01 and 3.02. Anything else is unlabelled, with its reason. Rules, split and the 0.95 bar are sig15's.

Three gates are checked before any score: at least 95% of companies with a stored list; at least 300 labelled with 50 of
each label in each half; at least 90% of the learn half's SIC 6770 rows reading blank check. If one fails, the route gives
counts and the learn half only. No held-out label or score is printed.

No existing route returns these companies' form history, so the first read needs this deploy. sig15's verdict ("not
cleared") stays as it is. The marks and industry-code scores of these rows were already seen (sig17), as the entry says; the
form labels were not. No displayed signal uses this label.

## Item 3: the weakest signal shown, labelled

The NFL Props table has a Gap column that sorts widest first. A wide gap looks like a mispriced contract. On graded rows it
has been our miss. From the 18:30Z scoreboard read, by distance between our chance and the price:

| Distance | Lines | Ours | Price | t | Reads |
|---|---|---|---|---|---|
| under 3 points | 919 | 0.1791 | 0.1796 | -1.14 | no clear difference |
| 3 to 7 | 835 | 0.2142 | 0.2151 | -0.70 | no clear difference |
| 7 to 12 | 841 | 0.2139 | 0.2110 | 0.64 | no clear difference |
| 12 to 20 | 726 | 0.2279 | 0.2215 | 0.79 | no clear difference |
| 20 or more | 323 | 0.3298 | 0.2450 | 6.31 | price was closer |

Every part of the entry's expected answer was met. The shape was known in-sample before the entry, so this describes the
graded rows and is not a tested rule. The bands are bp2's. The rows are first readings, mostly days before kickoff and on
every listed line, while the table shows today's price on each player's line nearest even money.

- A row 20 points or more from the price now says "price was closer" under its gap.
- The column's hover gives all five bands, their rows, both scores and the read's date.
- The lead gives the all-lines result and the widest band's. It replaces a sentence that rested on 402 lines from November.
- The figures are copied by scripts/sig18-props-gap.mjs from one kept answer. If a later read stops saying it, the words go.

Runner-up, left for the next round: Every stock and the Signal card still show BUY on near-$10 blank checks (22 on 12-24).

## Item 4: the reads due next (not reachable today; 12-28's session is not written)

**Correction:** the sig17 audit wrote the first route as `family=sig13`. No such family exists in the code; it is
`family=sig12`. On 2026-12-29, after 12-28's records are written, inside a window (minutes 0 to 9 or 30 to 39):

1. `GET /api/collect?only=audit1&family=sig12&step=trust-band&day=2026-12-28&keep=400`. Expect `day` 2026-12-28;
   `markedByVerdict.buy` 10 to 40; `records.opportunities`, `best-buys` and `wide-forward` each with `slot` 2026-12-28,
   `writtenUnderRule` true and `holdsMarked` []; `unnamedFlatKept` 3 to 20.
2. `GET /api/collect?only=audit1&family=e2e6&step=write-counts&day=2026-12-28`. Expect `trustBand` 1 to 6 for Opportunities
   and 10 to 40 for Best buys, and each record adding up exactly: buysRead = otherSession + outsideRecord + trustBand +
   oneClass + kept. Best buys' top 10 loses no name and its pool loses 0 (allowed to miss on 1 of the first 5 sessions).

If `slot` is still 2026-12-24, the session is not written: read again in a later window and report nothing as missed.

## Upgrades

1. G1: a wide Props gap says which side has been closer. Before: a bare signed number. After: the label, bands and lead above.
   The owner can now tell that a 20-point gap has meant our error, not a bargain.
2. G1: the Props lead rests on 3,644 graded lines to 12-27. Before: 402 lines to 11-30. The owner can now trust that the
   sentence reflects this season's graded rows.
3. G1, G2: a blank-check label that uses neither name, price nor industry code, with its test sealed behind gates. Before: 25
   rows named "Acquisition Corp" counted as operating companies. The owner can now get a fair reading of the wider rule; there
   is no result yet.
4. G2: the scorecard's registered expected answer is checked on live rows: six parts met, one missed in half. The owner can now
   trust the weekly card's totals.
5. G2: the 12-29 read has a route that exists. The owner can now have that check run without it failing on its address.

Fewer than ten: the rest of the track waits for 12-28's session, the 12-30 close and the February judge dates.

Skipped as low value: labels for the bands with no direction (hover only); the same label on Weather, whose lead already says
the price was closer; a per-stat split of the bands (algo1 holds those cells); a chart of four weeks.

## Checks

- sig18.test.ts and props-gap.test.ts: 12 of 12, exit 0, normally and with the clock ahead; scripts/sig18-suite.test.mjs
  (picked up by the scripts glob; package.json is not edited) exit 0 both ways.
- Related tests (199 files, 17 batches of 12 under nice): 1,817 passed, 0 failed, normally and with the clock ahead.
- 11 break-its, each failing the suite, code restored after: item 5.06 ignored; 2.02 ignored; 3.02 not needed; a 15-day window;
  a failed gate still scoring; the rule chosen without the learn half's scores; held-out rows listed under a failed gate; any
  424B taken as a listing; the raw gap picking the band; the sign of t flipped; the lead ignoring the read.
- narrow-tsc exit 0 (10 files) after one error it found (an unused directive in a test) was removed. eslint exit 0.
- The personal-information grep: 0 hits. Secret shapes in the diff: 0.

## Check routes after deploy (inside a window)

- `GET /api/collect?only=audit1&family=sig12&step=corpus-forms`: ok true, registerId 2026-12-27-sig18-blank-check-form-label.
  Expected: corpus about 822; `withCik` 480 to 560; `labelled.all` 380 to 500 (blank 200 to 280, operating 150 to 240);
  `gates.sicAgreeLearn` 0.97 or more. Then learn precision: name and widen-unit 0.97 or more, widen-flat 0.85 to 0.93;
  widen-unit chosen and cleared, with 8 to 30 more held-out blank checks than the name rule. Keep the whole answer. A failed
  G1 or G2 may be read again on a later session; a failed G3 is final. Outside a window it answers ok false.
- Bets, NFL, Props table: the lead says "3,644 settled lines to 2026-12-27 (0.218 against 0.209"; a row 20 points or more apart
  shows "price was closer" under its gap; a row under 20 shows only the number.

## Owner questions

None that blocks. One for ranking: should a near-$10 blank check's BUY also be marked on Every stock and the Signal card, as
the records already leave it out?

## Not verified

- The form-history label on real rows: no figure of any kind has been read. Company coverage is inferred from the collector's
  note, not measured for these companies.
- The Props table was not looked at in a browser; tests check its words and wiring.
- 12-28's records: not written yet.

## Changelog lines

- feature: The NFL props table marks a gap of 20 points or more from the exchange's price with "price was closer": on 323
  settled lines that far apart our projection missed by more than the price did. Hover the Gap column for every distance.
- fix: The props table's opening sentence now rests on 3,644 settled lines to December 27 instead of 402 from November.

## Ranked next round (sig19)

1. Read step=corpus-forms once after the deploy and report it against the entry (G1, G2).
2. The two 12-28 reads above, on 12-29 (G2).
3. Mark the BUY on near-$10 blank checks on Every stock and the Signal card (G1).
4. The first Best buys grade after the 12-30 close (G2).
5. Refresh the Props bands after week 17 grades: read bp-scoreboard, run the script; the label follows the read.
