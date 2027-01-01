# kpm round 189: how many cents too dear, and which chance of ours is closest to beating a price (1 January 2027, UTC)

No migration. No new switch. No request to anyone. No BUY, card, limit, range, fee, bar, date or verdict changes. All cards are PRACTICE ONLY, real money $0. Nothing here has run live.

## 1. Result

- **The exact cents are not known yet.** The chance and the price of these bets stand side by side in the site's own tables, but no page of counts ever told them, and a builder has no way into those tables. This round builds that page: `/api/jobs?mode=cents-missing`. **Its first answer, right after the deploy, covers all rows stored so far.** So part 2 below gives limits, not averages.
- **What is certain now:** a bet on hockey before the start needs our chance to be about **11 to 12 cents** better than the price before it can be a card: 8 for our safety range, 2 for the rule, 1 to 2 for the fee, and half the gap between buying and selling price. None got there: not the 15 with a price in time at 06:30 today, and not one of the 26 stored on 31 December, whatever the age of the price.
- **Few or no cards is right.** Nothing we have judged on past prices beats them after fees.
- **Two best places for the next own chance:** temperatures (the long shots), and football players for next September. **Stop spending on:** winners of NFL and baseball games, rules made from the price alone, base rates, weekly economy numbers, and narrower ranges.
- **Goals under way:** a plan is ready in part 5. It needs one more request to the hockey league each half hour, none to the exchanges. First read one line of the new page: it says how many bets only looked cheap because a goal had fallen.

Register: `2027-01-01-kpm189-cents-missing`, entered alone, with the expected answer, before the code.

## 2. Cents missing, by kind

The split is exact, and a test checks it against the card's own rule on thousands of made-up prices:

**missing = half the gap between the prices + fee + 2 cents (the rule) + our safety range - how far our chance is over the middle of the price.** Above zero is too dear.

| Kind | Bets seen, prices in time | Inside the limit | Safety range | Rule | Fee, at 50 / 20 cents | So our chance must be over the middle by | Missing |
|---|---|---|---|---|---|---|---|
| Hockey, before the start | 15 (12 Kalshi, 3 Polymarket) at 06:30; 9 on 31 December | 0 and 0 | 8 | 2 | Kalshi 1.8 / 1.1 | 11 to 12 + half the gap | over 0 for all; **over 6** for every stored one with a price up to 20 minutes old and a gap of at most 10 cents, because none was written as 4 cents better than its cost (or it had under $25 for sale) |
| Hockey, during the game: who wins | 23 (Kalshi, 7 games) | 2, in one game | 5 | 2 | the same | 8 to 9 + half the gap | not known |
| Hockey, during the game: goals in all | 7 (Kalshi) | 1 | 6 | 2 | the same | 9 to 10 + half the gap | not known |
| Bitcoin and Ether, 8 to 24 hours | 211 bets at one look, 43 of them too dear, most others without two prices | 1 card in all so far | 8 or more | 2 | the same | 11 to 12 + half the gap | not known |
| Basketball (NBA) | 0: a team needs ten results, about 20 to 25 January | - | 8 | 2 | the same | 11 to 12 + half the gap | no rows |
| Bookmakers' odds | 0 lines to compare | - | 8 | 2 | the same | 11 to 12 + half the gap | no rows; and it is not our own chance |
| Weather, the new chance | its cards are off | - | 7 | 2 | the same | 10 to 11 + half the gap | not known |

Near 0 or 100 the safety range is cut off, so less is needed there. One look counts many bets on one game, so the honest number of cases is games: 7 or 8 for hockey.

**What the rows did not keep.** Coin bets are looked at every half hour, but only one row a question was kept, 12 to 15 hours before the end. Chance and price at the moment of the card were kept nowhere, for any kind. From now on each card step adds its sums to a small stored value: 14 days, by kind, exchange and day, prices in time and older ones apart. 0 MB a month, under 300 kB in all.

### How to read it, without saying who is right

- **Our lead is under about 3 cents:** our chance says nearly what the price says. It knows little the market does not. A narrower range would then only make false cards. `clearsTheCostsWithNoRange` counts the bets that would clear the costs if we had no range at all: if that is near 0, the range is not what stops us.
- **Our lead is large:** we and the price differ. Look first for our own fault. Two checks are built in:
  - **Who played the day before.** Our hockey chance knows only past final scores. It does not know rest days, travel, who is in goal or who is hurt. If our lead goes toward the tired team, the price knows it and we do not.
  - **An old score.** During a game: was the score the same when the price was read? If the cheap bets are all in the group with a goal in between, they were never cheap.
- `nearerToOneHalfThanThePrice` above zero: our chance is less sure than the price. That is the usual sign of a chance that knows less.
- **Travel and who is in goal are not checked.** Our rows hold neither.

What was expected, written first: 8 to 11 cents missing for hockey before the start, with a lead of only 2 to 4 cents; 6 to 9 for coins. If that is right, our chance knows little that the price does not.

## 3. Which chance of ours is closest

Only what was judged before this round. Brier is the average squared miss: lower is better.

| Rank | Kind | Against the price, on past data | After fees, on past data | Cents missing now | Questions a week | A live test can tell |
|---|---|---|---|---|---|---|
| 1 | **Temperatures** | Older chance: the price was closer (0.0997 to our 0.1229, 1,051 rows, 27 days) | Older chance: 4.3 cents lost a share (442 bets, 27 days). New chance: +0.5 (840 bets over 20 cents, not proved); **long shots +4.6 (337 bets, 181 days)**, just passed, nearly all in the second half, and our number was twice too high (said 34, 16 came) | not known | about 280 | older chance **31 March 2027** (89 days), again 30 June; new chance 8 January 2028 |
| 2 | **Football players** | The smallest gap of all: 0.2089 to our 0.2173 (3,596 rows) | **+0.2 cents**, not different from zero (1,472 bets, 17 days) | not kept by this round | about 90 a game day, in season only | 17 February most likely cannot; **17 November 2027** |
| 3 | NBA games | never compared. Better than plain rules on 7,209 games | never | no rows yet | about 50 games | 1 July 2027 as a forecast, 1 July 2028 for cards |
| 4 | Hockey before the start | never compared. Spreads honest on past games, winner and goals not | never | over 6 (part 2) | 7 to 35 games with a BUY | 1 May 2027, only a gain of 9 cents |
| 5 | Hockey during the game | never compared | never | not known | the same games | 1 May 2027, only a gain of 9 cents |
| 6 | Bitcoin and Ether, within a day | never compared. Better than a plain curve (t 2.8) | never; we expect it not to beat the price | not known | few flagged | 31 December 2027, only a gain of 9 cents |
| 7 | Baseball | never; no better than a plain strength number | never | no season | - | 20 November 2028 |
| 8 | NFL games | **lost to the price** on 2,219 games | - | - | 16 games | 2029 |

A rank says how close to an answer a kind is. **No kind here has beaten a price.**

### The two best places

1. **Temperatures, the long shots between 2 and 20 cents.** The only kind with enough questions to be answered this year, and the only past gain worth the name. The fault to mend is known: our number for a long shot is twice too high. Work: bring that number down on the older half of the days, write the entry, and read once on days nobody has used. Do not touch the two running tests. We still expect a true gain under 4.6 cents, perhaps none.
2. **Football players, for the season from September 2027.** Nearest to the price of all we have judged. Free files already hold who was hurt and how long each player was on the field. The last try with a changed role did not pass, so that is not to be repeated; a new one needs a new input. Build it in the summer. Nothing can be learned before the autumn.

**Next in line, and only if the new page points there:** who plays in NBA games. It is the largest thing our NBA chance does not know. But a free source with a clean licence has not been checked, and cards on games cannot show a gain of 4 cents before 2028. Who is in goal for hockey: the same, with even fewer bets.

### Stop spending on

- **Winners of NFL games and of baseball games.** The first lost to the price, the second is no better than a plain strength number.
- **Rules made from the price alone** (cheap YES bets, price steps, old prices that lag). Tested again and again: 2 to 7 cents lost or nothing.
- **Base rates and outside views.** 2.2 cents lost on 35,235 trades.
- **Weekly economy numbers, the Fed and inflation.** Too few cases for years.
- **Coins further out than a day,** and more coin questions: no more evidence comes from them before the end of 2027.
- **Narrower ranges and lower limits.** They add cards, not better ones.

All of these tests keep running to their own day. Stopping means: no new building time.

## 4. What was built

- `src/lib/kpm189/cents.ts` (the split and the sums) and `cents.server.ts` (the stored side).
- Each of the five card steps (hockey, coins, basketball, odds, weather) adds its look after its cards are chosen. If that fails, the cards go on. In the tests the cards, the counts and all other stored values are the same as before.
- `/api/jobs?mode=cents-missing`: means in cents and counts. It writes nothing. Two of the tables also hold final scores: the page does not name those columns, and a test changes every final score and gets the same answer, letter for letter.

## 5. Plan for bets while a game is on (no code; for the owner to decide)

**The problem.** The price is read, then a goal falls, then we read the score. The old price looks like a bargain. 3 of 30 bets with a price in time looked cheap enough, 2 of them in one game. We do not know yet whether they were real.

**Step 0, free, already built.** On the new page, compare "no goal since the price was read" with "a goal since the price was read, or not known". If the first group has 0 inside the limit after two weeks and at least 20 games, **stop here**: there is nothing to build.

**Step 1, only if that group has some.**

1. At :03, just before the grading job's last Kalshi request: read the score of the day's games (S1).
2. In the free places of that request: the prices of bets on games that are on. At most 20 names, behind everything that is there now.
3. At :05 the score is read as today (S2).
4. A card only if all of these hold:
   - S1 was read before the price and S2 at least 60 seconds after it. The league's page can be a little late; the market is not.
   - The same goals for both teams in S1 and S2, the game on in both, not in a shootout.
   - S1 and S2 at most 5 minutes apart.
   - Our chance is worked out with the clock of S1 **and** of S2, and the less good of the two near ends counts. This is stricter than today.
   - Every other line of the card rule as it is: range, 2 cents, fee, size, 20 minutes.
5. One of them missing: no card, and the reason is counted.

**What it still cannot see:** a power play, an empty net, a goal that is being looked at again. The price knows these. So a bet that passes can still be too good to be true, and the cards stay practice only.

**Requests.** To the league: 1 each half hour for each day with games on, now. Then 2. On a usual evening of 8 hours that is 16 now and 32 then. To Kalshi and Polymarket: 0 more. Polymarket is left out: the free places are Kalshi's.

**What to expect:** 0 to 1 card a week.

**Draft of the entry** (to be entered alone, before any code):

> *Id:* `kpm1xx-live-score-before-and-after`. *Rule:* as in step 1, points 1 to 5. *Expected:* of the looks that seem cheap today, more than half fall away; 0 to 1 card a week. *Limits:* none of the card rule's numbers changes, except that two chances are made and the less good one counts. *Requests:* one more a half hour to the league while games are on, none to an exchange. *Judge:* the existing one for practice cards (1 July 2027), the same kinds; cards made under this rule are marked and also counted apart. *Stop:* no such card in 60 games, or a refusal by the league. *Seen before:* counts of 31 December (3 of 30), and the two groups of step 0. No result.

## 6. Steps for the integrator (minutes 0 to 9 or 30 to 39)

1. Apply the patch and deploy. No migration, no switch. Base `3e050c5db`.
2. Likely small clashes: the first names of the test list in `package.json`, the end of `research/register.json`, `src/lib/test-ledger.ts` beside kpm188's row, and the lines beside `countAges` in three card steps. Keep both sides.
3. `/api/jobs?mode=cents-missing`. `runningRecords.groups` has hockey and coins at once. `looksOfTheCardSteps` fills after the next card step (about :06), for hockey and coins. `notRead` must not be there.
4. Check one group by hand: half the gap + fee + 2 + range - lead = missing, within 0.3 cents of rounding.
5. Put the averages of step 3 into the table of part 2, with the number of games beside each.
6. `mode=own-checks`: requests must not rise.

## 7. Not verified

- No average in cents was seen by anyone. The page never ran on real rows.
- That the page answers in time on the real tables. They are small now (under 1,000 hockey rows), and each read stops at 20,000 rows.
- The figures of part 2 come from one evening and one look.
- Whether the league's page is ever more than 60 seconds late after a goal. The plan assumes not. `game_states` could show it.
- Questions a week for temperatures, NBA and hockey are from earlier rounds' counts and guesses (kpm179).
- Whether a free source says who plays in the NBA and who is in goal, and what its terms allow.
- The type check here covered the changed files alone. The full one is GitHub's.

## 8. Left out on purpose

- Who is in goal and travel: our rows do not hold them, so a check would be a guess.
- Football players on the new page: they have no card, and their test is already counted elsewhere.
- A picture on the site: two weeks of numbers first.
- A test of a waiting order at our own limit: only worth it if many bets lack a cent or less.
- "Who was right": that is for the judges on their days.

## 9. For the owner to decide

1. **Goals under way:** may we ask the hockey league once more each half hour, if step 0 shows cheap bets with no goal in between? Our advice: wait for step 0, then decide.
2. **The next own chance:** temperatures, long shots first? Our advice: yes.
3. **The stop list** in part 3: no new building time there. Our advice: yes.

**For the owner, in plain words:** You see almost no cards because the prices are close to what we think, not because something is broken. A hockey bet must be about 12 cents cheaper than our own number before we would show it, and none was. We can now count, for every kind of bet, how many cents are missing and why, and the first numbers come as soon as this is live. Nothing we have tested so far beats the market after fees, so we cannot tell you that any bet will win. Our best chance to find one this year is in temperature bets, where we get the most questions and an answer on 31 March. We expect that answer to be no, and we will say so either way.

## Changelog lines

- feature: We now count how many cents a bet is too dear for a bet card, and why: the fee, the gap between the buying and the selling price, our safety range, or a price close to our own chance.
- data: For hockey, Bitcoin and Ether, basketball and weather bets we now keep daily totals of how far our chance is from the price. No result is used.
