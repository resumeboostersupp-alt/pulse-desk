# weak48: what is held back, why, and what now waits less (2026-12-29)

The owner asked for nothing paused. This round shortens every wait that was longer than the site's own request to slow
down, where the stored evidence shows a plain rate limit. A bot check, a refusal in law (451), a terms hold, an owner's
stop and the refused list are not lifted. No live host was asked anything for this round.

## 1. news.google.com

The brief said one 429 on 2026-12-29 had stopped the reader for 7 days. The stored records say otherwise.

- The refusal behind today's hold came on **2026-12-22 at 19:07:23 UTC**. The same end time is already in the health
  files saved on 12-23 and 12-28. The hold is 14 days, not 7, and ends 2027-01-05 19:07:23 UTC. It was the second
  refusal on the reader's own ladder (7, 14, 28 days).
- Before it: a 429 on 12-08 at 09:32 UTC after a few hundred requests a day from four or five readers, and a 429 on
  12-15 at 18:01 UTC. On 12-22 it was the third request in about 65 minutes. Nothing has been asked since.
- **Not known:** the words of the answers, whether they held a bot check, and any Retry-After. None was stored. The
  host's robots.txt and terms are written down nowhere in this repository, and it is not asked from a builder's machine.

A plain rate limit therefore cannot be shown for the running hold, so **it keeps its end date**. For later answers:

| Answer | What the reader does |
| --- | --- |
| Plain 429 | Waits the host's Retry-After, else an hour, doubling to a day. Then half the usual number for 7 days |
| Bot check or 451 | Stays off until the integrator lifts it |
| Any other refusal | 7, 14, then 28 days, as before |

The words, type and Retry-After of each refusal are now stored. The reader asks at most 12 searches a day (48 before),
one every two hours; 6 a day for a week after a rate limit. The bet questions matter least and get none: Bing, Hacker
News and GNews cover them. The commodity watch and the NFL role news get up to 6 each. The cost: each of the 16
commodity topics comes round about every 2.7 days against a 2-day search window, and each NFL team about every 5 days
against a 3-day window, so some stories will be missed.

## 2. gnews.io

27 requests in the last kept day, 3 refused: "too many requests per second", with one request in our own minute's
count. Two server processes had asked together. They now take turns through one stored slot, 1.5 seconds apart, before
the day's quota is spent. A 429 is waited out for an hour, not for the life of the process.

## 3. Marketstack

All 3 refusals came from the stock page's live price (14 requests, up to three in a row). The jobs that asked 97 times
were not refused. The site asked for 60 seconds, but the whole step stopped for 10 minutes, which cut 4 stock runs short.
Requests now take turns across processes, 350 ms apart, and a 429 waits what it asks. The pause names the endpoint. The
second request in the row is probably the one refused; that is not proven. The plan's limit is unchanged.

## 4. Every other hold longer than the host asked for

Changed, because the answer only asked us to slow down:

| Reader | Before | Now |
| --- | --- | --- |
| Shared feed loader (about 187 feeds), 429 or 418 | A day of its own | Retry-After, else an hour doubling to a day |
| Bet news searches, 429 | 30 days | An hour, doubling |
| Alpaca news, 429 | 6 hours | An hour |
| GNews event search, 429 | Until the next midnight UTC | An hour |
| Guardian and New York Times, 429 | Life of the process | An hour, doubling |
| News pipeline and event-card feeds, plain 429 | 7 days, or until a person cleared it | The shared wait |
| FINRA short interest, 429 | 6 hours | An hour |
| Retry-After longer than a day | Cut to a day, so asked too soon | Obeyed, up to 31 days |

A 429 whose words show a bot check is now treated as a bot check everywhere.

Not changed: about 70 readers keep a private rule of 6 to 24 hours after 403, 418, 429 or 451 (the forward tests' price
readers, dividends, sentiment, Congress and Senate trades, launches, Tiingo, Etherscan, motorsport, basketball and NFL
lines among them). No plain 429 to any of them is in the kept records, so nothing is being lost today. Bovada stays off.

The SEC readers also keep one shared day after any refusal. The two on record (12-28 and 12-29) were 403s, not rate
limits, and about a dozen other places on the site count on that day, so it was left as it is.

Failures in the last kept day that are not holds: api.open-meteo.com 11 of 352, cdn.finra.org 6 missing files.

## 5. The forward weather log

Two entries were registered, each before its code.

- `2026-12-29-weak48-weather-forward-short-wait-amendment`: after a 403 or 429 from api.weather.gov the log stops for
  that run, waits at least an hour after a 403 (Retry-After after a 429), and asks again. A bot check, a 451 or any
  refusal by open-meteo.com still needs a person. It covers only refusals recorded after registration, so **a stop
  already on record stays until it is cleared by hand**. Missed days stay missing.
- `2026-12-29-weak48-weather-forward-acis-dry`: counts how often ACIS and the final climate report agree. It settles
  nothing and returns no reading, pick or price.

## 6. Four options tests with no new row since 7 or 8 December

One cause: `api.nasdaq.com` answered 403 to the deployed site on 2026-12-08 and is on the refused list. The owner chose
on 2026-12-24 to keep it held. It was not asked again and is not.

**The date to know: 2027-01-06.** Each entry says that if the host stays refused for 20 sessions, collection stops.
Counting 12-08 as the first session, the twentieth is 2027-01-06. Big calls is then reported on 2027-12-31, and IV rank,
skew and unusual clusters on 2027-09-30, as too few to tell, with what was counted.

No source the site reads gives the same figures:

| Source | Has | Why it is not the same |
| --- | --- | --- |
| Alpaca option chains (owner's key) | Bid, ask, volume, IV, greeks; the previous day's open interest from its contracts list | The free feed is "indicative": its quotes are derived, not the composite quotes the entries name, and its trades are 15 minutes late. Its terms for public display are unconfirmed in our notes |
| OCC daily volume (still read, 40 requests in the last kept day, none refused) | Volume per underlying | No strikes, quotes or open interest per contract. On the refused list, but the owner keeps this reader (2026-12-29) |
| Cboe delayed chains (cdn.cboe.com; 16 requests in the last kept day to this host for all uses, none refused) | Chains, 15 minutes late | The owner keeps today's readers (2026-12-29), and the four tests are not to be moved to them. The reader's own note says the chain's shape was never verified, and no terms for it are written down |

Every entry calls a changed input a new version needing a new entry, and old rows are never re-graded. So the tests
should keep saying: "Held, not failed: api.nasdaq.com refused this site on 2026-12-08." The Record tab now adds the
date their own rule ends collection. If the owner wants these questions answered, the way is new entries on Alpaca's
indicative feed, starting from zero rows, after its display terms are read. No registered entry was changed.

## Sources that stay off (for the owner)

| Source | Why | What we lose |
| --- | --- | --- |
| api.nasdaq.com | 403 on 12-08; owner 12-24: keep held | Option chains (four tests), analyst forecasts and targets, earnings-beat and growth records |
| news.google.com | 429 on 12-22; bot check not ruled out; until 2027-01-05 | Commodity and NFL role news searches |
| api.eia.gov, www.eia.gov | Owner pause 12-24 | EIA series and history; weekly gas storage still comes from ir.eia.gov |
| cbssports.com | Owner 12-28; terms forbid automated gathering | One sports source |
| bea.gov, cnbc.com | Owner 12-28; robots.txt disallows programs | BEA releases read directly; CNBC headlines |
| bankofcanada.ca, federalregister.gov | Owner 12-28; terms page 403; bot check | Bank of Canada data; Federal Register notices |
| boxofficemojo.com, billboard.com | Owner 12-28; terms forbid it | Box office and chart figures |
| barttorvik.com | robots.txt disallows the file | T-Rank line on college basketball |
| binance.com, binance.vision, api.bybit.com | Refused | Their prices and open interest; Deribit and Bitfinex carry open interest |
| cmegroup.com, betfair.com, metaculus.com, draftkings.com | Refused | Their prices, odds and forecasts |
| Bovada | Refused; off for good by its reader's rule | One set of prop lines |
| espn.com, cdn.nba.com | Refused | Scoreboards and predictors; NFL uses nflverse |
| gdeltproject.org, wikimedia.org, wikipedia.org, reddit.com, trends.google.com | Refused | News tone, page views, posts, search interest |
| apnews.com, www.globenewswire.com | 403 | Their headlines and press releases |
| gasprices.aaa.com | 403, accepted for good | Daily gas price; EIA's weekly average was the fallback and is itself paused |
| fred.stlouisfed.org, www.bls.gov | Refused; the keyed APIs are used | Little |
| stooq.com | Refused | Backup prices |
| cdn.cboe.com, theocc.com (marketdata.theocc.com) | **Not off.** They refused earlier and answer now. Owner 2026-12-29: today's readers go on, at today's pace, with no new reader. Any new refusal, rate limit or bot check stops every reader of that host until the integrator lifts it | Nothing today |
| mesonet.agron.iastate.edu, vlab.noaa.gov | Refused | Station archive (climate reports used), LAMP archive |
| site.financialmodelingprep.com | 403; terms for the owner to judge | Its company figures |
| tennisabstract.com, oui.doleta.gov | On the refused list 12-28 | Tennis ratings; weekly claims file |
| pyth-lazer-0.dourolabs.app | 429 on every kept request (34 of 34); held until lifted | One live price stream |
| www.theblock.co | Refused; one more try 2027-01-04 | Its headlines |
| data.sec.gov (some reads) | 403 on 12-28 and 12-29, a day each; words not kept | Company figures up to a day late |

Refused to a builder's machine only, and never read by the site or read by it separately: the rest of
`src/lib/ingest/refused-hosts.ts` (scope "builder machine"), plus nfl.com (terms), solana.com, marketplace.org, fema.gov,
services9.arcgis.com, congress.gov, coinbase.com's web pages, help.smarkets.com, gate.com, votehub.com, x.ai, oecd.org
and coingecko.com's web pages. No live figure is known to be lost to these.

## Changelog lines

- When a site asks us to slow down, we now wait as long as it asks, or an hour if it does not say. Several of our readers used to stop for a day or longer.
- Live stock prices and news searches now take turns, so two parts of the site no longer ask the same provider at once.
- Google News will be asked at most 12 times a day once its current pause ends on 5 January. If it ever shows a bot check, it stays off.
- The forward weather log now asks the Weather Service again after a short wait instead of stopping until someone clears it. Days it missed stay missing.
- Cboe and OCC figures stay on the site. If either turns us down again, we stop asking.
- The four options tests held since 8 December now say when their own rules end them.

## After the deploy

1. `/api/collect?only=host-pauses`: cdn.cboe.com and marketdata.theocc.com should not be listed. One that is has refused since the deploy, and its readers have stopped.
2. `/api/jobs?mode=weak48-acis-dry` in a database window: `both`, `same`, `different`, and `waiting`.
3. The daily request tally for gnews.io and api.marketstack.com: refusals should fall from 3 a day each.
4. The source watch: news.google.com is shown held until 2027-01-05 19:07 UTC, with the reader's reason.
5. If the weather log's record holds a stop from before 2026-12-29 21:46 UTC, it needs the existing clear route once.
6. After 2027-01-05: the first Google News answer, and its stored words if it refuses.

## Not verified

- No live host was asked. Every wait is proved with made-up answers only.
- What Google's refusals said, and its robots.txt and terms.
- Which Marketstack endpoint refused.
- The ACIS counts on the live store.

## Skipped as low value

- Rewriting the 70 private day rules, and the SEC readers' shared day, that no plain 429 has touched.
