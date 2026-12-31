# Tests audit, round 3, second part: more past stock tests on prices as they traded

2026-12-31. Two entries were registered first, each alone in its commit, with its expected answer and before any of its figures:
`2026-12-31-tests3c-win-rate-and-base-rates-on-traded-prices` and `2026-12-31-tests3c-big-moves-and-squeeze-on-traded-prices`.
No older verdict, bar or date was changed and no open test was read.

## The answer for the owner

- **One past pass no longer holds in the site's own program:** the squeeze chance of a 50% rise within 20 sessions. Its slope falls to 0.09 and a pass needs 0.80 to 1.25. A second program, written apart, still
  finds it passing (0.93). The two differ, so the page gives both and neither is picked. The cause is the site's fit, not the prices themselves: on the changed rows it broke in two months and gave every stock a chance of zero.
- Every other reading stands. The win-rate model still fails. The BUYs still show no clear lead. The best-buy formula still clears its bar at 20 sessions and still does not at 60. The chance of a big move still meets every bar.
- The formula's figure went up, from +3.13% to +3.76%. Those days were judged before, so this is **not** a new pass.
- The likely laggards could not be compared, for a reason that matters on its own: see "Found on the way".

## Both figures for every study

"Published" is the figure the site gave. "Again" is the same rule on the files we hold today. "Traded" reads every price level on the price as it traded.

| Study | Published | Again | Traded | Reading |
|---|---|---|---|---|
| Win-rate model, 20 sessions: top less bottom tenth after costs | −0.52% (t −0.4) | same to the last digit | **−0.90%** (t −0.6) | did not pass, stands |
| ... sorting skill (AUC) | 0.497 | same | 0.496 | |
| ... SELL went its way / any stock | 49.6% / 49.1% | same | 50.2% / 49.7% (n 9,897) | |
| ... STRONG SELL / any stock | 46.0% / 48.0% | same | 45.3% / 47.8% (n 12,942) | |
| ... 5 sessions: top less bottom tenth | −0.81% (t −1.4) | same | −0.93% (t −1.7) | did not pass, stands |
| Signal card BUY, 20 sessions / any stock | 41.2% / 40.7% | 39.5% / 38.5% | **39.5% / 38.5%** (t 0.1) | no clear gap, stands |
| ... STRONG BUY | 41.5% / 40.9% | 41.3% / 38.9% | 41.3% / 38.9% (t 1.1) | no clear gap, stands |
| ... SELL | 51.1% / 50.8% | 51.9% / 51.0% | 51.7% / 50.9% (t 1.2) | no clear gap, stands |
| Likely laggards, 120 sessions / any stock | 70.1% / 59.9% | 85.2% / 62.2% | 85.2% / 62.2% | cannot be compared |
| Best-buy formula, 20 sessions, ties level | +3.13% (t 2.4) | +3.13% (t 2.4) | **+3.76%** (t 3.5) | clears its bar, as before |
| ... 60 sessions | +3.62% (t 1.3) | +3.61% (t 1.3) | +5.48% (t 1.4) | does not, as before |
| Chance of a 25% move within 10 sessions: AUC | 0.861 | same | **0.861** | passed, stands |
| ... top tenth moved / any stock | 23.0% / 5.0% | same | 22.9% / 5.0% | |
| ... its earnings dates help | t 4.1 | same | t 4.1 | helps, stands |
| ... its tight-range inputs | t 0.3 | same | t 0.3 | no measurable help, stands |
| ... its short-selling inputs | t −0.9 | same | t −1.6 | no measurable help, stands |
| Closes-only version, history only: top tenth moved | 23.6% | same | 23.5% | not judged on history |
| Squeeze-v2, +10% within 5: gain over v1 | t 3.9 | same | t 3.9, slope 0.74 | did not pass, stands |
| ... +25% within 10 | t 7.2 | same | t 6.7 (second program 7.0) | passed, stands |
| ... +50% within 20 | t 5.4, slope 0.94 | same | **t 3.5, slope 0.09; second program t 5.3, slope 0.93** | the programs differ |
| ... −10% within 5 | t 6.7 | same | t 6.5 | passed, stands |

At 5 and 60 sessions the Signal card's shares move by less than 0.2 points between "again" and "traded" (all are in `src/lib/tests3/round3c-results.ts`).

- Who leaves and joins: win-rate model 1,211 and 9 of 583,436 rows; big moves 850 and 8 of 305,274.
- What the older choice rules would pick on traded prices, named and **not** scored: the same model family with sell cuts 0.379 and 0.356 (held: 0.392 and 0.361); formula weights strong 1, insiders 0, as held.

## Expected, and what came

- **Right:** the model still fails; area and spread moved within what I wrote; no BUY share moved by a point; the formula still clears at 20 and not at 60; every big-move bar is met; the three input readings stand.
- **Wrong:** I expected 1% to 4% of the model's rows to leave; it was 0.2%. I expected three squeeze targets to pass as before; in the site's program two do. I expected no squeeze gain to move by more than a tenth of itself;
  +50% within 20 fell by a quarter in the site's program.
- The laggards still show a gap at 120 sessions, as I expected, but the figure stands for bond funds and should not be read.

## The two programs

- Entry 1: the second program (`second/round3c_base.py`) agrees on every line, to the last digit in averages and shares and within one case in counts.
- Entry 2: AUC within 0.001, error within 0.00003, rows within 6, the same 8 rows join, and the lists of about 850 leaving rows differ in 19 places. One squeeze target differs, as said above.
- The cause was checked in a scratch copy only: with a step that may not make the fit worse, the site's program gives t 5.26 and slope 0.932 for that target, as the second program does. That run is evidence about the cause and is on no page.
  The big-move chance had the same fault once and was mended before its published run.
- Planted mistakes. In entry 1, no cost and a turned sign were caught, but **factors turned over was not caught by the registered limits**: so few stocks are near the lines that the averages hardly move. It shows only in who
  leaves (333 rows, not 1,211) and in the lost last-digit match, so those limits were too wide for it. In entry 2 the same mistake was caught by one limit only: its error is off by 0.0002, twice what was allowed. Squeeze had no planted mistake.
- The bars on the current score, the placebo draws and the swings-alone lines are in the first program only.
- The first run of the base rates took the laggard family the rule would pick today, not the older one the entry holds. I saw those figures (82.7% on traded prices), set them aside and ran the registered choice. Nothing else in the entry depends on it.

## Found on the way

- Of the laggards on today's list, nearly all are bond funds and funds like them. They trail SPY almost by nature, so a list full of them looks right without any skill. The rule asks for price, trading and history, not for a company.
  The live laggard test writes its first list at the first session of January 2027, and I found no line in its code that leaves funds out. I did not run it or read its data.
- The published 70.1% may hold some funds too. The files of that run are not kept, so this cannot be checked.

## Changelog lines

- fix: The best-buy formula's past gain is now also given on prices as they really traded: +3.76%, where the older prices gave +3.13%. These days were judged before, so it is not a new pass, and it is still being tested live.
- fix: The stock model's past test was run again on prices as they really traded. It still did not pass, and its page now shows both figures.
- fix: The chance of a big move was checked again on prices as they really traded. It holds: the tenth of stocks it rates highest made a 25% move 22.9% of the time, against 5.0% for any stock.
- fix: The squeeze chance of a 50% rise within 20 sessions no longer clearly passes. On prices as they really traded, two separate programs disagree, so the page shows both answers.
- data: The past record beside a stock's older BUY and SELL reading now has a second count, on a longer list of stocks and at prices as they really traded. BUYs still show no clear lead over any stock.

## After the deploy

1. Best buys: the note under the formula ends "On prices as they really traded it is +3.76% (t 3.5), from +3.13% on the older prices".
2. A stock with an older BUY or a SELL reading: the past line says "run again on today's longer list, at prices as they really traded".
3. The model rating's "i": two more lines, "On prices as they really traded".
4. Explosive, "How this is made": the line on the top tenth, and the line on which inputs help.
5. Squeeze, "Squeeze-v2: what the history test found": the sentence "our two programs differ, so we give both".

## Not run, and why

29 results files still stand on prices later splits had changed.

- **Cannot be run again as published:** learn2, learn3, learn3-c, learn5's refit and its robust run, learn6, wl-challenger's second arm, ratings5, ratings6, buys4, and buys1's 47 splits and formula check. They read a copy of the price store that is not kept, and
  today's holds a different list of stocks and funds. A run on today's list would be a new study, not a check of the old one. wl-challenger's first arm reads saved charts and can be run.
- **Can be run on this Mac, not reached:** swing2, bb-squeeze, bb-break, squeeze v1 and v3, explosive v1 to v3, m8, exploder-exits, ticker-header, drivers, drivers-readings, models5-b. Each needs a second program written from its words; squeeze v3 uses the fit that broke here.
- catalyst-study was not looked into. edge-ledger, buys12 and model-upgrade collect other studies' figures and come last.
- Kinds of bets held by open tests (settlement wording, voids, station highs and lows, props) stay unchecked until each test closes.
