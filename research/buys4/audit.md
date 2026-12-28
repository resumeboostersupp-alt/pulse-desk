# buys4: leave the losers out, and when to make no call (accurate BUY ratings, round 4 of 20, 2026-12-28)

Answer: neither idea passed, so no BUY changes. Leaving likely laggards out helps a little, in the right direction in both periods, but too few BUYs are laggards for it to matter. Saying "no BUY today" in a weak market could not be told apart from luck.

What the owner can now trust: the likely-laggard mark is worth reading on a single stock, but it does not fix the BUY as a whole.

Run: GitHub Actions 52190226322 (script commit 562137ef, registered at 228e19bb before the script existed). 703 decision dates 2012-12-14 to 2026-12-01, 2,122,566 stock-dates, 213,240 BUYs. Net of a 0.5% round trip (1% under $5). Today's listings only: failed companies are missing. Corrected over 781 cells. Results unchanged in `buys4-results.json`.

## 1. Where a likely laggard can carry a BUY

**No list exists yet.** The first is for January 2027's first session, written once the next session is stored. Today no page can mark a laggard, and the count from stored lists is zero because there is nothing to count. The Signal card's running test of the same idea reads "does not apply" on all 3 sessions so far (read 2026-12-27 23:36Z).

What each page's code will do once the list is there:

| Surface | A listed stock | BUYs (session 12-24) |
|---|---|---|
| Signal card | keeps its BUY; the card adds the likely-laggard warning | 269 on $1B+ stocks |
| Model rating | same card, same warning | 0 |
| Best buys, Opportunities | keeps its BUY; counts against it in the order, with a chip saying so | first 10; 461 recorded |
| The formula's top ten; the stricter BUY (shadow) | left out | none written yet: both wait for the list |
| **Every stock** | **BUY, nothing said** | 633, 339 of them trading $1M a day or more |
| **Undervalued** | **BUY, nothing said** | 436 |
| **Swing setups; Under $10 setup; Picks, monthly stocks** | **listed, nothing said** | not read |

The contradiction a reader will see from January: a stock reads LEANS UP on Every stock or Undervalued with no warning, and its own Signal card then says "Likely laggard".

How many: in the study 1.7% of the Signal rule's BUYs since April 2020 were laggards (1,754 of 106,130). By date it ran from 0 to 49 between March and June 2026. Undervalued has no dated history, so its share is unknown until the new check runs (section 6).

Also found: the model rates 11 of the Signal card's 269 BUYs SELL before its hold-back rule; the page shows HOLD.

## 2. BUYs with laggards left out, 120 sessions: did not pass

Register 2026-12-27-buys4-laggard-veto-history. Expected first: neither cell passes. Right. The cut is taken over all stocks' 120-session chance on the date.

| Left out | Period | BUYs left out | Dates (stretches) | Gain a BUY | t | Kept v SPY | t | Kept v any stock | t |
|---|---|---|---|---|---|---|---|---|---|
| Lowest 10% (the site's list) | 2016-10 to 2019-10 | 918 of 40,623 | 151 (6) | +0.12% | 5.1 | -2.32% | -2.6 | +0.86% | 3.0 |
| Lowest 10% | 2020-04 to 2026-06 | 1,754 of 106,130 | 312 (13) | **+0.19%** | 2.1 | -1.31% | -0.6 | +0.96% | 1.6 |
| Lowest 20% (chosen of 20, 30, 50) | 2016-10 to 2019-10 | 3,548 of 40,623 | 151 (6) | +0.24% | 4.8 | -2.20% | -2.4 | +0.98% | 3.2 |
| Lowest 20% | 2020-04 to 2026-06 | 9,990 of 106,130 | 312 (13) | **+0.47%** | 2.0 | -1.02% | -0.4 | +1.24% | 1.7 |

- **The list's cut** is under the 0.25-point bar and not clear of chance over the whole register (adjusted p 0.86).
- **The wider cut** is big enough but its t is 1.97, under 2, and its adjusted p is 0.88.
- Both were above zero in both halves. None of 500 random removals of as many BUYs did as well in either. The sign is steady; the size is small.
- **The names left out did badly:** from April 2020 the laggard BUYs averaged -9.8% against SPY over 120 sessions, all BUYs -1.5%. That average counts names, not dates, has no t of its own and was read after the fact.
- Hit rate against SPY: 37.9% kept, 37.6% all BUYs, 36.1% any stock.
- On stocks trading $20M a day or more the list's cut adds 0.14% (t 1.6). At 20 sessions it adds 0.04% (t 1.7): the running forward test at 20 sessions has almost nothing to find.
- With or without laggards, the BUY still trails SPY.

## 3. "No BUY today": did not pass

Register 2026-12-27-buys4-no-call-history. Expected first: does not pass, a weak-market rule chosen, about 0.5 points of difference. Right.

Chosen of 8 on dates to 2019: **no BUY when SPY is at or under its 200-day average.** Difference = BUYs on days it speaks minus days it is silent, 20 sessions, against SPY after costs.

| Rule: silent when | Silent dates to 2019 (of 354) | Spells | Difference | t |
|---|---|---|---|---|
| **SPY at or under its 200-day average** | 35 | 7 | +1.14% | 2.1 |
| SPY no higher than 63 sessions before | 67 | 19 | +0.26% | 0.6 |
| SPY volatility 20% or more | 32 | 7 | +1.09% | 1.5 |
| Under half of stocks in an uptrend | 61 | 3 | +0.54% | 1.4 (too few spells) |
| Under 40% of stocks over their 50-day | 63 | 19 | +0.54% | 1.0 |
| Far fewer BUYs than usual | 67 | 29 | +0.65% | 1.6 |
| Its own last 12 rounds trailed other stocks | 144 | 12 | +0.07% | 0.3 |
| Its own last 12 rounds trailed SPY | 287 | 11 | +0.08% | 0.2 (silent too often) |

Scored once, 332 dates 2020-04-01 to 2026-11-02:

- **Silent on 64 dates (19%), in 10 spells.** 41 of the 64 are in 2022.
- BUYs on silent dates: -1.33% (t -1.8). On the others: -0.73% (t -1.9). Difference +0.60%, t 0.8.
- **What it saves:** the average BUY date goes from -0.84% to -0.73%. Silence would lose less; it does not make the BUY good.
- The same silent pattern moved to other dates did as well 22% of the time (bar 5%).
- Against other stocks the difference is larger: +1.45% (t 1.9). Described only.
- The BUY's own recent record says nothing about its next month. Breadth and the number of BUYs add nothing clear over SPY's average.
- The stricter BUY in shadow already stays silent under SPY's 200-day average, so its forward test covers this rule. No new forward record was started.

## 4. What each period has now been used for

- 2012-12 to 2019-12: buys1 (47 splits, choice of the stricter BUY); here, choice of the wider cut and of the no-call rule.
- 2020-04 to 2026-11: buys1's second test and the stricter BUY's score; here, both confirmations. SPY's average, its 63-session move and its volatility had been seen on these dates before, so that confirmation was not blind.
- 2013 to 2026 at 60, 120 and 250 sessions: buys2, on revenue growth.
- No date here is fresh for a rule about laggards or market state. Only the forward records can settle either.

## 5. Owner question

**From January, should Every stock, Undervalued, Swing setups, the Under $10 setup and Picks show the "Likely laggard" warning beside a listed stock, as its Signal card already will?** Recommended: yes. It removes the contradiction in section 1, uses words already approved and changes no BUY. For: laggard BUYs averaged -9.8% against SPY over 120 sessions, all BUYs -1.5% (1,754 laggard BUYs, 312 dates). Against: the list's own live test has not started, its history test did not pass, and leaving laggards out did not pass here.

Not asked: removing laggards from the BUY, or hiding BUYs in a weak market. Neither passed.

## 6. What was built

- `/api/jobs?mode=buys4-map`: counts likely laggards among the newest names of 12 surfaces. It uses the list in force, or works one out without storing it when there is none (`fresh=1` always does). Reads only.
- The Signal card's warning now matches a class share in either spelling (BRK.B and BRK-B).
- `listOf` in `src/lib/learn/laggard.server.ts`: the monthly list's own calculation moved into a function that writes nothing. The list's rule and what is stored are unchanged; its tests pass as they were.
- `scripts/buys4.mjs`, `src/lib/buys4/`, `.github/workflows/buys4-run.yml`.

## 7. Next rounds, re-ranked

1. **Bets that say BUY and lose** (old buys6): 40,359 graded at -2.3 cents, t -17. Still the clearest wrong BUY; it waits on the owner's answer to buys1's question.
2. **The laggard note on every BUY surface**, if the owner says yes. Small, and best live before the first list in January.
3. **Buys on events** (old buys4): earnings drift and filed surprise, the only inputs earlier screens kept.
4. **Forward test of the ten fastest revenue accelerations** (buys2's lead).
5. **Quality and value** when the filing history is in.
6. **Drop:** more market-state rules (old buys14) and more laggard cuts on history (old buys17). Both have now been tried on every date there is.
7. buys3's findings on horizon, cost and delisted names may move this order.

## 8. Not done, skipped, and slips

- Skipped as low value: a new forward record for either rule (two running ones already cover them); a laggard cut for swing and Under $10 history (their trades are built by other scripts); a chart of silent days.
- Slip: one shell pattern matched nothing, so `node --test` started the whole suite on this Mac. It was stopped after two minutes. Nothing was written.
- Slip: while the run was going it was sometimes checked twice within 3 minutes, against the one-check rule. No rate limit was hit.

## 9. Checks after deploy (inside minutes :00-:09 or :30-:39 UTC)

1. `/api/jobs?mode=buys4-map`: `ok` true, 12 surfaces, `list.source` "worked out now, not stored" until January, Every stock near 633 names. If Undervalued's share is far above 1.7%, the owner question matters more.
2. After January's list: the same call says "in force" with the list's own day.
3. Test ledger: both buys4 entries read "did not pass".

## Changelog lines

- data: We tested leaving likely laggards out of the stock BUYs. Over 120 sessions it helped by about 0.2 points a BUY, too little to matter, so the BUY rule stays as it is.
- data: We tested eight rules for saying "no BUY today". The best one, staying silent while SPY is under its 200-day average, was not clearly better than luck, so none is used.
- fix: The likely-laggard warning on a stock's Signal card now also finds class shares such as BRK.B, whichever way the symbol is written.
