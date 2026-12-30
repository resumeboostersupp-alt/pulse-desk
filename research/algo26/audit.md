# algo26: rows on a game written after it has started

Register entry: `2026-12-30-algo26-rows-after-the-start`, alone in its commit, before the code, the count and any result.

## 1. Was it true?

**Yes, by reading the code.** How often it happened is not known: no count was read (part 2 is the way to get it).

- `src/lib/bet-models/reference.server.ts` took a bookmaker's line for 26 hours and dropped a question only once it had closed. Kalshi closes a game's question days after the game.
- It set that line beside the newest stored price. Only the price's age was checked (30 minutes). During a game the price is fresh, so the check passed.
- The two bookmaker readers know the start and give no chance within an hour of it. The start itself was never stored, so nothing later could look.
- The same line fed more than the flags: the references, the picks list, "Best bets right now", the boards' fair-value BUY, the outside view, the strategy board, the "wrong price" list, the likeliest winners and the question's own page.

One part of the note was not right. The first flag is the one that counts, so a flag from before the game is not replaced by a later one. Only a bet whose first flag came after the start is affected.

## 2. The count

`/api/jobs?mode=algo26-starts` (`src/lib/algo26/starts.server.ts`) reads times and ids only. A test holds a list of words its statements may not contain: result, grade, side, price, profit.

| Name | What it counts |
|---|---|
| flags, references | the test of bookmakers' lines |
| lines | bookmakers' lines beside the price of the same moment |
| picks, best-bets | the two lists |
| verdicts | the boards' BUY rows, by kind |
| outside-view, ladder | the two daily outside records |
| mood, stance | news mood and paper entries after news |
| late, maker, pairs | late favourites, resting paper orders, two-exchange gaps |
| daily-prices | each bet's daily price; large, so only with `record=daily-prices` |
| kickoffs | NFL and player records, which carry their own kickoff, by kind |
| nhl | the hockey favourites |

For each: rows more than an hour before the start, within the hour, after it, and with no start on record, with the reason. Also prices read after the start, rows after the close, and the line's age. `from` and `to` narrow the days.

**What it cannot see.** A Polymarket game is known only where a bookmaker's line was ever stored for it. Media marks keep a day and no time, so they are left out. `props-gate` rows are read back from finished games on purpose.

## 3. What was mended

One function answers "has it started": `src/lib/game-start.ts`. It never reads the close. It uses, in this order, a stated start (the bookmaker's, or Polymarket's rules), the New York time in a Kalshi ticker, and the day in the ticker. Stated times that do not fit each other mean "not known", which covers a game put off and another day's game.

| Place | Now |
|---|---|
| reference.server.ts, the step | No reference or flag for a game within the hour, started, or with no known start |
| reference.server.ts `atNow` | A kept picture is cut again when it is read, since it can be six hours old |
| top-picks.server.ts `buildBets` | The same cut before the picks and Best bets are made |
| bet-verdict.ts `fairEdge` | No fair-value BUY |
| bet-outside/outside.server.ts `storedRefs` | The line is no source, so it enters no consensus, view or gap; the page says why |
| outside-ledger.server.ts, likeliest winners | The line is no evidence |
| outside-record.ts, open gaps | Not listed; the paper record's own counts are unchanged |
| bets-strategy.server.ts, strategy board | Not used |
| top-picks.server.ts `buildPrices` | No line in the row |
| outside-ledger.server.ts `markOutside` | A line whose start does not fit the bet's own day or time is not written |
| bet-prediction.tsx, bet-outside.tsx | A line read earlier leaves the box once the game is close, also on a page left open |

Migration `0378` adds the start to three tables, and the line's and price's times to flags. The code writes without them until it is applied.

**The first day.** Lines stored before the deploy have no start. Kalshi games with a time in the ticker go on. Others wait for the next line, at most a day.

## 4. The judge

- Flags on games count only if stored times show they were written over an hour before the start. The rest are counted beside the verdict, with the mean result they would give, which decides nothing.
- The picks record keeps every pick, since its entry names no start, and says how it reads without the late ones.
- No row was deleted. No bar, date or verdict moved.

## 5. The same fault in other shapes, not mended

| Shape | Place | Why it was left |
|---|---|---|
| History BUY during a game | `src/lib/bet-verdict.ts:245` | Compares a price from during the game with a record of daily prices. The rule is frozen by its entry |
| Two exchanges' prices up to 2 hours apart, or 45 minutes on the boards | `src/lib/bet-gap-sql.ts:49`, `src/lib/bet-verdict.ts:170` | Fine before a game, long during one. Feeds the gap records and "price savings" |
| Outside view's look back | `src/lib/bet-outside/view.server.ts:173` | Reads every stored reference, games too. **Judged on 2026-12-31** |
| Best bets, outside view and verdict records | `src/lib/best-bets.server.ts:203`, `src/lib/bet-outside/view.server.ts:143`, `src/lib/bet-verdict.server.ts` | Rule 6 of the entry asks for a second reading before 2027-06-30 |
| Second game of the same day | `src/lib/outside/the-odds-api.ts:208`, `src/lib/outside/bookmaker-lines.ts:239` | Once the first game leaves the feed, its question meets the second one's line. Mended for stored rows where the ticker has a time. The live box on the question's page can still show it |
| Hockey favourites up to the start | `src/lib/sports-slate.ts:256` | Allowed by its own entry |
| NFL rows | `src/lib/ledger.server.ts:67` | Frozen an hour before kickoff already. If a kickoff is brought forward, an old row stays |

**Time zones:** no fault found. Kalshi days are read as New York days, summer and winter; a test covers both.

## 6. What a visitor sees

- "Mismatches to watch" has a list of games whose line is from before the start: the start, the line and its time, the price and its time, and nothing worked out from them.
- The question's page says: "The game was due to have started. The bookmakers' line is from before the start, so it is not compared with a price from during the game."

**Not covered:** a game under way can still show a BUY from the history or two-exchange rule (part 5). The words above are about the bookmaker's line only.

## Not verified

- No count or row from the live database was read.
- The new lines were not looked at in a browser.
- The speed of the count on the live tables is not known.

## Changelog lines

- fix: A bookmaker's line from before a game is no longer compared with a price from during it. Within an hour of the start, or once a game has started, the site shows no flag, pick or fair-value call from that line, and says the line is from before the start.
- model: The test of bookmakers' lines on games counts only flags shown to be written more than an hour before the start. Others stay stored and are counted beside it. The rule was written down before any count or result was read. No pass mark changed.
- data: The start of the game is now kept with each bookmaker's line, reference and flag.
