# src21: seven small sources stopped, by the owner's yes of 2026-12-28

bp15 listed every outside host against its recorded terms check. The owner said yes to stopping seven small ones now and to adding permitted replacements. Yahoo and Nasdaq.com are not stopped: their replacements are prepared first and shown to the owner.

| Stopped | Record | What it fed | What a visitor sees |
|---|---|---|---|
| bea.gov | robots.txt disallows every path | release dates (GDP, personal income, trade), GDP and PCE questions | the calendar has no BEA lines; the question says why |
| cnbc.com | robots.txt disallows every path but for one search engine | two news feeds | fewer headlines |
| bankofcanada.ca | its terms page refused a builder | Canada's policy rate, rate questions | the rate comes from the other kept source where there is one; the question says why |
| cbssports.com | the publisher's terms forbid automated gathering | NFL role news | items from Google News only (register amendment, entered before the code) |
| federalregister.gov | showed a bot check to a builder | rules and notices naming companies | fewer items |
| boxofficemojo.com | terms forbid robots and scraping | box office questions | the question says why |
| billboard.com | terms forbid tools that aggregate or analyse | Hot 100 and Billboard 200 questions | the question says why |

All seven sit on the gate every server request passes (`src/lib/ingest/refused-hosts.ts`), so no reader, probe or retry can reach them. Question figures stored earlier are not shown (`src/lib/outside/stopped.ts`). The readers' code stays for now and answers as refused; it goes when a replacement lands.

## Changelog lines

- data: We stopped reading seven sources whose rules do not allow it or could not be confirmed: BEA, CNBC, the Bank of Canada, CBS Sports, the Federal Register, Box Office Mojo and Billboard. Some headlines, economic dates and entertainment figures are gone until we add permitted replacements.
- feature: The Swing tab folds away today's stocks from the two setups that did clearly worse than SPY in their own test. They are one tap away, and their full record stays on the page.

## Swing, in the same release

The owner also said yes to folding away the two setups clearly behind SPY. The page picks them from the stored history (both halves' t together at -2 or lower: pullback -6.3, relative-strength leader -3.0; the other three are within chance at that bar). Nothing about their rules, candidates or grading changes.

## Check after the deploy

1. The connection list shows each of the seven as "Not asked", with the reason.
2. The request tally shows no request to any of the seven after the deploy hour.
3. The Economy tab's calendar still shows Census, Labor Department and Fed dates.

# src21, part A: replacements for the seven stopped sources (2026-12-28)

Each candidate's robots.txt and terms were read once, plainly, on 2026-12-28 about 15:23Z, unless a date is given.

| Stopped | Replacement | robots.txt | Terms | Key | Built |
|---|---|---|---|---|---|
| bea.gov: release dates, GDP and PCE figures | FRED, api.stlouisfed.org | not read here: fred.stlouisfed.org is on the refused list for builders | the API's terms page is unread for the same reason; the site already uses this API with the owner's key for the Labor Department's dates. Whether those terms fit is the open question from the weak1 round | owner's existing key | yes, off until its dry read |
| bankofcanada.ca: the policy rate | Bank for International Settlements, stats.bis.org, table WS_CBPOL | on record since the market-wide round | on record: "allow download, display and redistribution for non-commercial purposes", with the BIS named | none | yes, off until its dry read |
| federalregister.gov: rules and notices naming companies | GovInfo, api.govinfo.gov, the daily issue the site already downloads | "User-agent: * / Disallow:" (every path allowed) | govinfo.gov policies page: government works are in the public domain; some documents can hold others' copyrighted material. Title, link, day and a short summary are kept | owner's existing key | yes, off until its dry read |
| cnbc.com: headlines | none found | | the official and licensed feeds already read stay | | no |
| cbssports.com: NFL role news | none found | | nfl.com's terms bar systematic retrieval (read 2026-12-27); nflverse is held already and carries no news text | | no |
| boxofficemojo.com: film totals | none found | the-numbers.com bars few paths, but its own comments say box office extractors are blocked | the address tried for its terms answered 404, so they are unread; treated as no | | no |
| billboard.com: Hot 100, Billboard 200 | none found | officialcharts.com is the UK's chart, another chart | not read | | no |

Also met: www.marketplace.org answered 403 to its robots.txt (CloudFront). It was asked once and is not to be asked again.

GovInfo was not found paused: the code pauses it for a day only after a refusal, it does not read at weekends, and bp15 counted 10 requests to it in the day to 2026-12-28 11:00Z.

The hosts bp15 found unchecked are in `hosts-checked.md`.

## What each replacement does

- BEA: twelve requests every 12 hours. FRED is asked what it calls each release and series, and nothing is kept under a number whose name does not match, so a wrong number shows nothing. FRED gives a day without a time: 8:30 a.m. Eastern is BEA's standing time, and the page says so. It feeds the Economy and Macro calendars, the stock event dates, and GDP and PCE questions. None of these gives a chance, and no running test reads them.
- Canada: one request every 12 hours. The BIS updates about weekly, so the rate shows its own day, is not shown past 21 days, and no rate gap is worked out from a day more than 11 days old.
- Federal Register: no new request. A new issue's documents enter the stored news under the source name `govinfo-fr` when they name a listed company or are a rule or proposed rule of a market agency, as before. Only issues at most two days old are used, so there is no backlog. The running news events record reads these rows, so its register amendment (`2026-12-28-src21-federal-register-source-amendment`) was entered before the code.

## Changelog lines

Only once each switch is on:

- data: The next dates for GDP, personal income and trade are back on the economic calendars, with the latest GDP and PCE inflation figures on questions about them. They come from the St. Louis Fed's copy, because the Bureau of Economic Analysis asks programs to stay off its own site.
- data: Canada's policy rate now comes from the Bank for International Settlements. Its table is updated about once a week, so the rate shows the day it is from.
- data: Federal Register rules and notices that name a listed company are back in the news, from the government's own GovInfo service.

## Check after the deploy

1. `mode=src21-dry&feed=bea&dry=1`: `ok` true, `left` empty, three releases with days ahead, three series. Then `mode=src21-on&feed=bea`.
2. `mode=src21-dry&feed=canada&dry=1`: `ok` true, `last` at most three weeks old, `steps` ending at the present rate. Then `mode=src21-on&feed=canada`.
3. `mode=src21-dry&feed=news&dry=1`: `ok` true, and the sample reads like the old items. Then `mode=src21-on&feed=news`. New rows appear with the next issue, on a weekday.
4. The day after: `feed:bea-fred` and `feed:bis-canada` are on time on the feeds page, and the request tally shows none to the seven stopped hosts.

## Not verified

- The FRED release numbers (53, 54, 51) and the series titles come from memory: the dry read is the check, and a mismatch shows nothing.
- Whether FRED lists 2027 dates for the three releases yet.
- The BIS answer for Canada alone over three years; the site reads the same table for all banks today.
- FRED's API terms (see the table).

# src21, part C: BBC, DefiLlama and the Michigan survey (2026-12-28)

From the terms already on record in this repo; no page was asked again. Nothing was stopped.

**BBC: our headline list probably does not fit; using it as a site feed needs the BBC's permission if the site counts as a business.** The BBC's terms (read for the betsmedia round, `research/betsmedia-sources.md`) ask for permission "For business use of our RSS feeds", and bar taking the feeds' metadata for computer analysis. The site reads one feed, BBC Business, for the News board: title, time and link, sorted by topic and shown for reading, never scored. Sorting titles by topic with a program is close to the second bar. For a personal site it would fit; the site has a paid data plan and a public address, so the safe reading is no. Choice for the owner: ask the BBC, or drop the feed. The Guardian, New York Times and official feeds already read stay.

**DefiLlama: our pages do not fit without permission.** Its terms (sections 8.4, 8.7 and 8.10, in `research/free-data-sources-2026-12.md`) forbid republishing in any form without permission. The Crypto tab and Today show its stablecoin supply, money locked per chain and exchange volume, coin pages show chain fees, and the sentiment page shows a stablecoin figure. Showing them is republishing, even with credit. Reading them for a private test would be a different use. Choice for the owner: ask DefiLlama, or stop showing the figures. No held source replaces money locked or exchange volume.

**University of Michigan survey: our use does not fit without written consent.** The record says the public site carries figures under a four-week embargo, and other reuse needs written consent. The site shows the monthly index and the inflation households expect on the Economy tab, Today and the sentiment page, credited by name. A credit is not consent. The code's own comment said that no terms page was found; the later check is the one to follow. Choice for the owner: ask the survey, or stop. FRED also lists the survey, but the same owner's rights apply there, so moving to FRED would not settle it.

# src21-b: Binance's data address stopped (2026-12-28)

`data-api.binance.vision` is Binance under another name. Binance refused this site as binance.com, so the standing refused-host rule covers it. 129 requests in the day to 2026-12-28 11:00Z.

**Does a running record or a grade read it? No.** No register entry names Binance. The three readers were:

| Reader | Where it showed | Stored or graded? |
|---|---|---|
| `outside/binance.ts`, the settling price on a question whose rules name Binance | the question's page | No: it gave no chance, and `outside-observe.ts` has no rule for it, so neither the outside marks nor the source record ever wrote a row from it |
| `outside/exchange-stats.ts`, one coin's 24 hours | the coin's page | No: kept in memory for a minute |
| `outside/exchange-board.ts`, every coin | the Crypto tab's table, and the Explosive tab's coin list, built in the browser | No: kept in memory for two minutes |

So no register amendment was needed.

**What changed.** `binance.vision` is gated in `refused-hosts.ts`, and all three requests are gone from the code. The Crypto table is Coinbase alone: coins only Binance trades, its columns, the exchange filter, the gap and its tokenised shares are gone. A coin's page shows Coinbase alone. The Explosive tab judges a coin by Coinbase alone, so a coin that trades mostly on Binance can drop below that tab's traded-money floor. A question that settles on Binance says its price is no longer read. No other exchange's price is put in Binance's place. Binance funding rates shown as Hyperliquid reports them stay: they come from Hyperliquid and are labelled so.

## Changelog line

- data: We stopped reading Binance's public data address, because Binance refused this site. The Crypto tab's coin table and each coin's page now show Coinbase only, and questions that settle on Binance's price say it is no longer read here.

## Check after the deploy

1. The connection list shows Binance as "Not asked", with the reason.
2. The request tally shows no request to data-api.binance.vision after the deploy hour.
3. The Crypto tab's table is headed "Every coin on Coinbase" and fills.

# src21-c: fewer requests to Yahoo (2026-12-28)

## Where the 126,535 came from

From the stored request tally at 16:45 UTC on 2026-12-28 (24 to 25 hours, partly a Sunday), the code, and this repository's own Actions runs. No page was opened and nobody was tracked.

| Asked by | Requests |
|---|---|
| `/api/quotes`: the board and the live price lane | 68,870 |
| Daily price charts | 20,378 |
| 15-minute Bitcoin card | 7,242 |
| VIX card | 6,513 |
| Currencies tab's closes | 4,062 |
| Everything else, the collector and grading included | about 19,470 |

**One full board refresh is 121 requests** (2,413 prices, 20 a request):

| Group | Prices | Requests |
|---|---|---|
| US stocks and funds | 1,110 | 56 |
| Ten foreign exchanges | 825 | 45 |
| Currencies | 234 | 12 |
| Futures, world indexes, yields | 134 | 7 |
| Coins priced by Yahoo | 110 | 6 |

(The groups are rounded up one by one, so they add to a little more than 121.)

**The flat rate is mostly our own checks.** The live check runs after every deploy and loads 261 pages at two widths. It finished 24 times in that window, about 20 minutes each, spread over day and night. One run's saved report (run 52325080038) counts what its 522 loads ask our own site for: 522 VIX cards, 523 Bitcoin cards, 1,566 charts and 1,427 price reads. Over 24 runs that is about 12,500 VIX cards, more than all 6,513 VIX requests in the tally. The market-hours refresh adds a whole-board read plus five board asks every five minutes while New York trades. So no visitor is needed to explain the rate. This does not show that nobody keeps a page open.

The tally is a floor: a server that ends before it writes its counts loses them (`net-meter.ts`). The live check alone asked for about twice the VIX reads the tally holds, so the real load was probably well above 126,535.

## What changed

1. **One read for all servers.** Each server kept its own board, and none of them kept the VIX card, the Bitcoin card or the charts. Now the site's edge keeps one copy of each, at `/api/quotes?copy=…`, and a server asks Yahoo only when there is none. No database is involved.
2. **Closed exchanges keep their last price.** It is read once at least 40 minutes after the close, then stands until the exchange opens. Hours and holidays are the ones the pages already use. An unknown exchange, or a weekday whose holidays are not published, counts as open. It is read again every 6 hours, for corrections and for special sessions no calendar lists.
3. **Ages are true.** Every copy carries the time Yahoo was really asked. The header's "Updated" and the price list's "read at" now show that time. Before, they showed when the page got its answer.

| Copy | Open market | After the close |
|---|---|---|
| Board, by exchange | 60 seconds, as before | until it opens, 6 hours at most |
| Daily chart | 15 seconds (was: every page load) | 1 hour at most |
| VIX card | 60 seconds; the card says when it was read (was: every page load) | the same |
| 15-minute Bitcoin card | 15 seconds, never past its window (was: every ask) | – |
| Currencies' daily closes | 5 minutes, as before | the same |
| Live price lane | 20 seconds, as before | foreign: until it opens; US: only from 8:40 PM to 4 AM New York and on days with no session |

A board made from copies is as old as its oldest live price, so sharing never adds to the minute.

**Not touched:** the collector's board, its 15-minute Bitcoin record (it now calls the direct read by name), grading, and every read made without the site's own address. The check that a big one-day move was seen twice now goes by the copy's read time, so one shared copy cannot confirm itself.

**One thing is older than before:** the last bar of a daily chart and the VIX figure were read on every page load and can now be 15 and 60 seconds old. The live price beside a chart is as fresh as before.

## Expected number

Worked out by replaying the same minutes (the 24 live checks and the market-hours refreshes) against the new rules, before anything was deployed:

| | Before | Expected |
|---|---|---|
| Board | most of 68,870 | about 21,400, plus about 2,400 because each deploy empties the edge |
| Live price lane | the rest of 68,870 | 5,000 or less |
| Charts, Bitcoin card, VIX, currencies | 38,195 | about 8,000 |
| Everything else | about 19,470 | the same |
| **Total** | **126,535** | **about 55,000** |

With a page open every minute of a whole weekday, one server used to need 174,240 board requests and each further server as many again. All of them together now need about 80,000.

Currencies (17,280 a day at one read a minute), futures and coins are still read every minute, weekends too: they have no exchange hours here to go by.

## Changelog line

- data: Prices of exchanges that are closed are now read once after the close and kept until they open, and all our servers share one read of each price list, chart and card. That cuts the requests we send to Yahoo by about half. "Updated" now shows when prices were really read.

## Check after the deploy

1. `/api/health?detail=1`, network block, once a full weekday has passed: `query1.finance.yahoo.com` lastDay **under 70,000** (expected about 55,000; it was 126,535). A day with fewer deploys should be lower still.
2. The same block: the four page functions in the table fall to near zero, because their reads now count under `api:quotes`. `api:quotes` itself should be under 45,000.
3. The market-hours refresh log: the five board asks after the warm read answer 200 with their usual row counts.
4. The next live check is green, and the Equity tab at night shows foreign prices as closed, not late.

If the total stays above 100,000, the edge is not keeping the copies: look at `x-vercel-cache` on two asks of `/api/quotes?copy=board:L` a few seconds apart.

## Not verified

- That the edge keeps these copies as its headers ask. It keeps the board's answers today (`STALE` in the refresh log of run 52340122956).
- Whether Yahoo changes a closed listing's previous close before its next opening. If it does, the held row keeps the last session's change until the opening.
- How the tally's undercount shifts now that fewer servers ask.

# src21-e: what the first dry reads showed (2026-12-28)

The three dry reads ran at 17:30 UTC on 2026-12-28.

**News: the links are right.** GovInfo's own record of an issue gives each document the address `https://www.govinfo.gov/app/details/<package>/<document number>` (saved copy: `src/lib/__fixtures__/govinfo/fr-package-mods.xml`), the same form as ours. No page was opened to check.

**Canada: the reason was thrown away.** The feed reader turns everything except a refusal into "nothing". The answer was not a 403, 418, 429 or 451, because those are printed as "refused". It could still have been a timeout, another status, a web page or a table of another shape. The dry read now gives, for each request, the status, content type, bytes and time, then what was missing and the first 160 characters.

**BEA: the request did ask for future days.** It uses `include_release_dates_with_no_data=true` from today on, the same request as the BLS reader. FRED answered with a list that held no day after today. The BLS reader met the same thing from 2026-12-15 (`research/sources3-feeds.md`), and the likely reason written there is that next year's schedule was not in FRED's copy yet. That is still not proven, so the dry read now also shows:

- how many rows the site's request got for each release;
- the latest three days FRED holds for it at all, past or to come;
- the same for the Consumer Price Index, asked the same way.

If the latest days are all past for every release, FRED has no 2027 days yet and asking differently will not help. If they include coming days, our request is at fault. The dry read is no longer "ok" while any of the three releases has no day after today, and it names them.

A dry read of BEA now makes 20 requests to FRED instead of 12. The collector's read is unchanged at 12.

## Changelog line

None: both feeds are off.

## Check after the deploy

1. `mode=src21-dry&feed=canada&dry=1`, once. A `refused`, or a `missing` that says "web page", means the BIS is out for this feed. Anything else: `met`, `missing` and `starts` say what to mend.
2. `mode=src21-dry&feed=bea&dry=1`, once: read `schedule`. Leave the feed off either way until the owner has answered on FRED's terms.

# src21-d: the plan for Yahoo and Nasdaq.com, and the side-by-side reader (2026-12-28)

The plan is `yahoo-nasdaq-plan.md`: one plain page, then the technical table. Nothing in it is switched.

**What it found.** US daily closes are the only large Yahoo use with a source we hold whose terms fit (Marketstack). Futures have no covered source. Alpaca, Coinbase, Kraken and Pyth are read today, but nobody has confirmed that their terms allow showing prices, so the plan does not count them as cover.

**What was built.** A reader that counts Marketstack's stored closes beside the stored Yahoo ones: missing stocks, close gaps, five-session return gaps. It is off, asks no outside host, spends no Marketstack request, keeps no price, and nothing else on the site reads it. When on, it runs inside the nightly reconciliation and cannot fail it.

**Found on the way: the BIS has not answered since 2026-12-22.** All 73 requests to stats.bis.org failed in the day to 16:45 UTC on 2026-12-28, 72 of them from the older central-bank feed (`market-wide:bis-cbpol`, last read six days ago). They are failures, not refusals. So the failed Canada dry read is most likely the host and not that feed's request. The dry read of src21-e will show the status.

## Changelog line

None: nothing a visitor sees changes.

## Check after the deploy

1. `/api/jobs?mode=src21-compare&dry=1`, inside the database window. `report.stocks.both` should be near 469, `report.sessions` should hold 30 days, and most of `report.closes.buckets` should sit in the first two.
2. If that reads well, `mode=src21-compare-on`. The morning after, `mode=src21-compare` shows one line under `kept.nights`.

## Not verified

- The reader against the real store: only against a test database. How long the read takes on 722,388 stored closes is not measured.
- How many of the 110 coins priced by Yahoo are on Coinbase or Kraken.
- Whether Marketstack's other foreign listings are the ones this site shows.
