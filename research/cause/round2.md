# cause2: the clock, and when the move began

Entries `2026-12-30-cause2-when-the-move-began` and `2026-12-30-cause2-what-was-left`, alone in their commit, before one minute price was asked for. Correction `2026-12-30-cause2-days-drawn-again`, also before any: the first draw took a missing price for a fall of 100%, so the days were drawn again. The counts below are the new ones; the old are in `cause2-days.json`, named as withdrawn. The minute reader is built and OFF.

**In short.** A headline's time is the time of a half-hourly batch, not of the story. It is **never good to the minute**: it means "public no later than". So nothing here may say that a price moved before the news because of a headline's time. The start of a move will be put beside the SEC's minute instead. The reader that finds when moves began is ready: about 6,000 requests and two days, once it is switched on.

## 1. What a story's time may be used for

2,121 stories from the first 149 of 225 drawn windows (`cause2-clock.json`):

| Minute of the half hour | Stories |
|---|---:|
| :00 and :30 | 59 |
| :01 and :31 | 721 |
| :02 and :32 | 1,028 |
| :03 and :33 | 261 |
| :04 and :34 | 33 |
| All 25 others | 19 |

**99 in 100 fall in the same five minutes.** Chance would give 17. The bar for "a batch" was 50. No site and no month differs: the five named sites, two newswires among them, lie between 98 and 100 in 100; the seven months with enough stories do too. The seconds are spread evenly, so it is a job at work, not rounding.

| May a story's time be used | |
|---|---|
| To the minute | **No.** Settled, whatever the test of cause1 says. |
| To the half hour | Not yet known. It needs 50 stories laid beside the same release on our own newswire, 80 of 100 out within 35 minutes. |
| To the day | Not yet known, same test: 90 of 100 on the same day or before the next open. |
| "A story was out before the move" | Yes, if its time stands before the move began. |
| "The price moved before the news" | **Never**, on the strength of a story's time. |

The half hour and the day are answered by one route on the site, from what it already holds, with no outside request: `/api/jobs?cause=spread`. It also counts the live reader's rows, the SEC's minutes and our newswire's in the same way, and measures how far the wire stands before the SEC's minute. Until it has answered, use headlines by the day at most.

## 2. The minute-price reader

Off. Switch `cause-minutes`; job "Past minute prices (cause2)", twice an hour from minute 4. It uses the headline reader's own asker and its turn, so the two never ask at once. Two seconds between requests: 30 a minute of the 200 the whole key may make. A run ends when under 100 of the minute's 200 are left.

| | Requests (estimate) | Stock-days | Units |
|---|---:|---:|---:|
| 1. Days drawn in cause1 | about 1,200 | 5,989 | 1,151 |
| 2. Days picked by what could be seen at the time | about 3,400 | 47,968 | 1,706 |
| 3. All other big moves, one like stock each | about 1,700 | 15,074 | 1,448 |
| Together | **about 6,000 to 6,500** | **69,031** | 4,305 |

About 70 requests a run: some 90 runs, **about 45 hours** if every run comes. About 3 GB is downloaded and thrown away. Requests and gigabytes are estimates until the first runs; the status route gives the true ones.

**A refusal.** 401, 403 or 429 stops it for six hours. 401 and 429 are about the whole key and pause the others too; 403 is about these prices alone. A request called wrong is set aside with its reason and not asked again.

**Kept:** 121 small numbers a stock-day, no price: change and share of the money by 11 times of day, what one could have got a minute after each, how wide that minute was, when the move began by both rules, and the same around the company's paper. All 69,031 stock-days, filled with made-up numbers in a copy of the table: **11.3 MB**, under the 15 allowed. At 15 MB it stops by itself. It does not grow after its list is done.

**Closed years.** No window touches 2023 or 2024, none ends after 2026-12-01. The list, the reader and (for the last day) the table refuse it; Data status shows a red line if one ever got in.

## 3. What "the move began" means

- **Zero** is the last price before the close of the session before. The move is measured to the day's last price. A start is looked for only in moves of 5% or more.
- **Last start:** the first minute after which the price always stays past a quarter of the move. **First hold:** the first of three traded minutes in a row past it. Both are given. Over 30 minutes apart: "unclear".
- **Too thin:** under 60 traded minutes in the session. Counted, not timed.
- **Paper against price:** first, together (within 5 minutes) or after, by the SEC's minute. "Price first" can mean that the newswire was first, and is never called early knowledge. The wire's lead is measured on December 2026, times only, and the shares are given again with the paper moved back by it.

## 4. "What was left", and why not from jump days

A day known to have ended up 15% always had something left. So the question is asked of **all stocks up that much at that minute**, whatever came later. The draw costs no request to choose:

| List | Rule | Stock-days |
|---|---|---:|
| At the open | each session: up to 15 stocks that opened 4.5% or more up, 10 down | 26,572 |
| During the day | each session: up to 8 whose high was 4.5% or more up, 4 whose low was as far down | 17,831 |
| Papers | 500 results and 500 other news papers a year, whatever the stock did | 6,000 |

A stock can only be up 5% at some minute if its high is, so the second list shuts out none that was, except days with a stored price missing: those are in neither of the first two lists. Which of them count is read from the price at that minute alone. All three cost about 3,400 requests, half of the whole.

Judged: 20 cells, two questions each, once. A pass is a lead for a forward record, never a BUY.

## 5. The programs

| | |
|---|---|
| `src/lib/cause/minute.ts` | a stock-day's numbers from its minutes |
| `scripts/cause2-study.mjs` | the tables, and the one scoring |
| `scripts/cause2-second.py` | both again, in another language, written apart from the entries |
| `scripts/cause2-clock.mjs` | the count of section 1 |
| `scripts/cause2-made.mjs` | made-up minutes with a known start |

- 3,600 made-up stock-days (weekends, half days, both changes of the clock, thin stocks, moves given back, minutes with a price missing or nought): both programs gave the same numbers, 435,600 of them. One number changed by hand was caught.
- In a stock that trades nearly every minute, a sudden move put in at a known minute is found within 3 minutes in at least 9 of 10. In a stock that trades one minute in ten the middle error is 10 minutes, and it can be an hour: that is why thin days are not timed.
- Made-up stores with no lead, a lead of 3% and a loss of 3%: all 20 cells said "did not hold up", "goes on" and "gives back".
- The scoring refuses to run while a day of its lists is neither read nor set aside.

These trials say the programs do what the entries say. They say nothing about real prices.

## 6. Plan and brief for the next round: cause8

**Question 1: how do jumps with no paper begin?** 3,359 of 6,409 jumps have none; 2,033 have results.

1. Enter it first, expected answer first. The shares by kind of paper are already entered here; the comparison is not.
2. Shapes from the kept numbers, no new request: *at once* (two thirds of the move between two neighbouring times of the 11), *slowly* (no such step), *before the open* (half of it there at the first price). Beside them: where the start falls, and whether the burst of money came before it, with it or after.
3. Groups: no paper, results, other news. Beside each, the like stocks and ordinary days that moved 5% or more. Falls apart.
4. Say "no paper", never "no reason": a story, a newswire or a paper of another company may stand behind it.

**Power.** If 1 day in 6 is too thin, about 2,800 against 1,700 jumps remain. A share near 4 in 10 can then be told apart if it differs by about 4 points, about 6 if days cluster as they usually do. On the drawn days alone (about 270 against 200): 13 points.

**Question 2: what was left.** Entered here; nothing may be added. Order: `counts` (how many stand behind each cell), then the power of the paper cells written down, then `score` once, then the second program. Put 40 for this entry in `src/lib/sig21/study.ts` in the same commit. Smallest mean seen 8 times in 10 at the open, under the full correction: 0.4 points (up 5 to 10%), 0.9 (10 to 20%), 2.3 (20% or more).

**Sooner, on the drawn days.** List 1 is read first, about 20 runs. Then `describe` can be run on them alone: shares, starts, paper against price. Not `score`.

```
node --max-old-space-size=2600 --experimental-strip-types scripts/cause2-study.mjs describe <parts> <rows.jsonl> <out.json> <middle lead>,<ninetieth lead>
python3 -I scripts/cause2-second.py describe <parts> <rows.jsonl> <out.json> <middle lead>,<ninetieth lead>
```

The two leads come from `cause=spread` (`wireBeforeTheSec`).

**First thing to check:** how many days lie more than a point from the stored daily move. Some days have no stored open. They came into this list only through the papers and the big moves, and the minutes will give their true first price. (An earlier version of this page said that opens far below the close before are far more common than opens far above. That was wrong: it had counted missing opens as falls.)

## 7. Routes, in order

1. Merge and deploy (migration 0391, one new table).
2. `GET /api/jobs?cause=spread`
3. `POST /api/jobs?cause=minutes-enroll` with the gzipped list: 4,305 units, 69,031 stock-days, checksum `90754342…5d0927`. Then the same with `&go=1`.
4. `GET /api/jobs?mode=cause-minutes-on`
5. After two runs `GET /api/jobs?cause=minutes-status`
6. When list 1 is done: `GET /api/jobs?cause=minutes-part`, then `&after=` the last unit, until none comes.

## Changelog lines

- feature: A reader of past minute prices was built for our own research into what makes a stock jump. It is off, and no price is kept.
- data: Data status has a line for it.
- data: Past headlines come with the time of a half-hourly batch, not of the story. We no longer plan to time any of them to the minute.

## For the owner

| | |
|---|---|
| What you could notice | Nothing yet. No page changed. |
| What it costs | About 6,000 requests once, on the price key already in use; about 11.3 MB in the database. |
| What it will tell | Whether big jumps begin before the news, with it or after it, and whether anything was left once a person could act. |
| What I expect | That little or nothing was left after costs. |

## Not verified

- The count of story times is from 149 of 225 windows. How late a story is after its release has not been measured.
- No minute price was asked for, so the form of the answer is known only from the documentation and the probe of one fund on two days.
- Requests, hours and gigabytes are estimates.
- Companies that have gone are missing from the lists.
