# e2e14: data end to end, round 14 of 50 (2026-12-28). Open gaps 1 and 2.

Built on refs/remotes/origin/main b31e3eb7. Not advice: no orders, no sizing. No registration this round, no new host, no new
schedule, no migration.

## Changelog lines

- The Futures list no longer shows a wrong day change after a session ends. It is measured from the settlement kept while the contract traded, on a server's first answer too; when that settlement is not known the row says "since last trade".
- Commodities show no day change, and say why, when the settlement before the last session is not known yet.
- When we fix how a source is read, the figures already kept from it are read again within the collector's next runs, instead of staying up for as long as a week.

## Item 1: a future's day change after its session

**Cause.** While a session trades, Yahoo's previous close is the settlement before it, and the site keeps it. After the
session Yahoo gives the session's own last trade instead. A server that had not yet merged the kept settlements used the
prior daily bar, which can be another contract's (a roll) or another day's (a holiday), with nothing on the row to say so.

### How often and how far it was wrong

Measured from the live check's own saved reports (300 reports, 12-14 to 12-28, 115,200 futures rows; Actions run 52214248749,
`scripts/e2e14-futures-basis.mjs`; the site was not asked anything). "Right" is the median previous close implied by the rows
read while that session traded. Prices under 30 are left out: the shown rounding alone moves them.

| Session read after it ended | Rows | Said "since last trade" | Unlabelled, off by over 0.3 points | Futures hit | Runs hit | Median error | Largest | Wrong sign |
|---|---|---|---|---|---|---|---|---|
| 12-18 (roll week; before the 12-21 fix) | 14,932 | 2,304 | 5,776 | 38 | 74 of 88 | 0.82 | 8.23 | 1,032 |
| 12-22 | 2,092 | 534 | 306 | 9 | 19 of 25 | 4.55 | 19.86 | 139 |
| 12-23 | 1,144 | 310 | 148 | 5 | 19 of 23 | 6.67 | 8.44 | not counted |
| 12-24 (Christmas, then the weekend) | 15,666 | 3,982 | 951 | 16 | 79 of 80 | 1.02 | 6.61 | 81 |

After 12-24: Brent showed -2.99% (right: -0.26%), aluminium -4.78% (-0.42%), butter +8.40% (+1.79%), coffee -3.54% (-0.78%).
Micro gold read +1.22% on 247 of 304 rows where +0.78% was right. One run showed Brent at -0.58% and then -2.99%.
The same page views gave S&P, Nasdaq, crude and gold correctly.

### Fix

1. The daily bar is not used for this any more. A finished future is measured from its own kept settlement, else from its
   full-size or micro twin's for the same session at the same price, else the row carries `sinceLastTrade`. The 10-day
   daily-bar request to Yahoo that fed the old rule is gone, so a cold board asks Yahoo less than before.
2. The kept settlements are asked for when the outside reads begin. The answer never waits for them.
3. Outside the database window a new server reads `/api/quotes?futurebases=1`, which the edge keeps for two hours. It is given
   only from the stored row, never from one server's memory; otherwise 503, not kept.
4. The collector's nudge fills that address in each window. The market-hours refresh now merges the settlements it saw, inside
   the window only, so they are stored even if nobody visits.
5. A failed merge is tried again on the next read; one that never settles no longer blocks later ones.

### Every read path

| Path | Before | Now |
|---|---|---|
| Futures list, `board=futures` and `all`, the copies kept in memory and in kv | wrong bar, unlabelled | right, or marked; kept copies are corrected when served |
| Chart header, the Futures tab's tiles, lead line and up/down count | took the figure | header says "since last trade"; tiles show a dash; marked rows are not counted or ranked |
| Live poll (`s=`) and the live tile | Yahoo's own last trade, so 0.00% | no base, so "–" |
| Commodities (list, card, exports) | bar's step, sometimes a false roll join | kept settlement, else no day change and the words |
| Futures in context and other tab extras | read a 0% as a roll | marked rows are not used as prints; day change left out with the words |
| The assistant's market_board tool | no word | `changeBasis` says it is not a day change |
| `scripts` roll-clean direction record | reads the board | **left alone**: a registered forward record keeps its rule. Its rows will now see marked rows as about 0% |
| Desk: movers and watchlist rows, the 10-year note tile, the prices CSV | no word | **needs patch e2e14-c**; that file is also being edited by buys6 |

Alerts are sent for the board's signals, not for a future's day change.

### Tests

`src/lib/e2e14/futures-first-answer.test.ts` runs the path as the route does, with the 12-24 prices: a holiday, inside and
outside the window, slow copies, nothing kept, a Sunday open and a contract roll. On main's code 10 of 11 fail; the first
shows Brent at -2.99% where -0.26% is right.

## Item 2: parser versions

198 kept copies pass through a parser and one of the shared loaders: `feed:*` (all but the retired keys), `rates-extra:*`,
`hazards:*`, `weather-live:*`, `activity-index:*`, `market-wide:*`, `nass-qs:*`, `macro-extra:*` and `strategic:usaspending`.
They are listed, one line each, in `src/lib/parser-versions.ts`: a version and a hash of the parser's code.

- Each copy now stores the version that made it (`pv`). A copy without one counts as version 1.
- `parser-versions.test.ts` fails when the code behind a copy changes, however deep, and names the copy. The builder then says
  whether the figures read differently: `node --experimental-strip-types scripts/parser-versions.mjs --bump <key>` or
  `--same <key>`. Comments, spacing, refresh times and budgets do not count. **Every later round that touches a parser will meet
  this test.** It cannot tell a right answer from a wrong one: a builder who says `--same` for a real change defeats it.
- None of these copies keeps its raw answer, so there is nothing stored to parse again; the source is read again.
- **Found on the way:** four copies are read with "only if changed" requests (GISTEMP, ERA5, CPC's Nino file, the Chicago Fed
  labour file). When the source had not changed, the old parser's reading was kept for good, not for a day. After a version
  change the next request asks in full.
- Copies that add to their own history (Deribit and Bitfinex open interest, NBM text, crates, funding, the rotating keyed
  readers) get new rows from the new parser; rows already kept stay as they were read.

### Requests: the arithmetic

**This deploy: 0 extra on every host.** Every parser is at version 1, which is what copies without a version count as (tested).

**A later deploy that bumps a parser: 0 at the deploy, then at most one extra read of each copy.** Copies the collector keeps
warm are re-read only by its warm step, one job a lane on each half-hour run (58 jobs in feeds, 5 in bets, 2 in stocks). Other
copies are re-read when their page or step next asks. A copy read in the last half hour waits; a failed early read is not
repeated; pauses after a refusal, one request at a time per host, and each stored quota (`ingest/quota.ts`) apply as always.

If **every** parser were bumped at once, the extra reads, spread over about 29 hours in the feeds lane:

| Host | Copies kept warm | Planned reads a day | Extra, once |
|---|---|---|---|
| query1.finance.yahoo.com | 8 | 142 | 8 |
| markets.newyorkfed.org | 7 | 81 | 7 |
| api.fiscaldata.treasury.gov | 7 | 37 | 7 |
| www.deribit.com | 7 | 246 | 7 |
| api.weather.gov | 5 | 108 | 5 |
| api.eia.gov | 5 | 22 | 5 |
| api.exchange.coinbase.com | 5 | 240 | 5 |
| publicreporting.cftc.gov | 4 | 8 | 4 |
| the three Polymarket hosts, each | 4 | 128 | 4 |
| every other host | 1 to 3 | its own | the same 1 to 3 |

These count reads; one read of some copies is several requests (the commodity companies list is about 13 to Yahoo). One job's
requests are what it already sends when all its copies run out together. Readers with a stored quota take from it first and stop
when it is spent. Sleeper's players file is never read early: the source asks for one read a day. The board bulletin
(`feed:bp5-nbm`) keeps its once-a-day rule.

### Kept outside answers this does not cover

About 25 collector stores outside the shared loaders parse and add up in one step on their own schedule: attention, sentiment,
options activity and options big, analyst and insider lists, symbol directory, crypto developers, world indexes, growth and
revenue lag, day listings, company growth, stock packs and scans, weather boards, FX rates, odds and book lines. Most hold
history built over many days, so one version for the whole store would throw away or mix days. Not versioned; next round 1.

## Item 3: other answers given before their stored half is in

Swept every `void`, deferred read and memory-only store on the server. Two families work that way: coins (fixed in e2e13) and
futures (this round), the latter in three places: the board, the live poll and Commodities. All three are fixed. No other found.

## After deploy

| When | Read | Expect |
|---|---|---|
| After the first full window (minutes 00 to 10 or 30 to 40) past the deploy | `/api/quotes?futurebases=1` | 200, `rows` with about 60 futures, each `{session, prev, at}`; `s-maxage=7200`. 503 `no_settlements` before that is not a fault |
| Then, with the market shut (weekday 17:00 to 18:00 New York, or a weekend) | `/api/quotes?board=futures`, three times a minute apart | BZ=F, ALI=F, CB=F and MGC=F agree across reads; any without a settlement has `sinceLastTrade: true`; MGC=F within 0.05 points of GC=F at the same price |
| Same time | the same address outside the window | the same figures |
| One hour after | through CI: `select key, value->>'pv' from kv where key like 'feed:%' or key like 'rates-extra:%' or key like 'macro-extra:%'` | copies read since the deploy say 1; no other change in request counts |
| Next weekday session, one window after 13:30Z | `/api/warm` run's summary | "Database rows written: 1" on runs inside the window, 0 outside |

A contract nobody has read while it traded since the last roll stays "since last trade" until its next session.

## Not verified

- Nothing was read from the live site; the figures above are from saved reports and fixed tests.
- How often a first answer will find the kept settlements in time is not known. In tests the outside read takes 100 ms and the
  stored read 1 ms; a slow database gives marked rows, then right ones.
- Livestock and CME coin futures (LE, ETH, SOL) and hot-rolled steel showed 192 rows over 0.3 points out *within* their own trade
  date, on prints over an hour old. Which figure is right there could not be told, so it is not fixed.
- The parser test covers code, not a source changing its own format.

## Next rounds

1. Versions for the collector stores above, one at a time, starting with those that can be re-read whole (symbol directory, FX
   rates, world indexes).
2. The within-session differences on LE, ETH, SOL and HRC, from a day of stored prints beside CME's own settlement file.
3. After buys6 merges: patch e2e14-c, if it was held.
