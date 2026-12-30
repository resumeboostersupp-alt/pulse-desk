# algo25: does college basketball get a live test? (2026-12-30)

Not advice. No forecast, bet, page chance or running test changes, and nothing is switched on.

## 1. The decision: no

**No live test of a college basketball forecast this season.** Register: `2026-12-30-algo25-no-college-live-test`. The drafts of algo13
(section 3) and algo18 (section 5) are dropped. Neither was ever in the register and neither wrote a row, so there is nothing to withdraw there.

| Question | Figure |
|---|---|
| Games listed a week (three full weeks from 11-30) | 241 |
| Of them with a usable price before 10:00 US Eastern | 175 (73%) |
| Priced games from 01-05 to early April | **about 1,820** (1,580 to 2,160; 2,980 if every game had a price) |
| Names: matched to the right school in read 3 | 337 of 347; 8 of the others play below Division I, 2 are now mended |
| Postponed; start time not set (read 3) | 1 of 416; 2 of 299 |
| Requests, one or two a day | 31 to 62 a month of our own cap of 124: not the obstacle |
| Earliest reading | 2027-07-01, after the season |

**The chance that a live test passes, at 1,820 games** (`power.json`; the draft asked for both bars):

| Our chance is this far from the price | and the truth lies | Plain bar (2.5%) | With the whole-register correction (754 cells) |
|---|---|---|---|
| 4.75 points (bp13's yardstick) | on our side, fully | 74% | **15%** |
| 4.75 points | three quarters of the way to us | 25% | 1% |
| 4.75 points | halfway: neither is better | 2% | 0% |
| 7 points | on our side, fully | 97% | 58% |
| 7 points | three quarters of the way to us | 48% | 4% |

How far the rating really stands from the price has not been measured.

**Why no:**

1. Even a good forecast would most likely miss our full bar, and both drafts expected ours to lose to the price. An Elo rating knows results; the price
   also knows who is hurt.
2. A pass could change nothing for a visitor before November 2027, and then only with the owner's yes. A BUY would need the after-fee test too.
3. Waiting loses little. The prices and results are stored anyway, and so far the source shows the same rating before a game once it is over. After the
   season about two requests should fetch them all.

**What "no" costs:** if the rating is in truth better than the price, the proof on new games comes a season later.

**What was not a reason.** Requests are cheap. The contracts would hardly be taken from others: open tests hold them until 06-30 already, and this
test would have ended a day later. It would have added one more try to the whole-register correction.

**The drafts counted too many games.** algo18 and algo20 took 150 priced games a week as steady until April, or about 2,000. The regular season ends in early
March; after the conference tournaments only about 100 games are left. At December's pace of 175 a week the count is about 1,820. January may be busier.

## 2. The three dry reads, checked again

| Read 3 against read 2 (22 hours apart) | Found |
|---|---|
| Games over since | 77, or 154 team-sides: the rating before the game is the same on 154 |
| Ratings that moved | 130 |
| Teams that played, their held rating against the rating later put before that game | 132 of 132 the same. (These are the teams that played, not the ratings that moved: two did not move) |
| Games still ahead in both | 280, or 560 sides: 431 the same, 1 within a point, **128 moved further** |
| Each team's current rating against the one on its next game | 360 of 360 the same |

**What the 128 mean.** The rating on a coming game is simply the team's rating today. When the team plays another game first, it moves. 130 ratings moved
between the reads, which fits 128 sides. The reads do not print which sides they were, so this is the likely reading, not a proven one.

**So a live writer must:** store the rating before the start, with its own read time; use only a read made after both teams' earlier games were over; and never
read it back later. A copy taken days ahead is the wrong number.

**Limits.** One evening of games. Whether the source works ratings out again weeks later is not known.

## 3. What would change the answer

- **After 06-30, one reading of the finished season as history,** registered first: the rating before each game against the last price before 10:00 Eastern.
  It must say the ratings were fetched afterwards, check them against the copies the dry reads kept, and name the open tests that still hold the contracts
  (`sig-05` to 09-30 and `sig-08` to 12-31).
- Only if the rating does better there: a live test from the first games of November 2027, with a whole season ahead.
- Or a forecast that knows more than results, such as who is hurt.

The fit of last season (`2026-12-28-algo13-college-elo-curve-fit-history`, two requests, once ever) stays registered and not run. It serves a live test.

## 4. What a visitor sees

One line above the men's college games on the Other sports tab, and on the page of a question about one such game: we have no tested view of the sport, and since
when. The Other sports tab said "no model" three times; one is gone.

## 5. Found on the way

**Not ours, not changed: affects an open test.**

- **Bookmaker flags can be written while a game is being played.** `src/lib/bet-models/reference.server.ts:90-94` keeps a bookmaker's line for 26 hours and leaves a
  question out only once it has closed. Lines 156 to 166 set it beside the newest price. Kalshi's game questions stay open past the start, so a line from
  before the game can meet a price from the second half, and `flagFor` (line 222) may call that a mismatch. The entry `2026-12-08-bm-flags-sports-forward` says "more
  than one hour before the start". The line itself is read in time (`outside/the-odds-api.ts:260`, `outside/bookmaker-lines.ts:326`), but the start is not kept with it.
  The first flag on a bet is the one that counts, and the picks list uses the same store. How many flags this touches was **not counted**. It needs its own round: count them by time against
  the start, without results, and enter the repair before the look of 06-30.

**Ours, mended:**

- `src/lib/bp15/cbb-pairs.ts`: the dry route without `go=1` gave no answer in 110 seconds, five times. It worked out every game's day again for every pair. On made-up
  games of the same number it now takes 0.24 seconds in place of 3.9. That this was the whole cause on the server is likely, not proven.
- `src/lib/outside/college-hoops.ts`: "USC Upstate" was read as USC, and "Central Connecticut St." as no school. Both are right now.
- `src/lib/bp15/cbb-dry.ts`: names are counted by the whole-name rule. The looser one had counted four wrong schools as matched in read 2 (Bryant & Stratton,
  Michigan-Dearborn, Texas A&M-San Antonio, USC Upstate). No page used them.

## Runs

- Counts: Actions 52780678420, read only, no result kept. An earlier run, 52770769153, failed: the dry route did not answer.
- `node --experimental-strip-types research/algo25/power.mjs`: arithmetic from the counts and the register.

## After-deploy checks

In the database window, usual job secret.

1. `/api/jobs?mode=bp15-cbb-dry` (no `go=1`): answers within seconds, `asked` 0, `switchedOn` false, `pairs.kalshiGames` above 0.
2. Other sports tab, "Every other game", Men's college basketball: the line stands above the first day. Women's has none.
3. A question on one men's college game: the line stands above the sentence on T-Rank.
4. Tests list: "A decision: no live test of a men's college basketball forecast this season".

## Not verified

- How far the outside rating stands from the price; how many games have a fresh price in the last three hours.
- The pace of January and February: December's was used.
- The look of the line on the live page.

## Skipped as low value

A writer behind a switch, its table (0378 is free) and its judge: nothing would use them. A fourth dry read.

## Changelog lines

- feature: Men's college basketball games now say plainly that we have no tested view of the sport. We decided on December 30 not to start a live test this season, because the games left are too few to prove that a forecast of ours beats the price.
