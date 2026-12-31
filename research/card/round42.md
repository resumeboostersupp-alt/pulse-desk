# card42 and card43: when will we know if a kind of card can be trusted, and what happens then

31 December 2026. No register entry (nothing is tested; only rows are counted), no migration, no new request. One switch, off. Nobody read how a bet ended or a later price.

## 1. Kinds that will probably not have enough by their day

These are sums on card15's guesses of cards a day, not counts. No stored answer this round could open holds a card row, so "rows so far" must come from the route in section 6.

1. **Hockey, 1 July 2027: most likely too few in all four bet types.** Each needs 100 games by 15 June, about 0.85 a day of season. At the middle guess the largest type reaches 100 in 12 of 100 tries, the other three in 0. About one hockey game in seven would need a card in that one type. Also, hockey cards need the show switch of our hockey chances (algo29), which the work notes of 14:13 UTC still give as off. Until it is on, no hockey card can be made.
2. **Bookmakers' odds, 8 July 2028: 0 in 100 at the middle guess** (under one card a week, about 54 in all). The entry expected this. Its long shots have even fewer.
3. **Weather long shots, 8 January 2028: cards are off, so nothing is counted.** At the past pace they must be on by about 29 September 2027 to reach 100; at half that pace by 14 July. Later than now also means a weaker test.
4. **Bitcoin and Ether long shots, 8 January 2028: a toss-up**, 69 in 100 at the middle guess, 0 at the low one.
5. **Bitcoin in 15 minutes, 8 July 2027: tight.** 1,800 buys need 10 a day from 1 January. At 10 a day: 60 in 100. Its entry expected 7 to 20.
6. **BUYs on the boards, 1 July 2027.** Outside chances and ladders: no BUY was seen when the entry was made; it expects too few.
7. **Baseball, 20 November 2028.** 3,600 games need nearly two whole seasons. If about a quarter of the 2027 and 2028 games are lost to the lockout, there are too few. Its record is off until opening day, as planned.

NBA is fine at the middle guess and not at the low one. Football's chance test has about 590 games for 450.

**What could honestly be done now, each by a new entry and with new cards only:**
- Hockey: cards on games after 15 June 2027 belong to no test at all today. A new entry before that day could count exactly those, so nothing is read twice. One season gives about 157 cases in the largest type at the middle guess and about 52 in each other type. Its day cannot be before 8 July 2028, because the bookmakers' odds cards hold hockey games until then. It would settle the COUNT. It would still miss a true gain of 4 cents almost surely (card15).
- Bookmakers' odds: a new version with a different range would be a new test. The step already counts what 3 and 5 points would give; wait for those counts.
- Weather: the owner's yes or no on the cards. No new entry is needed for the present test.
- Nothing for the others until a month of counts is there.

The same hole exists for every kind: cards after its last counted day are shown and written down, and no test counts them.

## 2. The kinds

Printed by `research/card42/table.mjs` from the code and `enough.json`. Rows so far, switches and pace stand in `/api/jobs?mode=card-when`, counted on the call. "A day" means a day of full season; the thin playoff days count for less.

| Judged on | Kind | Part | Needed, on days | Last day that counts | A day needed in season | A day guessed: low, middle, high | Enough in 100: low, middle, high |
|---|---|---|---|---|---|---|---|
| 2027-07-01 | Hockey | winning by how much, before the game | 100 games, 20 | 2027-06-15 | 0.85 | 0.08, 0.25, 0.5 | 0, 0, 0 |
| 2027-07-01 | Hockey | who wins, during the game | 100 games, 20 | 2027-06-15 | 0.85 | 0.25, 0.75, 1.5 | 0, 12, 100 |
| 2027-07-01 | Hockey | goals in all, during the game | 100 games, 20 | 2027-06-15 | 0.85 | 0.08, 0.25, 0.5 | 0, 0, 0 |
| 2027-07-01 | Hockey | long shots | 100 games, 20 | 2027-06-15 | 0.85 | 0.08, 0.25, 0.5 | 0, 0, 0 |
| 2027-07-01 | BUYs on the boards (no card) | an outside chance | 100 questions, 20 | 2027-06-15 | - | no guess | - |
| 2027-07-01 | BUYs on the boards (no card) | both sides across the two exchanges | 100 questions, 20 | 2027-06-15 | - | no guess | - |
| 2027-07-01 | BUYs on the boards (no card) | an easier question cheaper than a harder one | 100 questions, 20 | 2027-06-15 | - | no guess | - |
| 2027-07-01 | Leans in Best bets (no card) | from place 21 on | 100 questions, 20 | 2027-06-15 | - | no guess | - |
| 2027-07-08 | Bitcoin in 15 minutes (no card) | all buys on paper | 1800 pretend buys, 120 | 2027-06-30 | 9.94 | 10, 15, 20 | 60, 100, 100 |
| 2028-01-08 | Bitcoin and Ether | over 20 cents | 100 cards, 60 | 2027-12-15 | 0.29 | 0.2, 0.7, 2 | 0, 100, 100 |
| 2028-01-08 | Bitcoin and Ether | long shots | 100 cards, 60 | 2027-12-15 | 0.29 | 0.09, 0.3, 0.86 | 0, 69, 100 |
| 2028-01-08 | Weather long shots | long shots on the day's high | 100 cards, 60 | 2027-12-15 | 0.29 | 0.7, 1.4, 2 | 100, 100, 100 |
| 2028-07-01 | NBA | who wins | 100 games, 40 | 2028-06-20 | 0.34 | 0.4, 1.2, 2 | 96, 100, 100 |
| 2028-07-01 | NBA | winning by how much | 100 games, 40 | 2028-06-20 | 0.34 | 0.2, 0.6, 1 | 0, 100, 100 |
| 2028-07-01 | NBA | points in all | 100 games, 40 | 2028-06-20 | 0.34 | 0.2, 0.6, 1 | 0, 100, 100 |
| 2028-07-01 | NBA | long shots | 100 games, 40 | 2028-06-20 | 0.34 | 0.2, 0.6, 1 | 0, 100, 100 |
| 2028-07-08 | Bookmakers' odds | who wins, over 20 cents | 100 games, 40 | 2028-06-20 | 0.22 | 0.03, 0.12, 0.5 | 0, 0, 100 |
| 2028-07-08 | Bookmakers' odds | long shots | 100 games, 40 | 2028-06-20 | - | no guess | - |
| 2028-11-20 | Baseball (MLB) (chance only, cards closed) | who wins | 3600 games, 200 | 2028-11-12 | - | no guess | - |
| 2028-11-20 | Baseball (MLB) (chance only, cards closed) | winning by how much | 3600 games, 200 | 2028-11-12 | - | no guess | - |
| 2028-11-20 | Baseball (MLB) (chance only, cards closed) | runs in all | 3600 games, 200 | 2028-11-12 | - | no guess | - |
| 2029-02-20 | Football (NFL) (chance only, cards closed) | who wins | 450 games, 60 | 2029-02-14 | - | no guess | - |
| 2029-02-20 | Football (NFL) (chance only, cards closed) | winning by how much | 450 games, 60 | 2029-02-14 | - | no guess | - |
| 2031-02-20 | Football (NFL) (chance only, cards closed) | points in all | 900 games, 60 | 2031-02-14 | - | no guess | - |

How the pace is said: from the first row on, and only after seven finished days of season; before that "too early to say". Thirty days of season with no row at all is said as too few. Only days with such games count, so a summer does not look like a stop. Football's playoffs are taken as thin days (0.2), or January would make a sound count look too slow until autumn.
A bet called off later still counts here and falls out on the day, so the real count can be a little lower.

## 3. What each answer changes (card43)

On the day, whatever the answer: the judge reads each part once; cards that are over begin to say right or wrong; **no open card changes**. BET comes only from the list PASSED in `kpm157/kinds.ts`, which is empty and which only a commit changes. A test holds this.
Quotes are copied letter by letter, and a test looks each one up in its entry. Where an entry is silent the table says so. Proposals are ideas, decided by nobody.

**Hockey** (`2026-12-31-kpm159-practice-cards-forward`)

| Answer | The entry says | Words | Amount | Switches | Who | The entry is silent on | Proposal, not decided |
|---|---|---|---|---|---|---|---|
| Pass | "The word BET still needs a new entry." "It is no promise and no advice." "has passed and a new entry has put that pass on the list." (2026-12-31-kpm159-bet-card-rule) | After the new entry, new cards of that ONE part say BET in place of PRACTICE ONLY, and 'How much' says that this kind made money in its test and can still lose. A pass over 20 cents opens no long shot, and the other way round. | From the visitor's own budget, typed on their device, by the rule that stands: a quarter of the Kelly amount from the near end; at most 5% a bet (1% a long shot), 5% an event, 15% a day, and their own loss limit. No budget typed: no amount. | One line in PASSED (kpm157/kinds.ts) with the entry's name and day. No route or key can do it. | The owner says yes; then a builder registers the entry, alone, and changes that line. | The entry does not ask for the owner's yes, does not say how soon the new entry may follow, and does not say when a kind that says BET must stop saying it. | The new entry names a second test on new cards, with its day, and a stop: back to PRACTICE ONLY if that test does not pass. |
| Fail | "Anything else: did not pass." "Everything else. The amount is out of a made-up $100 and real money reads $0." (2026-12-31-kpm159-bet-card-rule) | None by themselves: the card keeps 'not proven yet' and PRACTICE ONLY. | None: $0 of real money, the same made-up amounts. | None. | Nobody has to act. | The entry does not say whether cards of a kind that did not pass go on being shown, nor that 'not proven yet' should then read otherwise. | Cards stay, at $0. 'Not proven yet' becomes 'did not pass its test on <day>' on that part's cards. The owner chooses whether to take the kind off the page. |
| Too few | "Fewer: too few to tell." | None by themselves: the card keeps 'not proven yet' and PRACTICE ONLY. | None: $0 of real money, the same made-up amounts. | None. | Nobody has to act. | The entry does not say whether counting goes on. Cards after its last day belong to no test. | A new entry before that last day, for cards first shown after it, with a day by which the count can be reached. The old cards are never added to the new ones. |
| Void | "A change of a range, limit, cap, unit, bar or day is a new version with a new entry." "If a frozen part of the test was changed after it, that test is VOID." (2026-12-29-algo20-open-test-contracts-rule) | None by themselves: the card keeps 'not proven yet' and PRACTICE ONLY. | None: $0 of real money, the same made-up amounts. | None. | The builder who finds it writes it into that round's audit. | The entry does not say what the page tells a visitor, nor whether cards go on being shown. | The kind goes on as PRACTICE ONLY under a new entry with a new day, which counts only cards first shown after it. The line on the page says that the test was spoiled and why. |

**BUYs on the boards** (`2026-12-31-kpm157-shown-buys-forward`)

| Answer | The entry says | Words | Amount | Switches | Who | The entry is silent on | Proposal, not decided |
|---|---|---|---|---|---|---|---|
| Pass | "None beyond counts." | None: a BUY keeps its words. | None. A pass names no amount. | None. | The owner, if anything on the boards is to change. | The entry does not say what a pass changes. The older rule of these BUYs says that the page never names an amount for them. | The BUYs stay as they are. A line beside them may say that this kind made money in its test. |
| Fail | "Anything else: did not pass." | None: a BUY keeps its words. BUYs are not hidden. | None: this kind has no amount. | None. | Nobody has to act. | The entry does not say what follows. | Nothing changes; the answer stands on the Tests page. |
| Too few | "Fewer: too few to tell." | None: a BUY keeps its words. BUYs are not hidden. | None: this kind has no amount. | None. | Nobody has to act. | The entry does not say whether counting goes on. | A new entry for new rows only, or an end: decided when the count is known. |
| Void | "A change of what is written, a unit, a bar or the day is a new entry." "If a frozen part of the test was changed after it, that test is VOID." (2026-12-29-algo20-open-test-contracts-rule) | None: a BUY keeps its words. BUYs are not hidden. | None: this kind has no amount. | None. | Nobody has to act. | The entry does not say what the page tells a visitor. | A new entry for new rows only. The Tests page says that this one was spoiled and why. |

**Leans in Best bets** (`2026-12-31-kpm157-shown-buys-forward`)

| Answer | The entry says | Words | Amount | Switches | Who | The entry is silent on | Proposal, not decided |
|---|---|---|---|---|---|---|---|
| Pass | "None beyond counts." | None: a lean keeps its words. | None. A pass names no amount. | None. | The owner, if anything on Best bets is to change. | The entry does not say what a pass changes. The older rule of the leans names no order or size. | The leans stay as they are. A line beside them may say that this kind made money in its test. |
| Fail | "Anything else: did not pass." | None: a lean keeps its words. | None: this kind has no amount. | None. | Nobody has to act. | The entry does not say what follows. | Nothing changes; the answer stands on the Tests page. |
| Too few | "Fewer: too few to tell." | None: a lean keeps its words. | None: this kind has no amount. | None. | Nobody has to act. | The entry does not say whether counting goes on. | A new entry for new rows only, or an end: decided when the count is known. |
| Void | "A change of what is written, a unit, a bar or the day is a new entry." "If a frozen part of the test was changed after it, that test is VOID." (2026-12-29-algo20-open-test-contracts-rule) | None: a lean keeps its words. | None: this kind has no amount. | None. | Nobody has to act. | The entry does not say what the page tells a visitor. | A new entry for new rows only. The Tests page says that this one was spoiled and why. |

**Bitcoin in 15 minutes** (`2026-12-31-card5-btc15-after-fees-forward`)

| Answer | The entry says | Words | Amount | Switches | Who | The entry is silent on | Proposal, not decided |
|---|---|---|---|---|---|---|---|
| Pass | "A pass opens nothing by itself: a new entry would have to say so." | None: there is no card. | None. A pass names no amount. | None. | The owner, then a builder with a new entry. | The entry does not say what a card for so short a bet would look like. | First a check whether a visitor could act within the minutes that are left. |
| Fail | "Anything else: DID NOT PASS." | None: there is no card. | None: this kind has no amount. | None. | Nobody has to act. | The entry does not say what follows. | Nothing changes; the answer stands on the Tests page. |
| Too few | "Fewer buys or days: TOO FEW TO TELL." | None: there is no card. | None: this kind has no amount. | None. | Nobody has to act. | The entry does not say whether counting goes on. | A new entry for new rows only, or an end: decided when the count is known. |
| Void | "this record then ends as it stands." "If a frozen part of the test was changed after it, that test is VOID." (2026-12-29-algo20-open-test-contracts-rule) | None: there is no card. | None: this kind has no amount. | None. | Nobody has to act. | The entry does not say what the page tells a visitor. | A new entry for new rows only. The Tests page says that this one was spoiled and why. |

**Bitcoin and Ether** (`2026-12-31-card1-coin-cards-forward`)

| Answer | The entry says | Words | Amount | Switches | Who | The entry is silent on | Proposal, not decided |
|---|---|---|---|---|---|---|---|
| Pass | "The word BET still needs a new entry." "It is no promise and no advice." "has passed and a new entry has put that pass on the list." (2026-12-31-kpm159-bet-card-rule) | After the new entry, new cards of that ONE part say BET in place of PRACTICE ONLY, and 'How much' says that this kind made money in its test and can still lose. A pass over 20 cents opens no long shot, and the other way round. | From the visitor's own budget, typed on their device, by the rule that stands: a quarter of the Kelly amount from the near end; at most 5% a bet (1% a long shot), 5% an event, 15% a day, and their own loss limit. No budget typed: no amount. | One line in PASSED (kpm157/kinds.ts) with the entry's name and day. No route or key can do it. | The owner says yes; then a builder registers the entry, alone, and changes that line. | The entry does not ask for the owner's yes, does not say how soon the new entry may follow, and does not say when a kind that says BET must stop saying it. | The new entry names a second test on new cards, with its day, and a stop: back to PRACTICE ONLY if that test does not pass. |
| Fail | "Anything else: did not pass." "Everything else. The amount is out of a made-up $100 and real money reads $0." (2026-12-31-kpm159-bet-card-rule) | None by themselves: the card keeps 'not proven yet' and PRACTICE ONLY. | None: $0 of real money, the same made-up amounts. | None. | Nobody has to act. | The entry does not say whether cards of a kind that did not pass go on being shown, nor that 'not proven yet' should then read otherwise. | Cards stay, at $0. 'Not proven yet' becomes 'did not pass its test on <day>' on that part's cards. The owner chooses whether to take the kind off the page. |
| Too few | "Fewer: too few to tell." | None by themselves: the card keeps 'not proven yet' and PRACTICE ONLY. | None: $0 of real money, the same made-up amounts. | None. | Nobody has to act. | The entry does not say whether counting goes on. Cards after its last day belong to no test. | A new entry before that last day, for cards first shown after it, with a day by which the count can be reached. The old cards are never added to the new ones. |
| Void | "A change of the range, hours, ages, caps, unit, bar or day is a new version with a new entry." "If a frozen part of the test was changed after it, that test is VOID." (2026-12-29-algo20-open-test-contracts-rule) | None by themselves: the card keeps 'not proven yet' and PRACTICE ONLY. | None: $0 of real money, the same made-up amounts. | None. | The builder who finds it writes it into that round's audit. | The entry does not say what the page tells a visitor, nor whether cards go on being shown. | The kind goes on as PRACTICE ONLY under a new entry with a new day, which counts only cards first shown after it. The line on the page says that the test was spoiled and why. |

**Weather long shots** (`2026-12-31-card13-weather-cards-forward`)

| Answer | The entry says | Words | Amount | Switches | Who | The entry is silent on | Proposal, not decided |
|---|---|---|---|---|---|---|---|
| Pass | "BET needs a pass here and a new entry." "It is no promise and no advice." "has passed and a new entry has put that pass on the list." (2026-12-31-kpm159-bet-card-rule) | After the new entry, new cards of that ONE part say BET in place of PRACTICE ONLY, and 'How much' says that this kind made money in its test and can still lose. A pass over 20 cents opens no long shot, and the other way round. | From the visitor's own budget, typed on their device, by the rule that stands: a quarter of the Kelly amount from the near end; at most 5% a bet (1% a long shot), 5% an event, 15% a day, and their own loss limit. No budget typed: no amount. | One line in PASSED (kpm157/kinds.ts) with the entry's name and day. No route or key can do it. | The owner says yes; then a builder registers the entry, alone, and changes that line. | The entry does not ask for the owner's yes, does not say how soon the new entry may follow, and does not say when a kind that says BET must stop saying it. | The new entry names a second test on new cards, with its day, and a stop: back to PRACTICE ONLY if that test does not pass. |
| Fail | "Anything else: did not pass." "'Did not pass' then means 'not shown', and a longer record needs a new entry." "Everything else. The amount is out of a made-up $100 and real money reads $0." (2026-12-31-kpm159-bet-card-rule) | None by themselves: the card keeps 'not proven yet' and PRACTICE ONLY. | None: $0 of real money, the same made-up amounts. | None. | Nobody has to act. | The entry does not say whether cards of a kind that did not pass go on being shown, nor that 'not proven yet' should then read otherwise. | Cards stay, at $0. 'Not proven yet' becomes 'did not pass its test on <day>' on that part's cards. The owner chooses whether to take the kind off the page. |
| Too few | "Fewer: too few to tell." | None by themselves: the card keeps 'not proven yet' and PRACTICE ONLY. | None: $0 of real money, the same made-up amounts. | None. | Nobody has to act. | The entry does not say whether counting goes on. Cards after its last day belong to no test. | A new entry before that last day, for cards first shown after it, with a day by which the count can be reached. The old cards are never added to the new ones. |
| Void | "A change of the range, hours, caps, unit, bar or day is a new version with a new entry." "If a frozen part of the test was changed after it, that test is VOID." (2026-12-29-algo20-open-test-contracts-rule) | None by themselves: the card keeps 'not proven yet' and PRACTICE ONLY. | None: $0 of real money, the same made-up amounts. | None. | The builder who finds it writes it into that round's audit. | The entry does not say what the page tells a visitor, nor whether cards go on being shown. | The kind goes on as PRACTICE ONLY under a new entry with a new day, which counts only cards first shown after it. The line on the page says that the test was spoiled and why. |

**NBA** (`2026-12-31-card7-nba-cards-forward`)

| Answer | The entry says | Words | Amount | Switches | Who | The entry is silent on | Proposal, not decided |
|---|---|---|---|---|---|---|---|
| Pass | "BET needs a pass here and a new entry." "It is no promise and no advice." "has passed and a new entry has put that pass on the list." (2026-12-31-kpm159-bet-card-rule) | After the new entry, new cards of that ONE part say BET in place of PRACTICE ONLY, and 'How much' says that this kind made money in its test and can still lose. A pass over 20 cents opens no long shot, and the other way round. | From the visitor's own budget, typed on their device, by the rule that stands: a quarter of the Kelly amount from the near end; at most 5% a bet (1% a long shot), 5% an event, 15% a day, and their own loss limit. No budget typed: no amount. | One line in PASSED (kpm157/kinds.ts) with the entry's name and day. No route or key can do it. | The owner says yes; then a builder registers the entry, alone, and changes that line. | The entry does not ask for the owner's yes, does not say how soon the new entry may follow, and does not say when a kind that says BET must stop saying it. | The new entry names a second test on new cards, with its day, and a stop: back to PRACTICE ONLY if that test does not pass. |
| Fail | "Anything else: did not pass." "Everything else. The amount is out of a made-up $100 and real money reads $0." (2026-12-31-kpm159-bet-card-rule) | None by themselves: the card keeps 'not proven yet' and PRACTICE ONLY. | None: $0 of real money, the same made-up amounts. | None. | Nobody has to act. | The entry does not say whether cards of a kind that did not pass go on being shown, nor that 'not proven yet' should then read otherwise. | Cards stay, at $0. 'Not proven yet' becomes 'did not pass its test on <day>' on that part's cards. The owner chooses whether to take the kind off the page. |
| Too few | "Fewer: too few to tell." | None by themselves: the card keeps 'not proven yet' and PRACTICE ONLY. | None: $0 of real money, the same made-up amounts. | None. | Nobody has to act. | The entry does not say whether counting goes on. Cards after its last day belong to no test. | A new entry before that last day, for cards first shown after it, with a day by which the count can be reached. The old cards are never added to the new ones. |
| Void | "A change of the range, hours, caps, unit, bar or day is a new version with a new entry." "If a frozen part of the test was changed after it, that test is VOID." (2026-12-29-algo20-open-test-contracts-rule) | None by themselves: the card keeps 'not proven yet' and PRACTICE ONLY. | None: $0 of real money, the same made-up amounts. | None. | The builder who finds it writes it into that round's audit. | The entry does not say what the page tells a visitor, nor whether cards go on being shown. | The kind goes on as PRACTICE ONLY under a new entry with a new day, which counts only cards first shown after it. The line on the page says that the test was spoiled and why. |

**Bookmakers' odds** (`2026-12-31-card2-line-cards-forward`)

| Answer | The entry says | Words | Amount | Switches | Who | The entry is silent on | Proposal, not decided |
|---|---|---|---|---|---|---|---|
| Pass | "BET needs a pass of its part here and a new entry." "It is no promise and no advice." "has passed and a new entry has put that pass on the list." (2026-12-31-kpm159-bet-card-rule) | After the new entry, new cards of that ONE part say BET in place of PRACTICE ONLY, and 'How much' says that this kind made money in its test and can still lose. A pass over 20 cents opens no long shot, and the other way round. | From the visitor's own budget, typed on their device, by the rule that stands: a quarter of the Kelly amount from the near end; at most 5% a bet (1% a long shot), 5% an event, 15% a day, and their own loss limit. No budget typed: no amount. | One line in PASSED (kpm157/kinds.ts) with the entry's name and day. No route or key can do it. | The owner says yes; then a builder registers the entry, alone, and changes that line. | The entry does not ask for the owner's yes, does not say how soon the new entry may follow, and does not say when a kind that says BET must stop saying it. | The new entry names a second test on new cards, with its day, and a stop: back to PRACTICE ONLY if that test does not pass. |
| Fail | "Anything else: did not pass." "Everything else. The amount is out of a made-up $100 and real money reads $0." (2026-12-31-kpm159-bet-card-rule) | None by themselves: the card keeps 'not proven yet' and PRACTICE ONLY. | None: $0 of real money, the same made-up amounts. | None. | Nobody has to act. | The entry does not say whether cards of a kind that did not pass go on being shown, nor that 'not proven yet' should then read otherwise. | Cards stay, at $0. 'Not proven yet' becomes 'did not pass its test on <day>' on that part's cards. The owner chooses whether to take the kind off the page. |
| Too few | "Fewer: too few to tell." | None by themselves: the card keeps 'not proven yet' and PRACTICE ONLY. | None: $0 of real money, the same made-up amounts. | None. | Nobody has to act. | The entry does not say whether counting goes on. Cards after its last day belong to no test. | A new entry before that last day, for cards first shown after it, with a day by which the count can be reached. The old cards are never added to the new ones. |
| Void | "A change of the range, ages, leagues, caps, unit, bar or day is a new version with a new entry." "If a frozen part of the test was changed after it, that test is VOID." (2026-12-29-algo20-open-test-contracts-rule) | None by themselves: the card keeps 'not proven yet' and PRACTICE ONLY. | None: $0 of real money, the same made-up amounts. | None. | The builder who finds it writes it into that round's audit. | The entry does not say what the page tells a visitor, nor whether cards go on being shown. | The kind goes on as PRACTICE ONLY under a new entry with a new day, which counts only cards first shown after it. The line on the page says that the test was spoiled and why. |

**Baseball (MLB)** (`2026-12-31-card10-mlb-before-start-forward`)

| Answer | The entry says | Words | Amount | Switches | Who | The entry is silent on | Proposal, not decided |
|---|---|---|---|---|---|---|---|
| Pass | "'Better than a plain share, and honest' only." | None by itself. After a new entry, practice cards of a bet type that also passed on past seasons. They say PRACTICE ONLY. | None. A pass names no amount. | None. | The owner, then a builder with a new entry (2026-12-31-card10-mlb-cards-rule). Winning by two runs or more may be opened that way before this day, since it passed on past seasons. | - | - |
| Fail | "Anything else: did not pass." | None: baseball stays without a card. | None: this kind has no amount. | None. | Nobody has to act. | The entry does not say what follows. | Nothing changes; the answer stands on the Tests page. |
| Too few | "Fewer: too few to tell." | None: baseball stays without a card. | None: this kind has no amount. | None. | Nobody has to act. | The entry does not say whether counting goes on. | A new entry for new rows only, or an end: decided when the count is known. |
| Void | "A change of the model, a question, a bar, a day or a limit is a new version with a new entry; this record then ends as it stands." "If a frozen part of the test was changed after it, that test is VOID." (2026-12-29-algo20-open-test-contracts-rule) | None: baseball stays without a card. | None: this kind has no amount. | None. | Nobody has to act. | The entry does not say what the page tells a visitor. | A new entry for new rows only. The Tests page says that this one was spoiled and why. |

**Football (NFL)** (`2026-12-31-card8-nfl-before-start-forward`)

| Answer | The entry says | Words | Amount | Switches | Who | The entry is silent on | Proposal, not decided |
|---|---|---|---|---|---|---|---|
| Pass | "'Better than a plain share, and honest' only." | After that new entry, practice cards of that one bet type. They say PRACTICE ONLY: this test is about our chance, not about money. | None. A pass names no amount. | None. | The owner, then a builder with a new entry that names the range, the switch and the money test with its day (2026-12-31-card8-nfl-cards-rule). | - | - |
| Fail | "Anything else: did not pass." | None: football stays without a card. | None: this kind has no amount. | None. | Nobody has to act. | The entry does not say what follows. | Nothing changes; the answer stands on the Tests page. |
| Too few | "Fewer: too few to tell." | None: football stays without a card. | None: this kind has no amount. | None. | Nobody has to act. | The entry does not say whether counting goes on. | A new entry for new rows only, or an end: decided when the count is known. |
| Void | "A change of the model, a question, a bar, a day or a limit is a new version with a new entry; this record then ends as it stands." "If a frozen part of the test was changed after it, that test is VOID." (2026-12-29-algo20-open-test-contracts-rule) | None: football stays without a card. | None: this kind has no amount. | None. | Nobody has to act. | The entry does not say what the page tells a visitor. | A new entry for new rows only. The Tests page says that this one was spoiled and why. |

## 4. The page

"When will we know?" stands under the cards, behind its own switch, OFF. One line a kind in order of the day: the day, how many are needed, the largest count, and whether the pace is enough. Two folds: what happens on the day, and bets without a card. The kinds' own cards are not touched: with the switch off the page is the same to the letter, and with it on only this part is added (tested).
Only counts of rows reach the words. A test turns every stored ending, final score and later price round and gets the same table and the same words.
The cards step counts at most every three hours and keeps one small value. A page load reads two kept values and counts nothing.

## 5. Reading test

The readers are AI readers, not people: two, one after the other, on the text alone with made-up counts.
- **First:** Hockey, 1 July 2027 at the earliest, and all steps to BET right. Said that nothing tells of winning or losing, but that "not enough" could be taken for "doing badly", and could not tell what follows after too few bets. Changed: "too few on its day to tell anything", "we cannot tell if it is good or bad", what a later answer would need, and "each tested alone".
- **Second:** all seven questions right. "Is any test winning or losing?" "No." Still unclear: "the fullest count" (changed after that reader to "the one with the largest count has 4 games so far"; not read again), which four hockey types there are, and what "BUYs on the boards" and "questions" are.

## 6. Routes, in order

In the database window (first ten minutes of a half hour).
1. `/api/jobs?mode=card-when`: `on: false`; `table` with 24 rows; `lookHere` names Weather (off) and Baseball (off), Hockey (off) while algo29's show switch is off, and any kind whose cards were never switched on. `page` is what a visitor would read.
2. If hockey says off: `algo29-status`, then `algo29-on&what=show` as already planned.
3. `/api/jobs?mode=card-when-on`: counts at once; `countedForThePage` has a time. Look at the Kalshi page under the cards. `card-when-off` takes it away.
4. After the next cards runs: `card-when` again; `countedForThePage` moves about every three hours.
5. A week after the first card of a kind its pace changes from `early` to `enough` or `short`.

## 7. Not verified

- The real counts and switch states: this Mac does not open the site.
- Nobody has seen the part in a browser or on a phone.
- The guesses of cards a day are card15's. Once a month of counts is there, `enough.mjs` should be run on them.
- After a kind's day some old lines on its cards go stale ("How they ended is counted once, on ...", "not proven yet"). They were left alone, since cards may not change in this round. It needs a round before 1 July 2027.
- The page says "None is planned yet" about a new test. If one is entered, that sentence in `card42/words.ts` must change.

## 8. For the next bets round

1. **Before 15 June 2027, better soon:** the owner's choice on a second hockey test for cards after that day; register it first and alone.
2. The words of a card after its test: did not pass, too few, spoiled (section 3, proposals), ready before 1 July 2027, each behind a switch.
3. After a month of counts: run `enough.mjs` on the real pace and list the kinds again.
4. Name the bet types inside a kind in the fold, if a browser look shows there is room.

## 9. Only the owner can decide

1. Weather long shots: cards on or off? Off means no answer in January 2028.
2. A second hockey test for the seasons after June 2027: yes or no?
3. Cards of a kind that did not pass: keep showing them at $0, or take them off the page?

## Changelog lines

- feature: Under the bet cards you can now see on which day we check each kind of card, how many bets we have counted, and how many we need. It does not say if the bets win or lose. (Only once the switch is on.)
- feature: You can read what happens on that day. A pass changes no card by itself, and real money stays at $0 until the owner allows it. (Only once the switch is on.)
- data: We worked out which kinds of card may have too few bets on their day. Hockey is one: its first check, on July 1, 2027, will most likely be too early.
