# Audit: Kalshi, Polymarket, Both exchanges, Economy, Politics, Weather, NFL, NFL props, News (2026-12-05)

Read-only audit of HEAD (`706bf06`). `src/lib/bets.server.ts` is being edited in the working tree by another builder. It was judged at `git show HEAD:src/lib/bets.server.ts`, so line numbers below are HEAD's. `npx tsc --noEmit` reports no errors in any file of these tabs. Every finding below was read in code. None was observed in production data.

Tab wiring: `desk.tsx:801-862`. `refresh()` (`desk.tsx:193-326`) loads every one of these feeds once, on page load or the manual refresh button. Only prices and BTC poll (`desk.tsx:417-433`). Kalshi, Polymarket and Both are `BetsPage` (`bets.tsx`), which re-reads every 60 s.

## 1. Bugs, ranked

### Critical: a wrong number or grade is shown, or data is lost

| # | Where | Scenario | Fix |
|---|---|---|---|
| C1 | `bets.server.ts:319,328` (HEAD), `bets-guard.ts:226`, insert `:343` (`on conflict do nothing`) | Polymarket grading asks `/markets?closed=true&id=…`, then marks **every id in the batch** as answered (`:328`), including ids that did not come back. Take a market whose end date has passed but which is still open or not yet listed as closed. That happens for "by date" questions and for slow resolutions. The query does not return it. Fourteen days after its stored close, `gradeRows` writes it as void. The void row is permanent: it is never asked again, and it drops out of `betRecord` and the outside ledger. The Kalshi path (`:309`) does the same for any ticker missing from the answer. | Add to `answered` only the ids present in the response body. Ask Polymarket without `closed=true`, and treat `closed:false` as "not yet". Make a void row re-checkable: keep `yes=null` with `checked_at`, re-ask voids weekly, and upsert when a result appears. |
| C2 | `bets.server.ts:259-262` (bet_marks `closes_at` is frozen at mark time); `outside-ledger.server.ts:118` writes the **question's** close (`bet-detail.server.ts:120-128` = the earliest open outcome) on every outcome; due rule `bets.server.ts:283-286` | A bet becomes "due" at a stale or question-level close. Example: a Kalshi field whose outcomes close on different dates, or a market whose close was extended after it was marked. It sits in the "waiting to grade" count, which is the likely shape of the **8 Kalshi bets awaiting grading**. If the real close is more than 14 days later, C1 turns it into a permanent void. | When building the due list, join to the live `bets.closes_at` where the bet is still stored, and write each outcome's own `closes_at` into outside_marks. Never void while the exchange reports the market as open. |
| C3 | `ledger.server.ts:524-536` (`gradeCrowd`) | A failed fetch leaves `market` undefined, so it falls into the "no yes/no" branch. Every crowd row more than 14 days past due is then settled `hit=null`. `kalshiGate` throws for every ticker while Kalshi is cooling off after a refusal (`ledger.server.ts:29-34`). One refused run therefore voids the whole backlog older than 14 days on the Weather, Economy, Politics and Props records. | On `failed`, `continue` without settling. Void only when Kalshi answered and its status is final with no yes/no. |
| C4 | `ledger.server.ts:125-129` writes the 5 displayed rungs of an Economy ladder; `pick-record.ts:79-81` scores the highest-priced row as the "crowd pick"; the card shows the implied middle (`econ-pick.ts:38-40`, `desk.tsx` EconPicks) | Example: a CPI ladder priced 0.92 / 0.75 / 0.55 / 0.30 / 0.10. The scored "crowd pick" is the 0.92 rung, which is nearly always right. So Economy's PickScore ("Crowd pick right N%", `desk.tsx:3875-3890`) measures a pick that the page never shows. Politics has the same problem: `kalshiPolitics` (`odds.functions.ts:168-186`) does not check `mutually_exclusive`, so for an event made of independent yes/no markets the "likeliest outcome" is meaningless. | Write a ladder as one row: the crowd middle and our middle against the released value. Or store `exclusive`/`ladder` in `detail` and have `pickRecord` score only one-winner events. |
| C5 | `desk.tsx:4647-4650`; `ledger.server.ts:93-98` | The NFL card says the bookmakers' consensus "is our pick for the game; it is being scored against the crowd". No code stores `game.books`: `collectNfl` writes only ESPN's `homeWin`, and nothing else reads `bookLine` into `estimates`. The copy claims a record that does not exist. | Write a `game-books` estimate beside `game` in `collectNfl`, or drop the sentence. |
| C6 | `desk.tsx:4656`; `ledger.server.ts:56-57,85-91` | The page says "The picks as they stood before kickoff are on the Record tab". In fact `collectNfl` writes `nfl-top` and `game` rows the **first** time a game is `pre` (often the Tuesday after the previous week ends), and `on conflict do nothing` keeps that first row. A player ruled out on Friday stays as the recorded pick and is graded a miss. The line is also the Tuesday price. | Re-write (upsert) pre-game rows on every run until kickoff minus 1 h, then freeze them. Or slot by `kickoff` and keep only the last row before it. |

### High: a crash, a blank page, or stale data shown as fresh

| # | Where | Scenario | Fix |
|---|---|---|---|
| H1 | `bets.functions.ts:~90-96` (`loadQuestions`); `bets.tsx:182-186,464` | Any query error, such as a statement timeout or a Neon hiccup, is returned as a **resolved** `unavailable: message` with `rows: []`. BetsPage then replaces the list on screen and says "No database is attached, so bets cannot be stored." The once-a-minute tick can wipe a working list this way. | Return `unavailable` only when there is no database. For a failed query, throw (the client's `.catch` keeps the old list) or return a separate `failed` flag. |
| H2 | `bets.tsx:205-216`; `bets.server.ts:594-598` | `liveQuotes` returns `{price:null}` when the book is empty right now. The page counts that row as live (`quoted.add`) but shows `quote.price ?? o.price`, which is the **stored** price, with no "stored price" badge. | Count a row as live only when `quote.price != null`. Otherwise leave it marked as stored. |
| H3 | `weather.functions.ts:153-180`, `odds.functions.ts:139,241-245`, `props.functions.ts:61-71` | A partial failure is cached as fact. A Kalshi "queue is full" (`bets-guard.ts:37-46`, 8 s cap) or cooling-off error inside one city, series or page is swallowed. If any other part loaded, the result is cached for 10, 15 or 20 min. Weather then says "No open contracts with a tight quote right now." (`desk.tsx:3628`), Politics says "Nothing loaded from Kalshi.", and Props shows truncated ladders. | Cache only complete reads, or keep a per-city or per-series `failed` flag that the page shows ("not read just now"). Use a short TTL after a failure. |
| H4 | `desk.tsx:411-433`; loaders cache 5-20 min | Weather, Economy, Politics, Props, NFL and News carry no read time and never refresh while the page is open. "at today's prices" can be the server's cached copy (up to 20 min old) plus however long the tab has been open, possibly hours. | Return `readAt` from every loader and print "Prices read 14:05". Refetch on tab focus when the data is older than the loader's cache. |
| H5 | `weather.functions.ts:124-132`, used at `desk.tsx:3631-3645` | A one-sided wide quote such as bid 0 / ask 0.99 becomes `p = 0.495` with `loose: true`. That row can become `crowdTop`, so the card says "Crowd pick: 50° to 51° — 50% at today's prices", and the Recommend box is built on it. Bid 0 / ask 0.6 gives "about 30%". | Never pick a `loose` row as `crowdTop` or `oursTop`. Show it in the table only. Or price it as Kalshi's own last trade clamped inside the quote, as `quoteOf` does. |
| H6 | `ledger.server.ts:835-891`; `routes/api/tick.ts:22-24`; `ledger.server.ts:813` | `runCollector` has no deadline, and its graders (`grade crowd`, `grade nfl`, `settle weather forward`, …) run **last**. If the collect steps take most of the 270 s tick, the host kills the run before the graders, and `runBets` gets no time: "grading skipped: out of time". The result is a backlog that grows quietly. | Give each step a share of a deadline, as `runBets` does. Run the graders before the slow collectors, or under their own claimed turn. |
| H7 | `odds.functions.ts:99-153` | `loadEconomy` is a serial loop over 10 series. Each series makes a Kalshi call (paced at 400 ms), then `econReads` (up to 10 s), then `modelReads`, one after the other. A cold cache takes tens of seconds. If the function times out, the client shows "No economic contracts loaded" in red. | `Promise.all` the series (the Kalshi queue already paces them) and cap the whole read. |

### Medium

| # | Where | Scenario | Fix |
|---|---|---|---|
| M1 | `ledger.server.ts:135` | `forecast.day < day` compares the station's **local** event date with the **UTC** date. During US daytime, today's contracts (a day already under way, where the crowd can see the thermometer) are written as forecasts unless they are priced ≥0.9. Every one of these rows is included in Record's `crowd.paired` Brier comparison (`ledger.server.ts:998-1017`, which reads all rows and counts each contract once per day), so the comparison is tilted toward the crowd. | Skip `forecast.day <= stationLocalToday`. |
| M2 | `ledger.server.ts:138` | Loose ranges are left out of the weather crowd rows. A station-day's winning range can then be missing, so in `pickRecord` both picks come out wrong and the record leans toward ties. | Write loose rows with a `loose` flag, or skip the whole station-day when any range is loose. |
| M3 | `weather.functions.ts:63,85` vs `weather-forward.server.ts:104` (`stdZone`) | The live Weather model and its station-bias correction use Open-Meteo `timezone=auto` (local **daylight** time). Kalshi settles on the NWS climate day in **standard** time, and the forward log already uses standard time. From March to November the hour between 00:00 and 01:00 daylight time lands in the wrong day. KNYC lows are the most exposed. | Pass the fixed standard-time offset, as the forward log does. |
| M4 | `ledger.server.ts:558` | `gradeNfl` never voids. A postponed or cancelled game never reaches `completed`, so its rows stay open forever at the head of `openOf(…,120)`. | Void after 7 days past due. |
| M5 | `ledger.server.ts:517-520` | `gradeCrowd` takes the 400 oldest open rows by `due_at` and asks about only the first 60 tickers. Tickers that are unsettled but under 14 days old are asked again on every run. More than 60 of them starve every newer row. | Add a `last_checked` time and order by it, or skip tickers checked in the last hour. |
| M6 | `ledger.server.ts:155` | A Politics crowd row's due time is the event's **earliest** close (`odds.functions.ts:181`) for every outcome. Outcomes that close later are asked too early. With C3, they are voided 14 days later. | Use each market's own `close_time`. |
| M7 | `odds.functions.ts:162`, `props.functions.ts:61` | The Kalshi `cursor` is put into the URL raw, while `bets.server.ts:58` encodes it. A cursor containing `+`, `/` or `=` breaks the next page. The error is caught and the list is silently truncated (Politics) or ladders are cut in two (Props). | Wrap the cursor in `encodeURIComponent`. |
| M8 | `odds.functions.ts:159-166` | Politics reads at most 6 × 200 **unfiltered** open events, then filters by category. Which political markets appear, and "busiest today", depends on what lands in the first 1,200 events, which are mostly sports. | Read from the stored `bets` table (categories Politics, Elections and World, ordered by `volume_day`), which already holds the whole Kalshi list. |
| M9 | `bets.server.ts:1294` (HEAD) | The Kalshi field rule `sum(price) between 0.6 and 1.25` turns 2-3 open rungs of a ladder (for example 0.6 + 0.25) into a one-winner "field". The higher rung is then listed as the front-runner, and the "sure" ranking uses it. | Trust `mutually_exclusive` only, or exclude events whose outcomes parse as rungs (`rungOf`). |
| M10 | `bets.tsx:182-189,203-226` | Every 60 s the stored page replaces the live one: `liveRows` and `liveAt` are reset. For the length of the live call, rows show stored prices without the "stored price" badge, set-aside settled rows reappear and vanish again, and the header line flips. | Keep the last live overlay until the new one arrives, and apply the settled filter to the stored page too. |
| M11 | `props.functions.ts:33,51`; `nfl.functions.ts:122` | The props cache (10 min) is built on the NFL cache (5 min). A game that kicked off up to about 15 min ago is still listed under "have not kicked off", with pre-game prices. | Also filter rows by `when > Date.now()` at read time. |
| M12 | `bets.ts:103`; copy at `bet-detail.server.ts:142` | `kalshiFee` returns the unrounded `0.07·p·(1−p)` (1.75¢ at 50¢). I believe Kalshi rounds its fee **up to the next cent per order**, but I could not confirm that here because network requests were off limits. If it does, a 1-2¢ "after fees" gap in BetGaps can be negative on small sizes. | Check the rule against Kalshi's fee schedule, then apply `ceil(100·fee·contracts)/100` per order in the gap math and the copy. |
| M13 | `bets.server.ts:281-289` (HEAD); `outside-ledger.server.ts:157-170` | The grading queue unions **all** of `bet_marks` and `outside_marks` on every run, with no lower bound on `closes_at` (the health copy of the same query is bounded). `readRecord` pages through the whole of `outside_marks` on every call. Both grow without limit. | Bound by `closes_at > now() - interval '30 days'`, as `bets-health.server.ts` does, and keep a running summary of the record. |
| M14 | `bets.server.ts:233-240,1391-1398` (HEAD) | The list's statements run one after another, and every page view recounts facets over the whole table. There is no `(venue, event_id)` index. **In progress**: the working tree (`listFacets`, `Promise.all`) and `migrations/0017_bets_event_index.sql` address this. Recheck once that is merged. | Already being fixed. |

### Low

| # | Where | Issue / fix |
|---|---|---|
| L1 | `bets.tsx:468-469` vs `:336`, `bets.server.ts:16` | The empty-state copy says the list fills "every fifteen minutes"; the list is refreshed every half hour (`BETS_EVERY_HOURS = 0.5`), as `:336` already says. Fix the copy. |
| L2 | `desk.tsx:3610-3611` | "834 station-days … 273 … 373" is typed into the copy. It matches `weather-pick-results.ts` today (123+150, 185+188, admitted 834), but it will drift when the test is re-run. Compute it from `weatherPick`. |
| L3 | `odds.functions.ts:69-75` | The comment says "else the last trade", but the code returns null. |
| L4 | `bets.ts:121` (spread ≤0.20) vs `weather/odds/props` (≤0.10) | The same Kalshi market can show a different chance on the Weather tab and on the Kalshi tab. Use one rule. |
| L5 | `bets.server.ts:1398` (HEAD) | Category chip counts include closed bets; the list excludes them. |
| L6 | `market.functions.ts:401-405` | `loadEvents` throws on a fetch timeout instead of returning `[]`, and has no cache. Every page load fetches the BBC feed again. |
| L7 | `desk.tsx:4521` | A failed manual refresh hides an NFL board that had already loaded. Show the error above the board instead. |
| L8 | `props.functions.ts:38-43` | Player logs are keyed by name only, so two players with the same name are merged. Games in which a player recorded no line are missing, which inflates his "Season avg" and the model. |
| L9 | `ledger.server.ts:570-573` | When two players tie on points in a game, the hit depends on sort order. Count a tie for the top as a hit. |
| L10 | `desk.tsx:3836-3851` | `pickTallies` is a module-level promise that is never refreshed, so PickScore stays as of first load for the whole session. |
| L11 | `weather.functions.ts:141-144,154-175` | `members: await …, misses: await …` run one after the other, and each city's Kalshi and NWS calls are serial too (about 35 sequential requests on a cold cache). Use `Promise.all`. |
| L12 | `events.ts:63-66` | `moneylineChance("EVEN")` gives null, so an even-money game shows no win chance. Map "EVEN" to +100. |

## 2. Data quality

**Figures that can be silently wrong**
- Recorded grades: C1-C3, M4 and M6 can write or withhold grades without telling anyone. Nothing in the health picture separates "void because the exchange said void" from "void because 14 days passed".
- Economy and Politics PickScore: see C4. The score is not for the pick on the card.
- NFL Record: see C6. The recorded picks and line are the first sighting, not the ones at kickoff. The NFL page's own "how often the top pick was right" table comes from `nfl-season.ts` (a backtest), not from the forward record.
- Weather crowd % on a loose range (H5). Model-days shifted under DST (M3). The page's NWS number uses UTC `validTime.startsWith(day)` (`market.functions.ts:708`), while the forward log uses `gridTemp(…, tz)`, so the two NWS figures can differ for the same day.
- The Politics "Gap" column compares a Kalshi tight-quote mid with a Polymarket mid, or Polymarket's `outcomePrices[0]` when its quote is wide (`odds.functions.ts:203-209`). That fallback can be stale.
- Props "Season avg" and the model's chance (L8). Kalshi field misclassification on the exchange tabs (M9).
- Record's crowd `paired` Brier counts every contract once per collection day and includes same-day weather rows (M1). Contracts that stay listed longer weigh more.

**Figures with no read-time stamp** (all should carry one)
- Weather: crowd %, "ours", NWS °F, closing times. Cached for 10 min, then held on the client indefinitely.
- Economy: rows, crowd middle, outside reads (the reads do carry their own `asOf`). Cached for 15 min.
- Politics: both venues' prices, the matched gaps, source chances. Cached for 20 min.
- Props: crowd and ours, the "Player histories run through week N" line. Cached for 10 min.
- NFL: line, total, win chance, bookmakers' consensus, injury flags. Cached for 5 min. `builtAt` is shown for the season file only.
- News: headlines show their `pubDate` but no fetch time.
- PickScore tallies on Weather, Economy, Politics and Props: no "as of".
- The Kalshi, Polymarket and Both tabs **do** stamp the stored list (`asOf`) and the live check (`liveAt`). H2 and M10 are the gaps in that.

## 3. Upgrades per tab (S/M/L)

**Kalshi / Polymarket / Both exchanges**
1. Fix H2 and M10 so "live" means live. Show the live quote's own time on each opened row. (S)
2. Lead each row with the pick plus what it costs and pays ("Yes 72 in 100: costs 73¢, pays 27¢"), from the `top_ask`/`top_bid` already sent. (S)
3. Add a 30-day sparkline per row from `bet_marks` (one price a day is already stored). (M)
4. Put the graded record in the header, from `betRecord`: "N settled; the favourite won X% at an average price of Y". It is currently three folds down. (S)
5. At 375 px, turn the six order chips into a `select` and keep the subject chips scrolling. The star and the row button already meet 44 px. (S)

**Economy**
1. Load the series in parallel (H7) and stamp the read time. (S)
2. Lead each card with the release time as a countdown and the crowd middle, next to the previous release's actual value (the BLS/BEA/FRED readers in `src/lib/outside/` already fetch them). (M)
3. Draw the whole ladder as a small cumulative chance curve rather than 5 rows. (M)
4. Sort and filter by "releases this week". (S)

**Politics**
1. Source the Kalshi side from the stored `bets` table (M8). That gives the whole list, the stored volume and the stored refresh time. (M)
2. Sort "Same names on both venues" by the largest |gap|, and show each venue's 24 h volume beside the gap. (S)
3. Label events that are not one-winner as "separate yes/no questions" and leave out their "crowd pick" (C4). (S)
4. Stamp the read time, and collapse the source detail into a Fold on mobile. (S)

**Weather**
1. Open with a one-row-per-station summary: station, day, crowd favourite with its %, our range, the NWS °F, the close countdown. Move the methodology paragraphs into a Fold. (M)
2. Never pick from loose rows (H5), and grey loose rows out in the table. (S)
3. Show the read time and refetch on focus (H4). (S)
4. For each station, the last 14 days of forecast vs the climate-report reading, from the weather forward log (`loadWeatherForwardLog`). (M)

**NFL**
1. Show the kickoff date as well as the weekday and time; at the moment only `weekday hour:minute` is printed. (S)
2. Record the bookmakers' consensus pick (C5) and freeze the pre-kickoff picks (C6). Then show the forward hit rate (`estimates` kind `nfl-top`) beside the backtest table. (M)
3. Fold the method comparison tables. On a phone the game cards should come first. (S)
4. Mark games whose injury list changed since the last read; the statuses are already fetched. (M)

**NFL props**
1. Filter by stat, and offer a sort by |ours − crowd| that hides rows with no model figure by default. (S)
2. Drop rows from games already under way at read time (M11), and show each game's kickoff countdown. (S)
3. At 375 px, merge the "Line" and "Season avg" columns into one cell under the player's name. (S)
4. Show the book line from `props-book` (already collected) next to Kalshi's line in the same row. (M)

**News (`events`)**
1. Cache for 5 min, return `[]` on timeout (L6), and show the fetch time. (S)
2. Add the keyed news readers the site already has (`outside/guardian-news.ts`, `nyt-news.ts`, `gnews-news.ts`), de-duplicated and sorted by `pubDate`, with a filter by source. (M)
3. Link headlines to the bets whose titles match them, using `searchQuestions` with `q`. (M)
