# algo30: the look-back of rounds 21 to 29 (31 December 2026)

Not advice. No verdict, bar, date or registered entry changes. No result of a contract an open test holds was read, and the site was not asked for anything.
Counts: `research/algo30/count.ts`, written to `count.json`. Run it again on any day.

## 1. The count

**Shown to make money after costs on days still to come: nothing.** 197 tests of new days are running. Two have an answer (the cheap "yes", and thin against busy prices). Neither passed.

806 entries: 26 passed, 38 passed in part, 146 did not pass, 19 too few to tell, 14 void, 1 withdrawn, 211 records or rules, 281 running, 67 not yet run, 3 closed.

| Subject | Better chance, past days | Gain after costs, past days | Either, new days |
|---|---|---|---|
| Stocks and funds | 0 | 5 | 0 |
| Commodities | 0 | 2 | 0 |
| Currencies, bonds | 0 | 0 | 0 |
| Coins (the coin itself) | 0 | 1 | 0 |
| Kalshi | 1 | 1 | 0 |
| Polymarket | 1 | 0 | 0 |
| Sports | 4 | 1 | 0 |
| Weather | 6 | 1 | 0 |
| Player props | 2 | 0 | 0 |

- One test can stand under several subjects. All 64 passes are on past days: 13 a better chance, 9 a gain after costs, 31 the size of a move, 11 checks and the like.
- The one gain counted under Kalshi, Sports and Weather is the same test: orders left standing at 91 to 99 cents. No BUY of ours is that.
- Each of the 9 gains has a weak spot found since (`SINCE` in `src/lib/sig21/map.ts`): luck after counting every try, failed companies missing, or a gain that shrank.
- `2026-12-31-earn7-do-turns-pay` is scored "nothing clear", but its ledger line is with another builder, so it still counts as not yet run here. It adds no pass.

### Rounds 21 to 29

There is no record of a round 24: no folder, brief, entry or commit. So there are eight rounds, not nine.

| Round | What a visitor got | Expected | What came out | Given up |
|---|---|---|---|---|
| 21 | The Tests list says when 16 overlapping tests end | A judge for the Bitcoin card | Built; its day is about 6 January. A judge that counted nothing was mended | 16 tests end early, on the owner's yes |
| 22 | Nothing yet: a Weather card waits for a yes | Judges in time | Six built, off | - |
| 23 | A warning beside cheap "yes" leans | The cheap "yes" does not pay | It lost on both exchanges. Seven judges built, off | The idea that cheap "yes" bets pay |
| 25 | One line on college basketball | A live test may be worth it | No: too few priced games to tell a small gain | College basketball forecasts this season |
| 26 | Bookmakers' lines no longer set beside a price from during the game | A real fault | It was one, by the code | Flags written after the start |
| 27 | Prices from during a game are marked | Some tests must leave them out | None must, by their own words | - |
| 28 | More start times, and the age of a price | Fewer unknown starts | How many it settles must be read on the site | Past NBA and college starts |
| 29 | A chance of our own for NFL and NHL, by the score, once switched on | Three NHL kinds and the NFL winner likely; the NFL total and spread about even | Four of six pass: winner and total. Before the start only the NHL spread | The spread with the score, NFL before the start |

## 2. Our own guesses

79 stated chances with a clear answer (`src/lib/algo30/guesses.ts`). Under 50 is turned to the other side. We said 80 in 100 on average; 87 in 100 came true.

| How sure | Guesses | Came true |
|---|---|---|
| 50 to 59 | 7 | 5 |
| 60 to 69 | 7 | 5 |
| 70 to 79 | 19 | 14 |
| 80 to 89 | 16 | 15 |
| 90 or more | 30 | 30 |

Stocks 24 of 25; commodities, currencies and bonds 10 of 10; coins 12 of 14; sports 23 of 30.

**Read it with care.** Most sure guesses said "this will not work", which is easy to get right. Guesses about one test hang together. In sports, where we guessed that things would work, 7 of 30 were wrong. Four of the seven were one belief: that our chances of winners and totals before the start would be calibrated. So: we know well what fails, and are a little too hopeful about what we build. The labels were set by hand by one reader.

## 3. The calendar

On the Tests page, first part: `src/components/standing.tsx`. The days are read from the entries, so none is typed. A test with its answer drops off.

- 2 and about 6 January: the two Bitcoin 15-minute tests, at a count. 17 February: player props after fees. 31 March: weather after fees. 20 April: Bitcoin and Ether. 1 May: hockey. 15 May: bookmakers' lines.
- 30 June: the BUYs on both exchanges, and the stock BUYs.
- **Only three decide whether a kind of bet may show an amount of money: 1 July 2027 (hockey cards), 8 January 2028 (coin cards), 1 July 2028 (NBA cards).** Even then a new entry must put the pass on the list.
- A pass on 17 February, 31 March or 20 April opens nothing by itself. It is a reason to ask the owner.

## 4. Entries nobody runs

Register `2026-12-31-algo30-three-tests-will-not-be-run`, alone before the code. New word in the ledger: "will not be run", neither a pass nor a fail. It still counts as a try at p = 1 in every correction for many tries.

| Entry | Decision | Why |
|---|---|---|
| sig-18, commodity curve | Closed | Past prices for later delivery are not held; it needs 60 months; no program |
| sig-20, Fed futures and Kalshi | Closed | 40 meetings, about five years; no program; a sister test goes on |
| sig-22, inflation nowcast and Kalshi | Closed | 36 releases, about three years; no program; a sister test goes on |
| explosive-h4, dealer delta | **Stays open** | A nightly program names it, it is one of five in a running family, and it ends by its own words on 2027-12-31 |
| learn1 value ranking | **Not closed, done instead** | Nothing it needs is missing. The expected order was set beside the measured one: agreement -0.10, 0.00, 0.42 and 0.46. It is a description, and one fewer entry counts as a try, by the old rule for descriptions |

### The bookmaker's margin on games with two sides: did not pass

`2026-12-12-devig-two-way-history`, read as `2026-12-31-algo30-devig-two-way-reading` fixes, run once on the copy already held.

- 7,548 games read; 5,280 used, seasons 2006 to 2025. Left out: 1,980 without a line, 272 of the running season, 15 ties, 1 odd margin.
- Gain of the power method over plain scaling: first half -0.00002 (t -0.07), second +0.00032 (t 0.64). The rule asked for t 2 in both. Whole file t 0.51.
- Favourites at 75 or more: 1,192 games, +0.0009, t 0.78. Shin's method: t 0.74, reported only. The code check held (worst 0.0012 of 0.002).
- Two programs written apart: 110 figures, 0 differ. Guess before: 20% that it passes.
- As the entry says, the second figure beside such lines is taken down. The figure we score does not change.
- `src/lib/kpm166/lines.ts` still says in a comment that this test is not run. That file was off limits here; its code is right.

## 5. What to stop, what to do more

Kinds of work, best first, by what they gave in these rounds and the card rounds beside them:

1. **A chance of our own from past scores or prices** (29, and the coin and NBA rounds): nine kinds of bet passed on days kept aside (five in the NFL and NHL, three in the NBA, one for coins). The only work that gave a new thing to show.
2. **Mending what a price or chance is set beside** (26, 28): false BUYs go away at once.
3. **Judges before their day** (21, 22, 23): no gain by themselves, but without them the answers do not come.
4. **Deciding not to build** (25): cheap, and saved a season.
5. **Reading rules** (27): needed once. Stop unless a test is in doubt.
6. **More small changes to the weather and props chances**: enough are waiting for February and March. Stop until then.
7. **Looking for rises in stocks**: nothing held up as a rise in the rounds of late December (rise3 to rise7, earn3). Stop, but keep the live records.

### The order proposed for 31 to 40

Cases a day come from stored counts where marked *; the rest are estimates and must be counted first. Days assume a start in the first week of January.

| Round | What | Cases a day | Could be judged | A pass opens |
|---|---|---|---|---|
| 31 | Read both Bitcoin 15-minute tests on their day and show the answer | 48* | 2 and 6 January | The Bitcoin card says whether it is closer than Kalshi's price |
| 32 | The same windows after fees: would buying have paid? New entry, new windows only | 48*, up to 96 | About 1 February | The first kind that could be proven on new days; then a card of its own |
| 33 | Ether and other coins in 15 minutes, if Kalshi lists them and the site may read them | Up to 96 a coin | Two to three weeks after the first row | The same for more coins |
| 34 | Do prices move toward our shown BUYs in the next hour and day? Needs an entry that keeps to the rule on open tests: prices only, never how a bet ended | Hundreds | Early February | An early warning by kind of BUY. No label changes |
| 35 | Act on the answers of 8 to 28 January (late news, a teammate in doubt, more cities) | 10 to 60 | 8 to 28 January | Which input to work on next |
| 36 | Hockey and NBA: check that each chance is written on time, for every game | About 7 games each | 1 May, 1 July | Nothing by itself; it guards the two tests that lead to cards |
| 37 | Both exchanges on one question: where the prices differ after both fees, and how long | Few | 30 June, in the running test | Better notes on gaps |
| 38 | Read 15 to 17 February: weather and props versions, props after fees | - | 15 to 17 February | A question to the owner about props BUYs |
| 39 | Baseball: a chance of our own from past scores, ready for the season | About 15 games from late March | History at once; live by July | Practice cards for baseball |
| 40 | Look back again with `count.ts` | - | On its day | - |

15-minute windows lead because they are many, near one another in kind, and end at once. They are also the hardest price to beat: expect "did not pass".

## 6. What changed on the site and in the code

- The Tests page opens with the plain answer, the next answers and our own guesses. Drawn at 390 pixels wide and looked at.
- The list of passes says that most show a better chance or the size of a move.
- Three tests no longer look as if they were on their way.
- The league table of stock ideas (`scripts/buys12.mjs`) names the NFL margin test among the entries it leaves out, now that it has an answer: 129 left out, 128 before. No other figure in it moved.
- Tests hold the count, the days, each guess to its entry, and the margin result to its own rule.

## Not verified

- The page on the live site, and how long the first read takes there.
- Whether the switches of the running tests are on. A test with too few rows will say "too few to tell".
- The cases a day without a star in section 5, and whether Kalshi lists 15-minute questions on other coins.

## Changelog lines

- feature: The Tests page now starts with the plain answer: nothing here has yet been shown to make money after costs on new days. Below it: the next answers by day, what follows from a yes or a no, and how good our own guesses were.
- model: Tested on 5,280 past NFL games: a second way of taking the bookmaker's cut out of the odds was not better than the plain one. The extra figure beside those lines is gone. The figure we score is the same.
- fix: Three tests that needed data we do not have now say they will not be run, and why. They count as neither passed nor failed.
