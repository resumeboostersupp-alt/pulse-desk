# src22: what reads what, the list for rounds 23 to 40, and two new stored inputs (2026-12-30)

First of twenty source rounds. Three things: a map of every tab and open test against its inputs, a ranked list of free sources we do not read, and two readers built and left off.

Files: `map.json` and `map.md` (the map), `hand.json` (backups, kept by hand), `ranked.json` and `ranked.md` (the list), `map.mjs`, `reach.mjs`, `page.mjs` (the scripts).

## 1. The map

- 49 tabs, 336 open forward tests, 286 inputs. Run `map.mjs --write`, then `page.mjs`; edit only `hand.json`.
- 260 inputs have no backup anyone has written down. That count means nobody recorded one, not that each was checked and has none.
- "Reads" means the code can reach the input. A test that shares a file with others is counted for all that file reads, so tests per input are upper bounds.
- 97 open tests name no input the script could find. Their register entry says what they read.
- Ages are the site's own public answer of 2026-12-30 00:36 UTC. It covers the kept feeds; the age of stored tables is not in it.
- 15 kept copies have no feed rule, so the site's late-feed alarm may not cover them. They are marked "no feed rule" in `map.json`. Whether each has an alarm elsewhere was not checked.

What the map turned up:

| Found | Why it matters | For |
|---|---|---|
| The Fed retires the ready-made packages of its Data Download Program on 2027-03-31 and the pages on 2027-07-01 | `feed:fed-board-h41-h8` (Fed balance sheet, bank credit) reads three of them and will stop | round 26 |
| `market-wide:bis-cbpol` last read 2026-12-22 | All central banks' policy rates were 7 days late; Canada's own BIS reader was read on 12-29 | a fix round |
| `feed:sweep2-house-floor` failed 96 reads in a row | The House floor schedule was 2 days old | a fix round |
| Jobless claims newest week 2026-12-12; Senate trades 347 hours old | Both past their limits on the public health answer | a fix round |

## 2. The ranked list

`ranked.md` has the ranks, terms, limits and sizes. The short of it:

- **Option chains, weekly petroleum:** no permitted free source was found.
- **Coin open interest:** partly replaced; the CFTC feed below adds US-regulated contracts.
- **Bank of Canada:** the policy rate is replaced, the daily exchange rates are not.
- **Scoreboards:** football and hockey are covered; basketball and baseball wait for a key.
- **Cboe's terms:** our notes do not hold them. Unknown. Cboe was not contacted. Today's Cboe and OCC readers stay at today's pace by the owner's decision of 2026-12-29.

Several terms were read through a search engine's summary and not on the publisher's page: Australia, Sweden, Canada's weather service, Japan. Each is marked in the list and must be read on the page before a first call.

## 3. For the owner

| Source | Page | What it would give | What it needs |
|---|---|---|---|
| BALLDONTLIE | https://www.balldontlie.io | Scoreboards; the reader is built | a free account and key |
| Census Bureau | https://api.census.gov/data/key_signup.html | Retail sales, housing starts, durable goods as released | a free key by email |
| MET Norway | https://api.met.no/doc/TermsOfService | A forecast for Central Park, Midway and Austin | your acceptance of its terms, and a contact address |
| Bank of Japan | https://www.boj.or.jp/en/statistics/outline/notice_2026/not260218a.htm | Yen rates and prices | reading its notice; it may ask for a message to the bank |
| National Bank of Poland | https://api.nbp.pl/en.html | Zloty fixings and gold | written permission |
| Gas Infrastructure Europe | https://agsi.gie.eu | Daily European gas storage | a free account; its terms were not read |
| Coinbase, Kraken | their market-data terms | Years of coin prices to test on | your reading of whether we may keep and show them |
| CoinLore | https://www.coinlore.com/terms-of-use | Coin prices and exchange volumes | written consent |
| Coin Metrics | https://docs.coinmetrics.io | Nothing new: a reader runs already | a decision, because its terms now sit behind a sign-in |
| FRED | https://fred.stlouisfed.org/docs/api/terms_of_use.html | Nothing new: used with your key | a look at its terms, which no builder may open |

## 4. The two new inputs, both off

| | German weather service station forecasts | CFTC weekly positions |
|---|---|---|
| Key | `feed:src22-dwd-stations` | `feed:src22-cftc-history` |
| Gives | Daily high and low for Boston, Washington, Denver, Los Angeles, Miami and Philadelphia airports, up to three days ahead, with the service's expected miss | Open interest and the longs and shorts of dealers, asset managers and leveraged funds in 29 currency, coin and interest-rate futures since 2006 |
| Named use | A second, independent forecast to test for the temperature bets | The strategy map's empty cell for crowded positions in currencies, coins and bonds |
| Asks | 6 small files every 6 hours, one at a time, 2 seconds apart | 1 request every 12 hours; about 5 pages once, one each half hour, to fill the history |
| Terms | CC BY 4.0 with the source named (read 2026-12-30) | US government work, public domain (read 2026-12-30) |
| Published | The file's own time on the server | The CFTC's own stamp from the week of 2022-09-13 on; unknown before, so a study may use an older week only 7 days after its date |
| Table | `station_forecasts`, 2 to 4 MB a year | `futures_positions`, 3 to 4 MB once, then 0.2 MB a year |
| Backed up | Yes: the service keeps its files about two days | No: it can be read again |

Both register entries were committed before the code. No page, chance, rule or test reads either table. Migration `0368_src22_feeds.sql` only adds the two tables.

Compared before building:

- **CFTC:** 1,300 weekly rows of 2026 from its service against its own yearly file: 9,100 of 9,100 figures equal.
- **CFTC publication times:** a normal week comes out Friday 15:30 New York time. Weeks of the autumn 2025 shutdown came out up to seven weeks late. The test audit's rule that those weeks were known only from 2026-02-01 is on the safe side.
- **German forecasts:** 499 forecast hours against the airports' own readings, 259 different station-hours: 1.9°F apart on average. Philadelphia is closest (1.0) and Denver furthest (3.0). The 300 mark is met in pairs, not in different station-hours, because the service keeps no older files. These are readings from outside, not values the site holds; the dry read prints NOAA's highs beside the German ones.
- One airport's file, Austin (72254), is for another airfield about 12 km away, and Midway and Central Park have none. They are left out.

## 5. Turning them on, in this order

Database windows only (minutes :00 to :09 and :30 to :39 UTC), cron secret as usual.

1. Deploy with migration 0368 applied. Rebuild the strategy map (`scripts/sig21-map.mjs`) if the register test asks for it.
2. `/api/jobs?mode=src22-dry&feed=positions&dry=1`: expect `ok: true`, `leftOut: 0`, about ten weeks, and `heldSame` equal to `heldCompared`.
3. `/api/jobs?mode=src22-on&feed=positions`. The history fills over about three hours.
4. `/api/jobs?mode=src22-dry&feed=stations&dry=1`: expect `ok: true`, `missing: []`, 12 to 18 rows, and minutes to publish near 80. Read `beside`: German and NOAA highs should mostly lie within a few degrees.
5. `/api/jobs?mode=src22-on&feed=stations`.

If a dry read says refused, leave that feed off and write the host down. Off again: `mode=src22-off&feed=...`.

## 6. After-deploy checks

1. Before the switches: both feeds show as off, and no request goes to opendata.dwd.de except the connection check.
2. A day after: `/api/jobs?mode=src22-check` shows about 4 runs, 6 stations and `times_out_of_order: 0`; positions from 2006-06-13 to the newest week, `times_out_of_order: 0`.
3. After the next Friday 15:30 New York time: one new week for each market, with a publication moment that day.
4. Neither feed late on the health page after two days.

## Changelog lines

Only once each switch is on:

- data: We now keep the German weather service's forecasts for six US airports, with the time each came out. They are stored so we can test whether they improve the temperature bets. No chance uses them yet.
- data: We now keep every weekly count since 2006 of who holds currency, coin and interest-rate futures, from the US futures regulator. It lets us test whether crowded positions say anything about prices. Nothing on the site uses it yet.

## 7. Briefs for the next rounds, in outline

**Round 23, coins.** Use: coin tests hold only months of prices. First the owner's answer on the Coinbase and Kraken terms; without it, no new coin price source is permitted that this round could find. Meanwhile, with the CFTC history on: turn contracts into coins (`coinsOpen` in `src/lib/src22/positions.ts`) and compare with the exchanges' own open interest already kept. Look again at CoinPaprika and CoinGecko, whose free tiers bar showing figures again, though both are read today.

**Round 24, commodities.** Use: supply and stock figures for the commodity tests. Weekly petroleum has no substitute, so do not spend the round on it. Candidates: Drought Monitor by crop area since 2000; the CFTC's disaggregated report with its publication stamps, built like the feed here, because the site keeps only recent weeks; European gas storage if the owner opens an account. Elexon only with a named use.

**Round 25, currencies.** Use: a second official daily rate for each stored pair, and history long enough for the currency tests. Candidates: the ECB file since 1999, the Reserve Bank of Australia, the Riksbank. Each is fixed at its own hour, so compare at least 300 days with the Federal Reserve's H.10 and never treat a fixing as a close. Norway, Denmark, the Czech Republic and Poland wait for clear terms.

## 8. Not verified, and what went wrong

- Neither feed has been read from the deployed server. The dry reads do that.
- Robots files were not checked for most ranked sources; the list says so.
- The FCA's general terms and Cboe's terms are unknown.
- CoinLore was asked twice for data before its terms page was read. The page bars automated reading, so it was dropped and is not to be asked again without consent.
- Statistics Canada answered 403 to two page reads from this Mac. It is written down in the shared stay-off list. It was not added to the site's own block list, because that would also stop a deployed reader and that is not this round's call.
- Not done: a third and fourth source. Nothing else on the list was both ready and in need of nothing from the owner with a use as clear as these two.
