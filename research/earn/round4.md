# earn, round 4: the company news tests and sector waves, once more on the right filing clock

2026-12-30. The SEC writes its filing times in UTC and the site read them as New York time, 4 to 5 hours late
(`round3.md`). Three studies had used the late times. They are run once more here with only the filing days changed.

## 1. The short answer

**Nothing changes for a visitor.** With the right times, no company news and no jump in an industry was followed by a gain
or a loss that beats similar stocks clearly enough to use. The late clock had hidden a trading day for some papers, and it
hid nothing worth having: the leads move by a few hundredths of a point.

| Question | Old figure, late clock | New figure, right clock | Events, old and new | Round trip costs | Does the answer change? |
|---|---:|---:|---:|---:|---|
| After company results, 21 sessions | 0.14 | 0.14 | 78,044 / 78,045 | 0.67 | No |
| After company results, 63 | 0.29 | 0.30 | 74,195 / 74,199 | 0.67 | No |
| Agreement, 21 | -0.48 | -0.48 | 10,653 / 10,646 | 0.63 | No |
| Agreement, 63 | -0.76 | -0.73 | 7,890 / 7,880 | 0.64 | No |
| Closed deal, 21 | -0.71 | -0.71 | 1,250 / 1,246 | 0.65 | No |
| Closed deal, 63 | -2.18 | -2.20 | 1,103 / 1,099 | 0.65 | No |
| Private share sale, 21 | -1.39 | -1.42 | 1,310 / 1,310 | 0.62 | No |
| Private share sale, 63 | -1.98 | -1.92 | 1,056 / 1,055 | 0.63 | No |
| Change of chiefs, 21 | -0.12 | -0.12 | 17,100 / 17,085 | 0.64 | No |
| Change of chiefs, 63 | 0.17 | 0.20 | 11,904 / 11,895 | 0.64 | No |
| Other news, 21 | -0.17 | -0.17 | 24,117 / 24,101 | 0.65 | No |
| Other news, 63 | 0.20 | 0.22 | 13,508 / 13,495 | 0.64 | No |
| Passive stake, 21 | -0.19 | -0.14 | 19,626 / 19,527 | 0.64 | No |
| Passive stake, 63 | -0.10 | -0.04 | 13,063 / 13,026 | 0.64 | No |
| Run of insider forms, 21 | -0.05 | -0.03 | 39,121 / 39,091 | 0.62 | No |
| Run of insider forms, 63 | 0.09 | 0.08 | 21,460 / 21,427 | 0.63 | No |
| Others of an industry after a jump, that same day | 0.36 | 0.36 | 6,143 / 6,178 waves | not to be had | No |
| The same, from the next open, 1 session | 0.00 | 0.00 | 172,308 / 173,075 trades | 0.65 | No |
| The same, 5 | 0.00 | 0.00 | 171,505 / 172,280 | 0.66 | No |
| The same, 20 | 0.05 | 0.05 | 167,884 / 168,652 | 0.66 | No |
| Others after a drop, that same day | -0.31 | -0.30 | 5,636 / 5,650 waves | not to be had | No |
| The same, from the next open, 1 session | 0.00 | 0.00 | 159,854 / 160,006 | 0.65 | No |
| The same, 5 | 0.03 | 0.03 | 159,323 / 159,475 | 0.65 | No |
| The same, 20 | 0.02 | 0.02 | 156,485 / 156,637 | 0.65 | No |

Figures are points over like stocks, before costs. Company news is the news that did not come with results. News is held to
the registered clip, waves are the shared bench's. The first answers stay on the register as they are.

- **252 questions on results and news: none holds up**, as a rise or as a fall. The same three came close as before:
  agreements after 21 sessions, closed deals after 63, private share sales after 21, corrected p 0.08 where 0.05 is the
  line. Two more groups of private share sales stand at 0.08 too.
- **One word of 126 changed**, and no answer with it: passive stakes after a fall of 3% or more, 21 sessions, went from
  "too few to tell" to "did not hold up", because the first half of the years now has 514 events (it had 477, 500 are needed).
- **84 questions on waves: none holds up.** The clearest one is the same as before: after a jump, the others when the
  first stock trades three times as much, 1 session, -0.09 points (corrected p 0.34).
- Nothing passed, so no forward record is drafted.

## 2. The days

- Fetched twice through the site's own route: as read before, and right. **1,756,526 dated entries (a paper counts once for each kind of
  news in it); 263,364 changed their day, every one to the trading day before. Not explained by the clock: 0.** (`round4-days.json`)
- 121 listings are on the right side only: the site's list grew between the two readings. None is on the studies' list
  of 3,746 stocks.
- **The late side gave the first runs back**: the same number of events with like stocks for results and all seven kinds,
  the same lead in all 126 cells, the same 6,175 and 5,665 waves. The line was 2%. The two lists differ only on sessions
  from 22 December on, which no study reads, and in two kinds of small deals that none of these uses.
- Prices are the files kept from the first runs. No price was fetched, and they do not hold the repair of 30 December.

## 3. What the late clock left out

In no test, a description. For the events in the test whose day moved, the move over SPY of the session that was left out:

| News | Sessions with it since 2019 | Moved | In the test (21 sessions) | Moved there | Mean move of the session left out, points (error) | Size without the sign | Same stocks, the session before |
|---|---:|---:|---:|---:|---:|---:|---:|
| Results | 79,386 | 2.7% | 78,045 | 685 | 0.39 (0.20) | 3.6 | 1.8 |
| Agreement | 26,309 | 3.8% | 11,931 | 445 | 0.44 (0.22) | 2.1 | 1.8 |
| Closed deal | 2,775 | 4.8% | 1,442 | 72 | 0.20 (0.32) | 1.8 | 1.5 |
| Private share sale | 3,885 | 2.0% | 1,505 | 24 | 2.09 (1.40) | 3.7 | 3.4 |
| Change of chiefs | 41,626 | 5.6% | 19,629 | 1,047 | -0.13 (0.08) | 1.7 | 1.6 |
| Other news | 103,287 | 5.7% | 36,047 | 1,807 | 0.17 (0.10) | 2.3 | 1.8 |
| Passive stake | 85,789 | 34.4% | 21,692 | 7,950 | -0.13 (0.06) | 2.1 | 2.1 |
| Run of insider forms | 100,136 | 12.6% | 41,782 | 5,388 | 0.07 (0.04) | 1.6 | 1.6 |

- The right clock puts the news where the price moved: on the day of results filed in the middle of the day, stocks moved
  twice as far as the day before. After other news and agreements a little further, after stakes and insider forms no further.
- That session is the news itself. It is mostly over before one can buy at the next open, so it is not a gain that was missed.
- Of the 685 moved results only 292 were bought on another day. For the rest the results calendar already had the day.
- "In the test" for results goes back to 2012; the filings start in 2019. News with results is in these counts. One "other
  news" event, nine passive stakes and five insider runs have no price on that session and are left out of the means.
- The program for this table (`scripts/earn4-moved.mjs`) was written and tried on made-up data before any result was seen.

**Waves.** 57 jumps and 29 drops are new, 20 and 12 are gone, 5 and 5 stand a session earlier, of 6,593 and 6,051 found
(some have fewer than three others and are not used). Far fewer than I expected. Round 5 of the rise program had counted
1,451 news papers with a big move on the session before the one given to them. On the right clock few of them became a
wave, so in most cases the late clock was not the reason.

## 4. Expected and found

| Written first | Found |
|---|---|
| Nothing holds up as a rise (90% and 92%) | Yes |
| No word changes for a group with enough events (80%) | Yes. The one word that changed had too few before |
| About 3% of results filings change their session | 2.7% |
| 5 to 15% of the other papers do | Wrong for four of seven: passive stakes 34%, agreements, closed deals and private share sales under 5% |
| All to one session earlier | Yes, all 263,364 |
| The lead after results moves by less than 0.05, each kind of news by less than 0.2 | 0.00, and 0.05 at most |
| Likeliest surprise: a near miss crosses the line as a fall (15%) | No |
| 3 to 20% more waves | Wrong: 0.4% more |
| The others move 0.3 to 0.45 points on the day | 0.36 and 0.30 |
| From the next open within 0.1, 0.2 and 0.5 points at 1, 5 and 20 sessions | 0.00, 0.03, 0.05 at most |

## 5. How it was done

- **Order.** The waves' entry was put on the register in a commit of its own (15:40 UTC) before the right days were even
  fetched (16:00). Then the late side, the 2% line, the check of the days, the right side, and one scoring of each study.
- That entry counts as 84 more tries in the correction of the news family, since it was already on the register. Without it
  the near misses would stand at about 0.077, still over the line. No word depends on it.
- **Worked out twice.** The second program, in another language, made all 96,605 results events, every news event at both
  horizons and all 126 pairs of cells again: nothing differs. For waves it made every third session again (115,359 stocks,
  342,584 results): nothing differs. Both start from the same list of days, so the days rest on section 2.
- Files: `round3-again-results.json` (the 252 questions and their words), `round4-shown.json` (the shares behind them),
  `round4-moved.json`, `round4-days.json`, `round4-waves-counts.json`, `round4-waves-results.json`,
  `round4-waves-moved.json`. `round4-events-like-this.json` is the table for a later stock page on the right clock; a page
  should read this one, not the one in `research/rise`.

## 6. J1: scored or not?

J1 (`2026-12-13-datafound-j1-filing-reaction`) asks whether a results filing's stored time places it on the day that moved.

- **By every record we have, it has not been scored.** Its line in the list of tests says so, no workflow or step calls its
  route, and the log of what was run holds no call. What did run is the step that makes its rows: 102,956 of them.
  `round2.md` said "already run"; that mixed up the two and is corrected.
- **What could not be done from here:** a run would have left its answer in the store, and no route could read that without
  running the test. There is one now, `/api/jobs?datafound=j1-stored`. If it answers `"stored":null`, this is settled.
- The run's route also wrote over an earlier answer when called again. It now gives an answer with a verdict back as it is.
- When it is scored, it judges the old, late reading (round 3). A pass would not mean that reading was right.

## 7. A second version of two running records: a draft, off

In a patch of its own, not registered: `round4-forward-draft.json` there has both texts.

| | Filings record | Small deals |
|---|---|---|
| What changes | the filing's time only | the filing's time only |
| Who gains by it | papers from before the open, 13 to 36 in 100 by kind (round 3) | deals from the middle of the day, about 5 in 100 |
| Worth having | yes: their whole first day is left out today | little: one day of a long hold |
| Where rows go | a kind of their own in the same table | a table of their own (migration 0380, empty) |
| Before it can begin | the owner's yes, the entry, its first day | the same, and its judge |

The first records go on by their own rule. The two versions would hold mostly the same papers, so a pass in both is one finding.

## 8. What a visitor sees

- Under the three tests in the list: the line that said the test would be run again now gives the new answer, and the test
  opens a link to the new one. Sector waves had no such line and has one now.
- The two new tests are in the list with their answers.

## 9. Limits

- **Companies that failed or were bought are missing** from the prices, as in the first runs. If one in ten of them had
  fallen to nothing, results would be 0.19 points behind like stocks after 21 sessions, not 0.14 ahead.
- It is no fresh look at these years: the same stocks, days and prices, with one thing put right.
- 2023 and 2024 stay closed. Before 2019 only the results calendar is held, and it uses no filing time.
- No filing's text is read. Industry and sector are today's. Volume did not pass its check.

## Changelog lines

- model: We ran our tests of what stocks do after company news once more, with the SEC's filing times read right. The answer is the same: neither results nor seven kinds of news were followed by a gain or loss clear enough to act on.
- model: When one stock of an industry jumps or drops 10% or more on its news, the others move the same way that day, by about a third of a point. By the next open nothing is left to gain. Run again with the right filing times, this now stands.
- data: We checked all 1.76 million filing days we hold against the corrected clock. 263,364 belonged to the trading day before the one we had, and nothing else about their days changed.
- fix: The three tests that had used the late times now show the new answer beside the old one, with a link to the new test.

## For the owner

The late filing times are now fully dealt with for these three studies, and they had not misled us. We gave the filings
their right days, ran the tests again and got the same answers. Company results, agreements, deals, new chiefs, stakes and
insider forms are not a reason to buy or to sell. Stocks did somewhat worse than similar ones after private share sales,
closed deals and agreements, again close to our line and again not past it. When one stock of an industry jumps, the
others have already moved by the time one can buy. Companies that failed are missing from our prices, which makes such
figures look a little better than they were.
