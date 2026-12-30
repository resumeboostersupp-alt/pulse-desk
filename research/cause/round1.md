# Cause, round 1: the archive of past headlines (2026-12-30)

**Short answer.** The feed our market-data key reads may no longer hold the years this program needs. Its maker once wrote that stories go back to 2015. Its present pages name no first year, and two outside users wrote in November 2026 that the older supplier's stories have been taken away and that what is left begins on 29 April 2026. We have not asked the feed ourselves. A dry probe is built that settles it in 18 requests, and it must be run before anything else.

Everything else is ready and off: the reader, the days it asks for first, the proof of its times and the first rule against the program's main trap. No past headline has been read. Nothing was asked of the feed. Nothing here says what moves a stock.

Entry: `2026-12-30-cause1-news-archive-and-its-clock`, alone in its commit, written before the sample was drawn.

## 1. What the feed can give

Read on 30 December 2026 on its public documentation pages. No page refused. The terms pages were not opened (an earlier round met a refusal there).

| | What the pages say | Where |
|---|---|---|
| How far back | **Not said** on the present pages. An old launch post says 2015. | docs: historical news, news reference; blog |
| Who writes it | "One or more news feeds"; the source field says which. The old post names one supplier, Benzinga. The present example shows another, fiscal.ai, with a link to a third site. | the same; change note of 4 November 2026 |
| Stories a day | Not said now. The old post: 600 to 900 headlines a day. | blog |
| Fields | number, headline, author, made, changed, summary, text, pictures, tickers, source, link | news reference |
| Time made | "Date article was created". Nothing about when it was public. | news reference |
| Time changed | "Date article was updated". Only the last form of a story is given. | news reference |
| Order | By the time of **change**, not the time made | news reference |
| Start and end of a request | Both included. Whether they mean made or changed is **not said**. | news reference |
| Page | 1 to 50 stories, then a token for the next page | news reference |
| Pace | 200 requests a minute on the free plan, for the whole key | about market data |
| Newest 15 minutes | Not given without a paid plan, by the pages | news reference |

**What outside users say** (not checked by us, both read once):
- On the maker's own forum, 27 November 2026: the older supplier's stories have disappeared, live and past. No answer stands under it.
- A public page of another project, 26 November 2026: the maker's support said the older stories are removed for every account and cannot be restored. Only fiscal.ai is left, from 29 April 2026, 02:31 UTC. It counted 7,608 stories on 29 April, 5,350 on 30 April and 1,293 on 20 November.

If they are right, the program has eight months of headlines, not eight years, and from a supplier whose way of writing and timing stories nobody here has tested.

## 2. The probe

`/api/jobs?cause=probe` asks nothing and shows its plan, and what the live reader has stored of the same feed: stories a day, the sites they link to, how late we first saw them. With `&go=1` it asks once: the very first stories; one page of each year from 2015; two newer pages; one by ticker; and two days of a fund's minute prices, to see whether they answer. Two seconds apart. It gives times, numbers, tickers and source names, never a headline.

Each year's page runs from a Wednesday in March to the end of that year, oldest first. So an empty year shows as empty, and a feed that begins later in the year shows the day.

For 2023 and 2024 it asks one page each for the numbers only. The rule on the held-back years allows counts of what is held.

## 3. The reader, off

- **Order.** First the windows drawn by lot. Whole days only with a second switch, newest first: the newest stretch is the one that surely exists, new days join by themselves, and the days just passed fill what the live reader misses (it takes the newest 50 every 20 minutes).
- **Pace.** One request every 2 seconds, 30 a minute of the 200. A run ends when the feed says under 100 are left in the minute, so the live readers on the key have room. About 75 requests a run, a run each half hour inside the database window, one at a time.
- **Refusal.** After a 401, 403 or 429 it asks nothing for six hours. The live readers on the key pause too, by their own rule: one hour after a 429, six after the others.
- **Resumable.** A window left half read goes on from the last change time it saw. Stories met twice are joined by number.
- **Closed years** are not asked for, and Data status turns red if one is ever stored.
- **Before the probe** it does nothing. Windows the probe shows the feed cannot hold are never asked for and are "not held", never "no news".

**What is kept.** Number, time made, time changed, headline, at most 10 tickers and how many there were, source with the linked site, and the mark "talk of the move". A story with no US stock is counted, not kept. The headline has to be kept: rounds 3 to 8 sort by words, and any fingerprint made now would fix the rules before the 300 headlines are read. It leaves the site by one route only, behind the cron secret, for a folder outside the repository.

### Room and time (estimates, not counts)

| | Requests | Time | Room |
|---|---:|---|---:|
| Drawn windows since 29 April 2026 | 223 at least, likely 300 to 1,500 | 2 to 10 hours of half-hourly runs | under 5 MB |
| Drawn windows of the other open years, if held | 997 at least, likely up to 3,000 | up to 20 hours | under 10 MB |
| Every day since 29 April 2026 | 6,000 to 37,000 | 2 to 11 days | 30 to 190 MB |
| Every open day since 2015, if held at 600 to 900 a day | 40,000 to 60,000 | 11 to 17 days | 200 to 310 MB |

Room is reckoned at 100 bytes a story. Made-up headlines of like length took 43, but real ones repeat less. The upper lines rest on the outside counts above.

The database held 3,007 MB when read today, past the 2,000 MB at which the site's own check complains. What the plan allows is not visible to the site. So the table has room for 150 MB: whole days stop there, drawn windows at 180. Nothing is cut by itself. If room is short, the whole days are exported first and then thinned in this order: stories only about stocks the site does not list, then the oldest whole days. The drawn windows stay.

## 4. The clock

Bars, set before any story was read:

| Check | Against | Bar |
|---|---|---|
| A. The hour | The SEC's acceptance of results papers, on the right clock, by year, winter and summer apart | No shift fits best, at least 1.5 times as well as any whole-hour shift up to 6 hours either way; 40 papers a group |
| How many minutes off | The nearest story within the hour | said, not judged |
| B. The minute | The same release on the site's own newswire, matched by its words | 50 pairs; the middle one from 2 minutes before to 10 after; at most 5 in 100 earlier |
| C. Dated back | The order of the stories' numbers | at most 2 in 100 more than 30 minutes behind |
| D. How late we saw it | The live reader's own first sight | said, not judged |

A and C passed: that year may be used to the minute. A passed, C not: only stories that were not dated back. Otherwise by the day only. B speaks for December 2026 alone, because the site holds no older newswire.

A can prove the hour but not the minute, since the wire is often ahead of the SEC. It runs on the drawn windows only: a single day cuts off papers filed near its edges.

**Stories changed later.** We only ever see the last form. A story changed more than 60 seconds after it was made counts from the change for what it says. That it existed may be said from when it was made.

## 5. The days, drawn by lot

`src/lib/cause/picks.ts`, seed and rules in the entry. 1,320 moves in 1,220 windows.

| | Jumps held | Drawn | Falls held | Drawn |
|---|---:|---:|---:|---:|
| 29 April to 24 December 2026 | 1,147 | 300 | 854 | 300 |
| 2019 | 308 | 60 | 365 | 60 |
| 2020 | 1,225 | 60 | 910 | 60 |
| 2021 | 864 | 60 | 585 | 60 |
| 2022 | 743 | 60 | 715 | 60 |
| 2025 | 1,579 | 60 | 1,108 | 60 |
| 1 January to 28 April 2026 | 543 | 60 | 366 | 60 |

- Each comes with two like stocks (1,259 of 1,320 have them) and two ordinary days of the same stock from the same stretch (1,228 have both).
- The newest stretch comes first and is five times larger, because it is the one that surely exists.
- Falls are 15% or more under both SPY and the middle stock of the day. 321 steps close to a plain split were left out; some of those were real falls.
- Any part from the front is itself a fair draw, jumps and falls in turn.
- Today's companies only.

## 6. The trap, built in

`src/lib/cause/talk.ts`: a headline that says the price is moving, asks why, or lists movers is marked when it is stored. If it also gives a reason ("shares jump after the company reported") it has a mark of its own. Neither is ever news before a move. It is a first guess, tried on made-up headlines only. Round 3 tests it on real ones, and a better rule is written beside it.

## 7. Minute prices for round 2 (a plan)

The same key's past bars, by the documentation:

| | |
|---|---|
| How far back | "Since 2016" on every plan |
| Which exchanges | All US exchanges, if the end of the request is at least 15 minutes old (questions page). **Another page says only the IEX exchange is free.** The probe asks and settles it. |
| If only IEX | Not usable: about 2.5% of trading by its own page. A small stock would have empty hours. |
| Minutes | Stamped with their start. A minute without a trade has no bar. Trades outside opening hours are in them. |
| Renamed companies | The request can name the day the ticker is meant for |
| Page | 10,000 bars over all the stocks asked; the same 200 requests a minute |

Requests for the day before and the day, 4:00 to 20:00 New York time, 1,920 minutes a stock at most:
- the drawn windows with like stocks and ordinary days, 6,247 stock-windows: about 1,200 to 2,400
- all 6,435 jumps alone: at most 6,435, about 3.6 hours at 30 a minute

What to keep on the site, one row a stock-window: the close before; the first and last price before the open; the open; the price after 5 and 60 minutes and at the close; the minute a quarter, half and three quarters of the move was there; the first minute trading was ten times its usual; dollars traded in each part. About 200 bytes, under 2 MB in all. The bars themselves stay in a folder outside the repository.

**This does not wait for the headlines.** The SEC's minute is held for every open year. "Was the price or the paper first" can be answered for the jumps with a filing even if the old headlines are gone.

## 8. Expected and found

Nothing found yet. Expected, from the entry: no story before 29 April 2026; times in UTC, the middle story within 10 minutes after the SEC; at least 1 story in 20 dated back; talk of the move 5% to 15% of all stories.

## 9. Brief for cause2: the clock, and when the move began

1. **Read the probe first.** Whether there are stories before 29 April 2026 decides the round.
   - *There are:* go on as the program says.
   - *There are none:* say it at the top. The drawn windows of the last stretch are the sample, 300 jumps and 300 falls. Rounds 3 to 13 on headlines then speak of eight months from one supplier and say so beside every figure. Round 14 cannot test headlines in 2023 and 2024, because there are none. Bring the owner the choice in section 10.
2. **Judge the clock**: `/api/jobs?cause=clock` when the drawn windows are done, then once. The bars stand. Write what each year may be used for.
3. **Minute prices.** If the probe's two days answered: build the reader of section 7, off, on the same asker (`feed.server.ts`), after the headlines, never beside them. If it says 403: stop, no other route, and round 2 works from daily opens.
4. **Register before any bar is read.** For the drawn jumps, falls, like stocks and ordinary days: what share of the day's move was there before the open, 5 minutes after it, after an hour, at the close; and the first minute that counts as "the move began" (suggested: the first minute after which the price stays beyond a quarter of the day's move; say what is done with a stock that hardly trades). Expected answer first.
5. **Then the SEC's minute against that minute**, in every open year, for jumps with a filing: paper first, price first, or within 5 minutes. A wire story is often ahead of the paper, so "price first" may only mean the wire was first. Say so.
6. **No headline is sorted yet.** That is round 3, on 300 or more read and labelled first. Do not look at the marks by outcome before then.
7. Nothing after the day is read. 2023 and 2024 stay closed. No outcome of an open forward record.

## 10. If the older stories are gone

| Way | What it gives | What it costs |
|---|---|---|
| Go on with what is free | The SEC's minute and minute prices for all open years; headlines for eight months | Drug decisions, contracts and analyst changes only since April |
| Buy an archive of past headlines | The program as written | A price and terms nobody here has looked up; the owner's choice |
| Keep collecting | Grows by a day a day; cannot be taken away again | Room |

The first and the third can go together, and that is what I would do.

## Changelog lines

- data: We are building a store of past news headlines, for our own study of what makes a stock jump. It is off, and no headline from it is ever shown.
- model: Before reading any past headline we fixed which days to look at, by lot: 660 jumps, 660 falls, similar stocks and ordinary days. A story written because the price moved will never count as its cause.

## For the owner

| Question | Answer |
|---|---|
| Can we see what the news was before each jump since 2019? | Perhaps not. The free feed may have lost everything before 29 April 2026. One short check will tell. |
| What if it has? | We can still time prices against company filings, to the minute, for every year. Headlines would cover eight months. |
| What is new? | The days to look at are drawn, and the guard against "news" that only reports the jump is in place. |
| Can you act on this? | No. It is groundwork. |

## Requests and storage

To the feed: none. To our own site: one read of the database's sizes, inside the window. Outside: about 20 public pages, mostly the feed's documentation; two of its addresses did not exist. Migration 0386, one table, empty. A file of names and days, 104 KB, no price.

## Not verified

- How far back the feed goes, and every count of its stories. All of it is from others' pages.
- Whether our plan may store the headlines for research. The terms could not be read earlier and were not tried again.
- Whether past minute prices from all exchanges are free: two pages disagree.
- Whether a request's start and end mean the time made or changed. The probe counts stories made before its start, which will show it.
- The probe, the reader and the clock check have only run on a made-up feed and store.
- The list of falls has not been checked by hand or by a second program.
