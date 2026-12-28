# algo13: a college basketball forecast, first test in shadow

## 1. The dry read, made to explain itself (patch algo13-a0)

Read 1 (2026-12-28, 14:30Z) was accepted: the key works, 365 schools and 365 ratings came back. It found 0 games ahead and could
not say why. It also stored no game, so the second read as first built had nothing to compare and could not say whether the Elo
before a game stays fixed. Read 2 waits for this patch.

**What was found in the code:** a coming game whose score is sent as 0 to 0 was counted as already played, because any score at
all counted. Whether the source does that is not known; read 2 counts it. A row that does not state its floor is also left out,
and is now counted.

Read 2 says, in counts, dates, status words and names (never a rating):

- how many games it was handed, the first and last start, every status word, and what each filter dropped;
- for coming and for finished games, how many carry the Elo before and after;
- whether a team's current rating equals the Elo after its last game, the Elo before its next, and whether the rating read 1
  stored is the Elo the source later put before that team's next game;
- the exchange names nothing matched, the schools no name reached, and every match made by another form of the name.

Read 3 (a later UTC day) compares each coming game with read 2: fixed, moved, or empty until the game was over.

Same three calls, same cap, at most once a UTC day; two runs at the same moment make one read. It stores its own private copy and
nothing else. Three calls of the 1,000 a month shared with football, each time.

## 2. Names and pairing (patch algo13-b)

Seven of the 33 unmatched names are real Division I schools; the other 26 play below it and must match nothing.

| Kalshi writes | School | Mended by |
|---|---|---|
| American | American University | another name of the school |
| Appalachian St. | App State | another name |
| FDU | Fairleigh Dickinson | another name |
| Grambling St. | Grambling | another name |
| Seattle | Seattle U | another name |
| Southern University | Southern | another name |
| University at Albany | UAlbany | another name |

How the source spells these seven is **not known**: read 1 did not print it, read 2 does. Each was tried under every name it may
carry (7 of 7 right, 26 of 26 left alone). "Queens University Royals", the one miss of bp15, is found too.

A stored chance uses a stricter rule than the page did: the whole name must be the school's, with no word left over, so
"Southern Virginia" is not Southern and "St. Thomas (FL)" is not St. Thomas. Two schools for one name is no match.

A game is paired when both Kalshi sides name one school each and exactly one game of the source has those two on that US Eastern
day. `mode=bp15-cbb-dry` without `go=1` now prints, from the store alone, how many open Kalshi games pair, why others do not, and
how many games starting in the next three hours have a two-sided price read in the last half hour. That is the one open question
about the price side.

## 3. The register entry: a draft, nothing registered

It is committed only after read 3, alone, before any code that writes a row.

**Which Elo goes in.** Reads 2 and 3 decide; no result of a game is looked at to choose.

| What the reads show | Input of the chance | Calls a day |
|---|---|---|
| **Case A, fixed.** Filled in ahead, the same afterwards | The Elo before the game on the game's own row, as stored before tip-off | 3 (games) |
| **Case A2, moves.** Filled in ahead, changed later | The same field, but only the copy stored before tip-off, never the later one | 3 (games) |
| **Case B, late.** Empty until the game is over, and a team's current rating equals its last game's end Elo | The current rating of each team, stored before tip-off. Silent for a team that began a game in the six hours before the rating was read, or since | 4 (games and ratings, twice) |
| **Neither.** Late, and the current rating does not match | None. Nothing is registered and the reader stays off | 0 |

Case A holds when, between read 2 and read 3, at least 20 team-sides were filled ahead of a game then played and at least 95 in 100
are the same within one point. Under 20, wait for another read. Case B needs the same 95 in 100 on `ratings.against.lastGame`
and on `ratings.against.sinceRead`. In cases A and A2 the code is the same: a row holds what was stored before tip-off, and
nothing ever rewrites it.

**What read 3 means for the entry.** Read `games.sinceEachRead[0].nowFinished`, first line that fits:

1. `games` under 10, or `compared` plus `emptyThenFilled` under 20: nothing is settled. Wait a UTC day and read again (3 calls).
2. `same` plus `withinOne` at least 95 in 100 of `compared` plus `emptyThenFilled`: **case A.** Entry with the game's own Elo. The fit
   on last season may run, on a later UTC day, before the entry; its answer sets H and S.
3. `emptyThenFilled` 5 in 100 or more: **late.** The field is never an input and no fit is run. If `ratings.against.lastGame` and
   `ratings.against.sinceRead` each hold 95 in 100 within one point on 20 or more: **case B**, entry with the stored ratings, 65 and
   400. If not: no entry, the reader stays off.
4. Otherwise the Elo was there and changed: **case A2.** Entry with the copy stored before tip-off, 65 and 400, no fit.

In every case the entry also waits for `names` to be read by eye and for a first count of `pairs.startSoon`.

**The entry, both cases:**

- **Claim:** forward, a chance from two Elo ratings scores better than Kalshi's price on men's college basketball winners.
- **Unit:** one game, by the contract on the source's home side (fixed here, so no side is chosen later). Its first row, written
  between 3 hours and 30 minutes before the source's tip-off, when the price is two-sided, 10 cents apart or less, and read
  within 30 minutes. A start time marked as not set writes nothing. A game that moves after its row keeps the row.
- **Chance:** `cbb-elo-v1` = 1 / (1 + 10^(-(home Elo - away Elo + H) / S)); H is 0 on a neutral floor. No price, line, injury or
  line-up enters it. H and S are fixed on entry (below).
- **Held against:** the middle of the quote on the same row. The result is the exchange's own settlement in `bet_results`;
  a game never settled yes or no is no unit.
- **Primary:** mean of (price error squared less ours), t clustered by the Eastern day of the game, both halves of the days
  above 0, at least 300 games and 30 days, and the whole-register correction.
- **Looks (sequential, one-sided 2.5%, O'Brien-Fleming type):** 2027-02-16 with at least 800 games; 2027-04-13 final. Planned
  games 2,200: about 230 a week until early April, less those without a pair or a usable price. That count is a guess until the
  pairing counts are read.
- **Second entry, after fees:** the frozen flag rule (`own-fees-v1`: 5 points either way, 2 cents margin) at the real asking
  price, on the same rows, with its own looks.
- **Beside, no verdict:** home court alone; the gap by neutral floor, by conference game and by month; games without a row, by
  reason.
- **Chance of a pass:** a good forecast (rightly 4.75 points away from the price, bp13's yardstick) passes about 64% of the time at 2,200
  independent games. A useless one, 2.5%.
- **Expected, written first:** DID NOT PASS, our error the larger by 0.005 to 0.020. Elo knows only results; the price knows
  who is hurt and who starts.
- **Until a look:** counts only. Shown nowhere, no BUY, nothing on a page. A pass is a reason to ask the owner, nothing more.

**H and S.** bp15's draft has 65 points and 400: habits of other Elo scales, never checked against this source's. Section 4 settles
them once. Without it, or if it does not beat them, 65 and 400 go into the entry as they are.

## 4. The home edge and scale, once, on last season (patches algo13-c and algo13-d)

Registered before its code: `2026-12-28-algo13-college-elo-curve-fit-history`. It chooses between two pairs of numbers; it is no edge,
reads no price and proves nothing about new games.

- **Two calls, once ever,** for the 2025-26 season. A call that fails is not repeated. If an answer is cut short, the days without a
  game are printed and what came is used.
- **Fitted** on games before 2026-02-01, **checked** on the later ones by mean Brier score. The fitted pair is used only if it is
  better there, with 1,500 and 800 games, numbers in a sensible range, and each team's Elo following from its game before.
- **It refuses to ask** until the dry reads show that the Elo before a game is filled in ahead of tip-off and stays (case A). In
  cases A2 and B, the history holds another number than the live chance would use, so 65 and 400 stay.
- **What it cannot rule out:** that last season's Elo was worked out again later under other settings.

`mode=algo13-cbb-fit` says whether it may run and asks nothing; `&go=1` runs it. The result is kept and printed again on every later
call. Calls for algo13 in all: 8 at most (two dry reads and this), beside the 3 of read 1.

## After-deploy checks

All in the database window, with the usual job secret.

1. `mode=bp15-cbb-dry`: `asked` 0, `switchedOn` false, `budget.ok` true; `pairs` is null until read 2 has run.
2. On 2026-12-29 UTC, the same with `&go=1` (3 calls): `asked` 3. Read `games.handed`, `firstStart`, `lastStart`,
   `statusWords`, `leftOut` and `aheadWithAScore` for why read 1 found nothing ahead; `games.eloBefore.ahead` for whether the Elo
   is filled in ahead; `ratings.against` for the fallback; `names.unmatched`, `schoolsNotReached` and `byAnotherForm` for the
   seven schools. A second call the same day: `asked` 0.
3. After read 2, the address without `go=1`: `pairs.paired` close to `pairs.kalshiGames`. Best called on an evening with games,
   for `pairs.startSoon`.
4. On 2026-12-30 UTC, `&go=1` again (3 calls): `games.sinceEachRead[0].nowFinished` and the table in section 3 name the case.
   It needs games played in between: read 2 before that day's games start in the US, read 3 the next morning or later.
5. After read 3, `mode=algo13-cbb-fit`: `asked` 0, and `eloFilledAheadAndStays.ok` says whether the fit may run. If true, on a UTC
   day with no dry read (the cap is 4 calls a day), the same with `&go=1`: `asked` 2, `result.useFitted` and `result.use` are the
   answer. A further call prints the same result with `asked` 0.

## Not verified

- Why read 1 found no game ahead. The 0 to 0 score is a likely cause, not a proven one.
- Whether the Elo before a game is filled in ahead of time, and stays: reads 2 and 3.
- How the source spells the seven schools, and whether any of the 307 matches of read 1 is a wrong one: read 2 lists every match
  made by another form of the name, to be read by eye.
- Whether Kalshi's games hold a fresh two-sided price in the last three hours, and so how many games the test will have.
- 65 points for home and the 400 scale, against this source's own Elo, until the fit has run.
- That the source accepts a span of ten weeks in one call, or answers it within 45 seconds.
- That one answer can hold 3,000 games.

## Skipped as low value

A page for any of this; women's games (the source is the men's); a second forecast beside Elo before the first is judged.

## Next

After read 3, and the fit if it may run: the forward entry with its ledger row, alone; then the step that
writes rows, the count of silent games, the judge in `mode=looks` (a new forward entry needs its judge first), and the switch.

## Changelog lines

- fix: Our check of the college basketball source now says why a game is left out, and it runs once a day even if started twice. No college basketball chance is shown yet.
