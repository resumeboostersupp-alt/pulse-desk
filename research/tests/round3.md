# Tests audit, round 3 of 10: the right answer key

2026-12-31. Were our finished tests marked with the right answers, and on the right prices? Three entries were registered first, each with its expected answer and before any of its figures:
`2026-12-31-tests3-strict-buy-history-on-traded-prices`, `-older-buy-and-swing-on-traded-prices` and `-answer-key-check`. No verdict, bar or date was changed and no open test was read.

## The answer for the owner

Yes, as far as we could look. We worked out 340 answers a second time from separate files, and 337 agree. The other 3 are gains across a share split that differ by 1 to 5 points; each is still a gain, so
no answer turns. Then we ran the past test of the stock BUY we show again on prices as they really traded. It is 0.19% behind SPY, not 0.26%, and nearly all of that change is one fund that doubled in a month. Both are too
small to tell from chance, so it still did not pass. The older BUY and the five swing setups were run again the same way: none passes, as before. The pages now show both figures. 36 older results files still wait for the
same rerun, the win-rate ratings first. Bets could not be checked: every bet result held here belongs to a test that is still open.

## B. Past tests on prices as they traded

Averages over 20 sessions after costs, against SPY. Two programs written apart agree on every line (strict BUY and the older BUY to within 0.001 points, with the same stocks joining and leaving).

| Study | As published | The same, on today's files | On prices as they traded | Leave / join | Verdict |
|---|---|---|---|---|---|
| The BUY we show, dates from April 2020 | −0.26% (t −0.7) | −0.27% | **−0.19%** (t −0.5) | 1 / 4 of 6,915 | did not pass, stands |
| ... against stocks as easy to trade | +0.59% (t 2.0) | +0.59% | **+0.64%** (t 2.1) | | |
| ... second reading, splits from our price store too | | | −0.20% (t −0.5); +0.62% (t 2.0) | 7 / 6 | |
| The older BUY, all | −0.84% | −0.84% | −0.84%; −0.05% against any stock (t −0.2) | 155 / 48 of 211,255 on all dates | no lead, stands |
| Pullback in an uptrend | −0.50% | −0.50% | −0.50% | 118 / 42 of 81,592 | did not pass, stands |
| Breakout from a tight range | −0.57% | −0.57% | −0.58% | 32 / 5 of 8,325 | did not pass, stands |
| Gap and hold | −0.76% | −0.76% | −0.80% | 29 / 6 of 3,753 | did not pass, stands |
| Rebound after an extreme fall | −0.27% | −0.27% | −0.16% | 207 / 18 of 8,011 | did not pass, stands |
| Relative-strength leader | −0.87% | −0.87% | −0.84% | 49 / 12 of 8,829 | did not pass, stands |

The swing lines are per trade, held 5 to 20 sessions. As published, the five setups and the older BUY came back to the last digit.

- The whole-register correction for chance was not worked out again for the shown BUY; its first bar (clear of SPY after costs) already fails.
- **Expected and right:** the strict BUY moves under 0.10 points and up, keeps its rule and its verdict; the older BUY hardly moves; all five setups still fail.
- **Expected and wrong:** I expected 1% to 4% of swing trades to join; it was 0.05% to 0.22%. I expected 0.5% to 3% to leave; the pullback setup lost 0.14% and the breakout setup 0.38%. I expected no setup to move by more than 0.10
  points: the rebound setup moved 0.11 a trade, and by weeks the rebound setup moved 0.20 and gap and hold 0.16.
- Planted mistakes, each caught: a day too late, factors turned over, no cost, the sign turned (strict BUY); factors turned over (older BUY, one part in eight); factors turned over, no cost, a bar too late (setups).
- The first program gives the second one the list of likely laggards; everything else in the second is its own. The random draws of the setups are in the first only.

## A. The answers, worked out again

| Kind | Agree | How |
|---|---|---|
| NFL final scores, 2012 to 2025 | 60 of 60 | last play of the game, and a separate table |
| NHL final scores, 2011 to 2025 | 60 of 60 | goals counted one by one, one for a shootout, and the schedule |
| Swing trades shown on the site | 60 of 60 | exit day, how it ended, result, lead over SPY, from the charts |
| Gains across a share split | 37 of 40 | the closes our tests count with, against the saved charts. Where a test already uses the chart the two agree by construction, so this kind says less than its number |
| Gains across a dividend | 40 of 40 | our tests leave dividends out, of the stock and of SPY; with them, none of the 40 changes from ahead to behind |
| Holidays and half days, 2013 to 2026 | 40 of 40 | rules typed out apart, and the days SPY traded |
| Weather station days | 40 of 40 | start and end in UTC, 12 of them around the days the clocks change |

Seven planted mistakes, one a kind, were each caught. Items were drawn by a fixed code before any was looked at.

- The split kind: expected at least 38, found 37. The three are two small stock dividends and one recent split that the two files write differently; all stay on the same side of zero.
  A first reading took the closes straight from the store, before the step in which every test picks its source and puts splits right. That reading is about how prices are stored, not about the tests' answers, so it is not given here; it went to the integrator.
- The calendar takes two days on which the exchange shut for mourning (2018-12-05, 2025-01-09) for trading days, as its own note says. The tests count sessions by the days with prices, so no answer moves. Left as it is.

**Left out, and why:** 122,913 bet results held on this Mac (Kalshi 86,027, Polymarket 36,886), dated 2026-12-01 to 12-22: 95,835 sports and player props, 11,110 weather, 15,968 all else, 94 of them voids. All fall inside tests that
are open on every market. So settlement wording, voids, station highs and lows and player props are **not** checked. Companies that stopped trading: their last prices are only in private files. Results inside open stock tests: none was opened.

## C and D

- The NFL page printed the running score of two open tests in four places, a table of how often their chances came true, and how the betting line had moved after each lean. It now shows counts and the date of the answer.
- The Under $10 lines were read at phone width (319 px of text, 12 px letters): five sentences shortened, none over 35 words, none longer than six lines. Read as plain text in a browser window, not on the site itself.

## Changelog lines

- (fix) The stock BUY we show was 0.19% behind SPY in its past test on prices as they really traded. The pages said 0.26%, on prices changed by later share splits. Both now stand together, both are too small to tell from chance, and it still did not pass.
- (data) The five swing setups were run again on prices as they really traded. All five still lose to SPY after costs. The Swing page shows the new and the old figure for each.
- (data) We worked out 340 answers of finished tests a second time from separate files. 337 agree, and the other 3 change no result. Bets are not in it yet, because their tests are still open.
- (fix) The NFL page no longer shows how an open test is doing so far. You see how many games are counted and when the answer comes.
- (fix) The note under the Under $10 figures is shorter and easier to read.

## After the deploy

1. A stock page that reads BUY, and the BUY list, say "0.26% in its test, or 0.19% on prices as they really traded".
2. Swing, The five scored setups: the paragraph with "was" beside each figure.
3. NFL, How far to trust each number and the two forward records: "No score is shown while the test is open", and no log loss for games of 2026.

## Not verified, and skipped

- 36 results files in `price-basis.ts` still choose stocks by a price later splits moved: the win-rate and ratings studies (learn2, 3, 5, 6, 8, wl-model, wl-challenger, ratings5, ratings6, buys4) come next, then the big-move and squeeze family. Of
  buys1, the 47 splits by kind and the check of the formula were not run again.
- 187 of 3,899 charts have no dated splits in our store and keep the saved price. A split that no file lists stays wrong.
- The shown BUY's older reading with missing price days put back (+0.51%, t 1.7) was not joined with this one: no run has both mends.
- `round3-checks.json` has one line for each of the 822 entries: 8 checked here, 3 in round 2, the rest "not checked, because".
