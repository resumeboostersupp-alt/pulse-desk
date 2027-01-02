# Cause round 11: after the news, was anything left? (2027-01-02)

Entry `2026-12-30-cause2-what-was-left`, with its correction `2026-12-30-cause2-days-drawn-again`. Scored once, on 2027-01-01 at 14:09 UTC.

**Short answer: no.** It did not pass. Stocks already up 5% or more at a given minute did not, on average, go on rising to the close. After the cost of trading they lost. They did not fall back clearly enough to call that a rule either.

- Stocks 5 to 10% up at the open, 9,516 times: from a minute later to the close, 0.1% lower on average, and 1.0% lower after costs.
- 20 cells, two questions each. **None held up:** 5 "did not hold up", 15 "too few to tell".
- **What happens minutes after a company paper is not answered.** All eight of those cells have too few cases.
- Nothing here feeds a BUY, and no live record is started.

## 1. Checked before any result

Commit `cause11: the checks before the one scoring`, made before the score; counts in `round11-check.json`, program `scripts/cause11-check.py`.

| Check | Answer |
|---|---|
| The registered list | Yes: sha256 `90754342...5d0927`, 4,305 requests' lists, 69,031 stock-days, each once. The withdrawn list was not opened |
| The lots | Same stock-days as the list, counts as committed, in the order of the lot, none over its number |
| Whole | Every stock-day of the three lots was read: 48,522 different ones, none left and none set aside |
| Rows that give no figure | Very few. They lean neither to rises nor to falls |
| Programs | Unchanged since 2026-12-30, before any minute price was asked for |
| Closed years, last day | No day of 2023 or 2024, none after 2026-12-01 |
| Splits | A trade starts and ends on one share basis. A wrong stored opening price lets a stock into the lot, but it then drops out, because its rise is read from the minutes |
| Payouts | After the open, a trade lasts less than a day and holds none. A trade begun the evening before, after a paper, can hold one; those cells are too small to answer anyway |
| Cause10's corrections | Neither reaches this test. Sales pace is not in it. The falls thrown out as splits were left out of the list of big moves, which is not judged here |
| Cells large enough | 5 of 20, known before the score |
| Power after papers | With 3 to 137 sessions a cell, only a mean of 2.5 to 17 points could have been seen |

Nothing in the entry was impossible to follow, and nothing was changed.

## 2. The score

Means of sessions, in percent, from a minute after the time to the close. SPY over the same time was between -0.10 and +0.02 in these five.

| Stock up by then | Times | Sessions | Before costs | After costs | 2019 to 2022, after | 2025 and 2026, after | Answer |
|---|---:|---:|---:|---:|---:|---:|---|
| At the open, 5 to 10% | 9,516 | 1,449 | -0.06 | -0.98 | -0.86 | -1.21 | did not hold up |
| At the open, 10 to 20% | 2,414 | 1,085 | -0.26 | -1.62 | -1.30 | -2.19 | did not hold up |
| 5 minutes after, 5 to 10% | 997 | 676 | -0.42 | -1.08 | -1.01 | -1.21 | did not hold up |
| 15 minutes after, 5 to 10% | 1,234 | 815 | -0.08 | -0.59 | -0.40 | -0.98 | did not hold up |
| 60 minutes after, 5 to 10% | 1,914 | 1,069 | -0.05 | -0.40 | -0.36 | -0.49 | did not hold up |

- **Goes on rising:** no. All five are below zero after costs in both halves.
- **Gives back:** no. The clearest, 5 minutes after the open, has p = 0.005 alone and 0.89 after the correction over 1,766 questions.
- **Up 20% or more at the open:** 613 times, -1.16 before costs and -3.22 after. The first half has 290 stock-days where 300 were needed, so the answer is "too few to tell". The bar was not moved.
- **Of 100 stocks 5 to 10% up at the open,** 47 closed higher than a minute after it, 9 ended 15% up or more, and 13 ended below the close before. The worst tenth lost 7.3% or more after costs.
- **Second program:** `scripts/cause2-second.py`, in another language, written apart from the entry and frozen with the first. Same counts, means, p values, corrections and answers in all 20 cells, and the same figures for the falls.

All numbers, falls included: `round11.json`.

**Against what was expected.** Right: nothing left after costs, and a mean between -0.5 and +0.2 before them. Wrong: one or two cells were thought 40% likely to show giving back; none did. Papers were thought to bring under 0.3 points; that stays open.

## 3. Beside it, description only

Made after the score and judged by nothing (`round11-described.json`). Two programs agree. No size, time, cost or exit was added.

**By kind of news.** Stocks up at the open, by the paper the SEC had taken in by then:

| Up at the open | Paper | Times | Before costs | After costs |
|---|---|---:|---:|---:|
| 5 to 10% | results | 2,357 | +0.30 | -0.71 |
| | other news paper | 460 | +0.20 | -0.78 |
| | none | 6,699 | -0.19 | -1.08 |
| 10 to 20% | results | 1,030 | -0.09 | -1.47 |
| | other news paper | 205 | +0.52 | -1.03 |
| | none | 1,179 | -0.60 | -1.92 |

Below zero after costs in every row. Later in the day a few small groups with an other news paper (42 to 67 cases) come out just above zero after costs. Picked out of 36 groups after the fact, that is what chance looks like.

**How much was the gap.** Stocks up 5% or more at the open stood 8.6 points up at the first price and 8.0 at the close (in logs). The gap was the whole of it.

**How soon one could have traded.** Looking back at days known to have ended as jumps of 15% or more, this much of the move was still to come, in 100:

| Jumps | Days | 8:00 | At the open | 5 minutes | 15 minutes | 60 minutes | Noon |
|---|---:|---:|---:|---:|---:|---:|---:|
| All | 5,983 | 68 | 58 | 49 | 42 | 28 | 17 |
| With results | 1,790 | 56 | 41 | 30 | 23 | 15 | 9 |
| Other news paper | 462 | 52 | 38 | 32 | 28 | 20 | 11 |
| No paper | 3,731 | 76 | 70 | 61 | 54 | 37 | 22 |

So about 42 in 100 of a jump was in the gap; with results, 59. **This table cannot be used to trade.** Its days were picked because they ended as jumps. The table in section 2 picks by what could be seen at the time, and there nothing was left.

A minute after the SEC took in a results paper, 75 in 100 of such a jump was still to come. That too is known only for days that became jumps.

The big-move list was 99 in 100 read when this was made. It is not part of the score.

## 4. On the site

- Stock page, under its big one-day rises: one paragraph answering whether anything was left to catch. `src/lib/cause/left-words.ts`; a test holds it to the stored score.
- Test ledger: "did not pass". The 40 questions are counted in `src/lib/sig21/study.ts` for later corrections.

## 5. What it means for the track

| Round | Still worth doing? |
|---|---|
| 7, forecasts and analysts | No, as round 10 found: the data is not held |
| 8, contracts and takeovers | No, same reason |
| 11 | Done, this round |
| 12, the day and the hour | No. There is no gain to sort by time of day, and finer cuts of these days would only find chance |
| 13, things together | No. Pairs are smaller than the cells that were already too small |
| 14, the held-back years | Nothing from this entry: only what passed would go there. The four statements of `research/rise/round9.md`, section 8, are untouched by this and can have their one reading |
| 15, on the site, with a live record | The words are on the page now. No live record, because nothing passed |

**One round is left that brings something new:** the companies' other papers, once enough are read and the sorting rule has been tested as round 3 laid down. It can explain jumps. The write-up of `2026-12-30-cause2-when-the-move-began` (did the price or the paper come first) can go with it; its numbers are read.

To answer the paper cells would need a new entry with many more papers. At this lot's rate, about 1 results paper in 20 had its stock up 5% an hour later, so 300 cases in each half need about 12,000 papers. That is worth it only if someone could really trade within minutes of a filing.

## Changelog lines

- model: We tested whether a stock already up 5% or more still had a gain left that day. It did not: bought a minute after the open and sold at the close, such stocks lost about 1% on average after costs. Nothing was added to BUYs.
- feature: Under a stock's big one-day rises, its page now says whether anything was usually left to catch after the open.

## For the integrator

1. Apply `cause11.mbox`. No migration, switch, request or register entry.
2. Make the strategy map and its table again: this entry moves from "never run" to "did not pass".
3. Copy the changelog lines; this branch does not touch `changelog.ts`.
4. After the deploy, look at one stock page with a past big rise.

## For the owner

When a stock has already jumped, is it too late? On average, yes. We looked at thousands of times a stock stood 5% or more up at the open or in the first hour, without peeking at how the day ended. From then to the close it went nowhere, and trading costs turned that into a loss of about half a percent to one and a half. Most of the rise had happened overnight. We could not say what happens in the first minutes after a company files its news: too few cases. Nothing changes in the BUYs, and nothing needs deciding.

## Not verified

- The new paragraph has not been seen on a real page; its words and figures are tested.
- The cost is the entry's: half the distance between the highest and lowest price of the minute, each way. Someone trading with patience might pay less. Before costs nothing was left either.
- Companies that have since left the market are missing, which flatters the figures.
- Only the day's close was tried as the way out.
