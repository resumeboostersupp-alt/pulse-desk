# algo20: looking back at rounds 11 to 19 of the learning engine (2026-12-29)

Not advice. No page, shown chance, reader, running test, date or bar changes in this round. It adds one register entry, a rule for readers.

## The answer

**Nineteen rounds have not made one forecast on the site better, and no BUY has changed.** Rounds 11 to 19 made the tests honest and
readable. That was needed. It is now mostly done, and more of it will not make a forecast better.

**The engine's slots should go to other work.** Keep one short round on each day a result is due, and give the rest to work a visitor can see. Section 7.

Four things to act on, soonest first:

1. **The Bitcoin 15-minute test against Kalshi's price is due in about a week and nothing can judge it.** It is read at 500 pairs. It has 143,
   and gains about 48 a day, so **about 2027-01-06**. The calendar shows only 06-30.
2. **One February test can never collect a row the way its judge counts.** The three-voices Weather test (02-28) counts 0 contracts today, though its chance was
   written on 42 of 42 rows at two checked midnight writes. The judge looks only at a contract's first row; the entry says "the first such row".
3. **A test the site calls unjudged was judged on 2026-12-10.** The SEC filings test has a kept answer on 1,003 companies. The Tests list still says "Nothing judged yet".
4. **The question about stopping 16 overlapping tests has waited since round 10.**

What the owner can now trust: it is written down who may see a result while a test is still open, and what may never follow from it.

## 1. Round by round

"Live" is release 671ad695 (2026-12-29 17:48Z). Rounds 18 and 19 are merged but wait for the next release. Sources: each round's audit.md, the register,
and counts-only reads of the live site on 2026-12-29 18:30Z.

| Round | What it claimed | Does the live site do it? | What a judged score says |
|---|---|---|---|
| 11 judges | every due look is read by one route, once, and a test fails if an entry has no judge | **Yes.** `mode=looks` answers for 47 entries, no failure, none open yet. **Two holes:** Bitcoin quotes, and the three-voices row rule | nothing due yet |
| 12 older judges | 94 judges checked: 22 agree, 58 mended, 9 differ, 5 unclear; 8 new ones | **Yes**, same route | nothing due yet |
| 13 college basketball | pair an outside rating with Kalshi's games, in shadow | **Partly.** The second dry read was clean. A third is set for 12-30. No row is written: the forward entry is still a draft | none; the curve fit is a choice of two numbers |
| 14 judges, weekly check | no "passed" before the whole-register step; the morning NOAA figure mended | **Yes.** The morning figure was on 36 of 36 rows on 12-29 and 0 of 36 on 12-28 | nothing due yet |
| 15 which contracts are mispriced | ask it on our own rows | ran once, nothing to deploy | **too few to tell**: 6 free contracts; no result read |
| 16 size beside each daily mark | store the number on offer | deployed with 671ad695; the first daily write with sizes was not checked here | none; asks nothing |
| 17 alarm when our chance slips | false alarms under 20% a year, sooner than the dates | **Yes, as a read that stores nothing.** Weather has 29 days, Props 17, no alarm | first version **did not pass** its own limit; the second is a description |
| 18 own college rating | beat a flat home chance, then the price | not live yet; nothing to see | **too few to tell**: 0 free games against the price. Beside it: 0.6199 against 0.6337 on 243 games, which says nothing about the price |
| 19 weekly weak spot | name our weakest spot and see if it lasts | not live yet; not built further | **too few to tell**: 0 of 20 slices open; no result read |

**Judged on new days, all nine rounds together: 0. Shown chances made better: 0. BUYs changed: 0.** This is no surprise: the rounds ran on 12-28 and 12-29, before
any look was due. The register holds 683 entries with this round's: 21 passed, 35 passed in part, 127 did not pass, 18 too few, 336 open (`state.json`).

**The price is still ahead of us:** by 0.0214 on Weather (1,183 contracts, 30 days, t 4.8) and 0.0103 on Props (3,945 contracts, 18 days, t 3.0)
(stored answer of `bp13-map`, 12-29 18:01Z).

## 2. The plan of round 10, item by item

| algo10's plan | Now |
|---|---|
| 1. Judges first | **Done** (11, 12, 14). Two holes found today |
| 2. Commit each January look on its day | **Not due.** The first is 01-08 |
| 3. Stop 16 overlapping tests, with the owner's yes | **Late.** No answer yet, so nothing was stopped |
| 4. Back two Weather ideas | **Done so far.** The rain and wind reader is on since 12-28. "Everything together" is on 84 rows, the morning write on 36 a day |
| 5. College basketball | **Late.** Two rounds spent, nothing collected; about 150 priced games are lost each week |
| 6. Decide what the nearby Props lines are for | **Dropped.** Still stored, still no reader. Decide by March |
| 7. Which contracts does the price get wrong | **Done early** as 15: too few |
| 8. Read the February results together | **Not possible yet** |
| 9. Look back again | this round |

Not in the plan and done instead: size beside each mark (16), the slip alarm (17), our own college rating (18), the weak-spot scan (19).

## 3. Every look from 2027-01-01 to 03-31

**54 looks, and every one has a judge by name** (`state.json`, from the calendar's own code and algo11's list). Most run through `mode=looks`, which is live.
Counts are from its dry answer, 12-29 18:30Z. "Asks for" is the floor in the entry.

| Day | What | Has | Asks for | Worth knowing |
|---|---|---|---|---|
| **about 01-06** | **Bitcoin, 15 minutes, against Kalshi's quote** | 143 | 500 | **No judge.** Not one of the 54, because the entry names a count and not a day |
| 01-08, 01-15 | late news in Props | 114 | 450, 900 | none graded yet |
| 01-13, 01-28 | Questionable teammate | 17 | 150, 230 | likely "not yet" |
| 01-18, 02-08, 03-01 | nine more Weather stations | 108 | 300, 700, 300 | **the likeliest pass of the winter**, by its own entry at 03-01 |
| 01-20, 02-10, 03-03 | closing price, Weather | 0 | 120, 240, 100 | started 12-28. If still 0 on 01-03, look into it |
| 01-27, 02-24 | closing price, Props | 0 | 25, 20 | few football days are left |
| 01-30, 02-24 | closing price, second version | 0 | 22, 20 | starts 12-30 |
| 02-15 | price mix, refit, Bitcoin refit | 912, 912, 322 | 300 each | enough rows |
| 02-15 | Weather: sharper, today's reading, Weather Service blend | 167, 180, 192 | 300 each | on course |
| 02-15 | Props: refit by kind | 429 | 300 | enough rows, few days |
| 02-15 | injury report: first, late, team week | 12, 0, 101 | 150 each | the first stopped writing on 12-27; the late one has never written a row that counts |
| 02-15 or 02-16 | injury benefit and its report read; Sleeper's lists | 140, 35, 31 | sixty cases, and so on | |
| 02-16 | role, sportsbook line (two), game count | 458, 128, 128, 160 | 2,000, 400, 400, 600 | wait for the props gate, which is decided about 02-16 and is not on the calendar |
| 02-17 | short night; Props after fees; last looks of the two January Props tests | 79, 24 | 1,500, 500 | |
| 02-20 | learning rule | 42 Weather, 14 Props | 400, 600 | its entry expects no |
| 02-28 | three voices, Weather | **0** | 300 | **the judge counts nothing: see below** |
| 03-01 | settlement-day hours | 15 | 200 | algo12: nearly certain void |
| 03-03 | 80% range | 0 | 200 | 3 nights stored |
| 03-06 | gap sightings | 4,899 | 30 a kind | |
| 03-07 | coin order flow | not counted by the route | 60 days | judge in its own code (`coin-flow-forward.ts`) |
| 03-15 | NOAA figure as centre | 84 | 600 | |
| 03-22 | outside ladder; outside disagreement | not counted by the route | | judges in their own code |
| 03-31 | joint, width, which model | 84 each | 3,000 | |
| 03-31 | morning write, and after fees; first write after fees | 36, 10, 72 | 2,700, 800, 1,500 | |
| 03-31 | shifted voices; lean and next move | 35, 24 | 300, 60 | |
| 03-31 | extra forecasts; tomorrow's forecast | 0, 0 | 300 each | nothing was ever built that writes them: they will say "too few" |
| 03-31 | first Weather log; SEC filings | not counted by the route | 300 | judges in their own code. **SEC filings already has its answer** |

**The three-voices fault.** `src/lib/algo11/older.server.ts` takes each contract's first stored row and then asks whether it carries this chance. That first row is written at 15:00 to
16:00 UTC, when two of the three voices have not arrived, so it never does (bp10 found this). The entry reads: "crowd rows with a non-null detail.oursEns, the first such row per
ticker". algo11 chose the stricter reading for all "first row" tests in one line of a table. Here the words leave no choice. `2026-12-26-bp5-weather-nbm-centre-forward` uses the same words; it loses
only the days before 12-28. **Not changed here** (this round changes no reader). It must be mended, in writing, before any look: no result has been read.

**The Bitcoin gap.** Entry `2026-12-26-bp4-btc15-exchange-quote-forward`: "READ at 500 paired rows with an outcome". algo11 filed it under "dates far off".
The scorer in `chance-record.ts` belongs to the older entry of 12-13, whose own path holds no pairs. The 143 are quotes; not each has its result yet.

**The calendar can hide others.** 132 open entries have no date it can place. Many are rules and amendments, but any that is "read at N rows" is missed the same way. They were not checked one by one.

## 4. Question A: who sees results of contracts that open tests hold

110 open forward tests rest on contracts. Nearly every contract we list is in several.

| Reader | What it sees today | What it could harm |
|---|---|---|
| Judges (`mode=looks` and the older ones) | their own test, on its day | nothing, but a January look reads contracts that other tests hold to 06-30 |
| algo1 nightly list; algo3, algo4 and algo5 on the same board | our shown chance against the price on **every** graded contract: by station, kind of prop, lead, hour, **price band** and **which side of the price we are on**. It never reads a test version | **Price band** is close to the long-shot tests' answer (06-30). **Side** is close to the after-fee tests' answer (from 02-17). Station and hour cells could steer someone toward a Weather version. Path: 14 stored ideas; none was registered |
| bp2 scoreboard, algo17 alarm | whole families only | little: no open test's verdict is that figure |
| sig17 weekly scorecard | whole families by week, on a page | the same, but visitors see it |
| algo2 learning rule | how each first row ended, by a frozen formula that moves its own weights | nothing: it is that test's registered input |
| Outside ladder (outside1) | past rates by class, fed back into its own rung | nothing, for the same reason |
| Weather station correction | station readings, not contracts | nothing |
| Record page, recent results, mispriced board | how calls and prices ended, contract by contract | a reader could add them up by hand |
| **Running tallies shown before their day**: five bookmaker-line tests, picks, stance, outside forward, source against mid, cheap yes | the test's own running figure. Their entries allow it | **the most direct one.** A builder who has seen it can lean on when to stop, or what to try next. Their formulas are frozen, so the verdict itself is safe |
| algo15, algo18, algo19 | nothing held | none; and so they ended with too few |
| Check routes, calendar | counts | none |
| buys14 rule for a BUY | results only after a recorded pass | none today: both families are shut |

**Told plainly:** while looking for this I opened the stored answer of the `bp13-map` route. It prints running results of the five open bookmaker-line tests. I repeat and use none of
them. By the new rule, any later entry of mine on that family must say so.

### The one rule

Registered as **`2026-12-29-algo20-open-test-contracts-rule`**, before anything reads under it. In short:

1. **Nobody reads the result of a contract an open test holds.** When unsure, it is held.
2. Always allowed: a test's own judge on its day, the graders, and a frozen formula that takes results in.
3. **Older readers keep their own words** and get no new cell. What they print is a place to look, never a finding.
4. **A new reader** needs its own entry first. It may compare only the chance we show with its price, in whole families or in slices fixed beforehand, and may only name a place.
5. Never, except by the test's own judge: a test version's chance, a paper bet's result, or new cells by price band, quote width or side.
6. **What may never follow for an open test:** a change of formula, unit, floor, bar or date; an early stop or an extension; choosing which open test to back; a shown chance, a BUY or a word to a visitor.
7. **The one thing that may follow is a new entry, judged only on contracts first written after the place was named.**
8. A new test of price against result does not look before older open tests of the same question on the same contracts have ended. If one runs much longer, it is named.
9. A breach is written down. If a frozen part changed after it, that test is void.

So algo15, 18 and 19 were right under the default, algo17 fits item 3, and algo1 may go on as it is but may not grow. No program enforces any of this.

## 5. Question B: the weekly weak-spot scan (DRAFT, not registered)

The rule allows it. A draft, with algo19's slices and floors:

- **Id:** `algo20-draft-weak-spot-v2-forward`. **Map place:** `"described"`, as algo19's.
- **Reads:** a contract's first graded crowd row; the chance the site shows and the stored price; held contracts included, under item 4 of the rule. No test version, price band, width or side.
- **Slices:** algo19's twenty less "Weather, first written before noon UTC", which holds no contract. Nineteen.
- **Measure, size, days:** as weak-spot-v1: gap by due day, a slice against the rest of its family, 5 contracts a day, at least 0.01 a contract, 30 days to open, 5 open slices to run.
- **Naming, four times a year and not weekly:** the first Monday of January, April, July and October 2027 on which the floors are met. Holm over nineteen at 0.05 / 4. Weekly naming would be 52 tries.
- **Judging:** only on contracts first written after the commit that names the slice. One read, after 30 more due days for a family and 120 for a station or a kind of prop. HELD UP: the mean gap above 0, one-sided p under 0.05 divided by the slices named that day.
- **What follows:** a name for the integrator. No change to any test, page or chance.
- **Expected:** it names Weather as a whole, which we already know, and no station until autumn.

**Our advice: do not register it now.** It would repeat what bp2 prints every day. It is worth a slot only when a round is ready to act on what it names.

## 6. Question C: dates for the college basketball test (still a DRAFT)

algo13's draft looks on 2027-02-16 and 2027-04-13. Its contracts sit in tests of price against result that end on 2027-06-30 (long-shot bands, late favourite drift, bookmakers' lines on sports, the outside view). Under
item 8 of the rule it should be:

- **One look, on 2027-07-01.** The season ends in early April, so all games are in by then and a second look adds nothing. The after-fee test beside it: the same day.
- **No sequential design.** A plain one-sided 2.5% bar, both halves of the days above 0, the whole-register step, at least **1,000 games on 60 days**. Until then counts only.
- **Planned games: about 2,000,** not 2,200, if it is registered by about 01-04 (algo18's count: about 150 priced games a week).
- **Tests that run longer and must be named in it:** `sig-05` (09-30) and `sig-08` (12-31). Both are "not yet run". The 91-to-99-cent maker test (12-31) should be checked for college series before registering. It does not wait for them: one average over a season
  shows none of their answers, and nothing is said about them.
- **One college test, not two.** Use the outside rating as the test and algo18's own rating as a figure beside it with no verdict.
- **First:** the third dry read of 12-30 must be clean, and a writer must exist: the outside rating has to be stored before each game.

**Expected:** DID NOT PASS. The date costs nothing to a visitor: a February look could not have led to a BUY either.

## 7. Question E: what changed something, and what to do next

| Changed what a visitor sees, or a BUY | Only measured or prepared |
|---|---|
| **BUY: none. Forecast: none** | 13, 15, 17, 18, 19 |
| 14: a "passed" can no longer show before its last check; hit rates stay hidden while a test runs. None had been shown wrongly yet | 11 (the injury and Sleeper tallies now stop before their day) |
| 16: two lines of the Tests list corrected; a new number stored each day | 12 (some running figures are gone from two routes) |

### Upgrades that moved a judged score, in 20 rounds

**None.** On new days nothing has been judged.

### Kinds of work that never moved one: stop them

- **Studies on our own graded contracts outside open tests** (15, 18, 19). Three rounds, three times "too few". They cannot work before July. No more until 2027-07-01.
- **Another version of our Weather or Props chance on the same contracts.** 58 of the 110 open tests on contracts are already about a chance of our own, 46 of them on Weather or Props.
- **More search on stored history** (algo10's finding stands: 14 ideas, none registered).
- **Checks on the checks.** 11, 12 and 14 found real faults. What is left is small and belongs to the round that reads a look.
- **Alarms and scans that nobody acts on** (17, 19). Keep the alarm as a read.
- **Closing price as a guide:** after its last look.

### Why so few rounds change anything

Every test here waits for a date, and **no test has a screen ready for a "yes"**. A pass today would start a new round, not a change. So, for rounds 21 to 30:

1. **No round starts unless its brief names what a visitor sees if the answer is yes,** and what is removed if it is no.
2. **Build that screen first,** switched off, for the few tests that can pass.
3. **A "no" also changes something:** the version stops writing and its line leaves the running list.

### Should the engine keep its slots?

**No.** The owner's rule of 12-26 hands over a track's slots after 15 rounds with no judged gain, once its tests start being judged. That starts on 2027-01-08. By 02-20 most of the winter's results are in.
Our advice is not to wait. The engine keeps short rounds on the days below. The other slots go to work a visitor sees: the page and tab rounds, which were paused on 12-26 only until the engine was live, the Best buys
results (first graded 2026-12-31), and the stock work that does not depend on waiting.

## 8. Plan for rounds 21 to 30, ranked

| Rank | Round | When | What it could change for a visitor | Size |
|---|---|---|---|---|
| 1 | **21. Three repairs.** A judge for the Bitcoin quotes; the three-voices row rule, as its own entry before any read; the SEC filings line on the Tests list. Then list every open entry that is "read at N rows" | **before 01-06** | the Bitcoin card stops saying "untested against the exchange price" and gives its verdict; a wrong line on the Tests list is put right | small |
| 2 | **22. A screen ready for "yes".** The Weather card with the NOAA figure as its centre (test of 03-15) and with everything together (03-31), built behind a switch that is off, with the owner's answer asked beforehand | by February | if one passes and the owner has said yes, the Weather chance changes the same day | medium |
| 3 | **23. Read each January look on its day** and say it plainly on the Tests list | 01-08 to 01-30 | dated answers in place of "running" | small, eight dates |
| 4 | **24. Stop the 16 overlapping tests,** if the owner says yes | on the yes | a shorter Tests list; every other test gets easier to pass | small |
| 5 | **25. College basketball: decide once.** Register with the dates of section 6 and build the writer by about 01-04, or drop it for this season | by 01-04 | nothing before July; then a chance on game cards if it passes | medium |
| 6 | **26. Read the February results together** and stop what failed | 02-15 to 02-20 | losers leave the site; a winner goes to the owner | medium |
| 7 | **27. The nearby Props lines:** one test, or stop storing them | by 03-01 | nothing, or less stored each day | small |
| 8 | **28. The March looks:** nine more stations (03-01), then the NOAA figure on the stations we show (03-15) | 03-01 to 03-15 | the likeliest change to a shown Weather chance. The nine stations alone change no card: they are shown nowhere | small |
| 9 | **29. The 03-31 looks:** everything together, the morning write, our chance after fees | 03-31 | a better Weather chance; after fees is the only one that can lead to a BUY, and its entry expects no | medium |
| 10 | **30. Look back** and close the track if nothing was judged better | after 03-31 | | small |

These are about ten short rounds over three months, not ten in two days. **The slots between them go to the other tracks now.**

## Skipped as low value

- Changing algo1's cells by price band and side: the rule fences them, and a change needs a round of its own.
- A program that enforces the rule: it would have to know every test's contracts; several kinds of row hold them.
- Checking all 132 entries without a date (part of round 21).

## Questions for the owner

1. May the 16 overlapping tests of algo10's section 2 stop at their next look? Default: nothing stops until you say yes.
2. May the engine's free slots go to the pages and the stock work now? Default: the rule of 12-26, so after the January looks.

## After-deploy checks

1. The Tests list shows the new rule as a descriptive record, and `mode=algo10-calendar` counts one more register entry and the same number of looks.
2. Nothing else: no route, table, job, host or page is added.

## Not verified

- When the Bitcoin test reaches 500 pairs **with a result**: 143 is the number of usable quotes; the pace of the last three days is assumed.
- The kept SEC filings answer: that it exists, its date and its coverage were read, not its verdict.
- That the first daily write with sizes (round 16) has run.
- The five judges outside `mode=looks` were found by name in the code; they were not run.
- Whether the maker test of 91 to 99 cents holds college games.
- The table of section 4 comes from reading code and entries. A script run by hand could read results without being listed.
- Power figures are quoted from earlier audits, not worked out again.

## Changelog lines

- model: We looked back at rounds 11 to 19 of the work on our forecasts. They made our tests stricter and easier to read, but none has yet made a chance you see here better, and the market price still beats ours on Weather and player props.
- model: We wrote down one rule for who may see how a contract ended while a test on it is still running. Anything found that way now counts only if it holds up on contracts listed later.
