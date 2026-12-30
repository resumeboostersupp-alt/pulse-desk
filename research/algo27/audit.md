# algo27: stored bet prices from during games

Register entry: `2026-12-30-algo27-prices-during-games`, alone in its commit, before the code, before any count per test and before any result.

## 1. Does a price from during a game belong in the tests that read the daily prices?

**Yes, in every one of them, by their own words.** The site writes down each traded bet's price once a day (`bet_marks`). Kalshi keeps a game's question open for days after the game, so a price "a day before the close" can be from during the game or after it. No entry that reads these prices names the start of a game. Each counts time to the close, or from a news item. So no row is left out, and the number of such rows is said beside the verdict.

| Reader | Its words on time | A price from during a game |
|---|---|---|
| `2026-12-08-favourite-longshot-bands-forward` | "at least one day before its close" | belongs |
| `2026-12-01-cheap-yes-forward` | "the last mark at least one day before its close" | belongs |
| `2026-12-02-live-scorecard-tier-test` | "at least 24 hours before its scheduled close" | belongs |
| `2026-12-08-sig-08-longshot-by-category-horizon` | "7 days and 1 day before scheduled close" | belongs |
| News and stance tests (bet-media, sentiment4, sentiment7, media5, bets14, weak1, weak2) | hours or days after a news item or a mark | belongs |
| Read once already: history v2, history v3, time decay (bets7, bets8), outside1 to 3, algo15 | hours to the stored close | verdict kept; their entries allow no second reading, so none is proposed |
| `2026-12-08-late-favourite-drift-forward` | says itself that a game market can close long after the game, and reports Sports apart | reads `bet_late`, not these prices |
| Question page, "most sure" record, past wrong prices, resolved bets, record cells | "a day before the close" | description; the question page now marks such a price |
| Health, backup, data status and map readers | none | they count rows, not prices |

## 2. Starts that were not known

Of the first 40,000 daily prices, 30,610 had no known start, all because the ticker holds only the day. `src/lib/game-start.ts` now has a start book, by game, filled from what the site already stores:

- a start or a bookmaker's line stored for **another question on the same game** (winner, spread, total, player points);
- the time in another Kalshi ticker of that game;
- the start in the listing's own rules;
- the NFL and NHL schedules the site keeps.

Two starts more than three hours apart: not known. Two games by the same teams on one day: not known for a ticker without a time. Nothing is worked out from a close or from when Kalshi expects a result. No new request to anyone.

Migration 0383 keeps each stated start by game, because the places it comes from drop it: rules go when a bet leaves the list, and the NHL schedule covers one week. The bets run adds to it about once an hour.

**What the book does not do.** It decides no test. Which flags count in the bookmaker test is still settled by algo26's rule 3, so the 20 stored flags with no known start stay out. **How many starts it adds is not known until the count is run.** College basketball, tennis and most football leagues have no stored schedule, so many will stay unknown.

## 3. The full count

`/api/jobs?mode=algo27-prices` walks every daily price on a Kalshi game, by bet, in parts. Times and ids only; a test holds the banned words. It gives the count by each bet alone and with the start book, by test, by series and by week. `&what=buys` does the same for the boards' BUY rows. Call again with `after=<next>` until `done` is true, then add up with `node research/algo27/add-parts.mjs part1.json part2.json`.

Each test's count is a ceiling: the test's own band of prices is not applied, since that would mean reading prices.

## 4. The leftovers of algo26

| Item | What was done |
|---|---|
| Best bets, outside view, boards' BUY records | Once judged, each says beside its verdict how it reads without rows on games not shown to be written over an hour before the start. A later row never takes a left-out one's place. The verdict is on every row. Best bets says the number of such rows before then |
| Outside view's look back, judged 2026-12-31 | Untouched. Of its 84 references on games, 8 are shown to be from before the start, 76 are not known and none is shown to be late |
| Two exchanges up to 2 hours apart | The gap record is not affected: the 2 hours only choose which pairs are looked at, and a gap is written after both exchanges are asked again. It holds no pair on a Kalshi game so far. The best bets' lock-in and price-saving rows do use stored prices up to 2 hours apart, as their entry says ("fresh under the gap scanner's rule"). Not changed; the age of each leg is not stored, so it cannot be counted |
| Two games on one day | The readers of bookmakers' lines now get the bet's own ticker and stated start, and refuse a game that does not fit. A Kalshi ticker with no time still cannot say which of the two it is |

## 5. "No BUY of any kind from an hour before the start" (not built, the owner's to decide)

1. It would stop the history BUY and the two-exchange BUY on a game from an hour before its start until the bet closes.
2. It changes the rules of two running tests, `2026-12-14-bets5-verdict-forward` and `2026-12-20-bets8-history-v2-forward`, so it needs an entry, and each test would report the rows before and after that day apart.
3. In the first 40,000 BUY rows on games, 1,693 history rows were shown to be written after the start and 282 within the hour before it, about 1 in 20.
4. For 28,911 more the start is not known. If "not known" also meant no BUY, about three in four BUYs on games would go.
5. The number a week comes from `&what=buys`; it was not run in this round.

## Not verified

- No row or count from the live database was read by this round. The figures above are from the integrator's reads of 2026-12-30.
- How long the walk takes on the live table is not known. It stops after 25 seconds and says where to go on.
- The question page's mark was not looked at in a browser.
- A game put off after its start was stored keeps the old start until another is stated. If the new one is over three hours off, the start becomes not known.
- Kalshi's names for some series are not in the list of leagues; those games are kept under their own series and share no start.

## Changelog lines

- fix: On a question's page, the site's daily prices now say when one was taken after the game had started, so it is not mistaken for a price from before it.
- fix: When two teams play twice in one day, a bookmaker's line for one game is no longer shown on a bet whose own start time shows it is the other game.
- data: The site now keeps the start of each game it is told of, and uses it for every bet on that game. More stored prices can be placed before or after the start.
- model: The tests that read the site's daily bet prices keep prices from during games, because their own rules count time to the close. How many there were can now be counted for each test. No verdict or pass mark changed.
- model: On 30 June 2027 the best bets, outside view and boards' BUY records will also say how they read without games not shown to be written down over an hour before the start. The verdict stays on every row.
