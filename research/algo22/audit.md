# algo22: judges for tests read at a count, and a Weather card ready for a "yes" (2026-12-29)

Not advice. No shown chance, BUY, date, bar or verdict changes. No result of an open test was read, and no count was read live.

## The answer

| Item | What is true now |
|---|---|
| Six tests | Each has a judge on the one looks route. Each reads once and keeps its answer. **All are off.** |
| Weather card | It can change on the day one of two forecast tests passes. **Off, and it needs the owner's yes**: both entries say the owner is asked first. |
| SEC filings test | Nothing to build. algo21 already put the line on the Tests list: what was read, and the step not followed. |

## 1. The six judges

Which rows each reads is in its own register entry, `2026-12-29-algo22-...-rows`, committed alone before the code.

| Test | Read at | Last day | Expected, written first |
|---|---|---|---|
| 2026-12-01-cheap-yes-forward | 300 settled bets, each exchange apart | none named | both NOT USABLE |
| 2026-12-02-live-scorecard-tier-test | 1,500 events, 300 of them thin | 2027-06-30 | DID NOT PASS |
| 2026-12-14-catalysts5-calendar-forward | 1,000 graded events | 2027-12-31 | earnings figure DID NOT PASS; top fifth PASSES |
| 2026-12-13-catalysts4-explode-next-forward | 400 graded reports, 80 in the top fifth | 2027-09-30 | DID NOT PASS |
| 2026-12-07-props-usage-matchup-forward | 400 graded props | 2027 week 8 (2027-11-03) | NO EDGE |
| 2026-12-07-nfl-role-news-forward | 150 graded coach statements | 2027 week 8 (2027-11-03) | TOO FEW TO TELL |

### Two entries that may not be decidable as written

- **Thin quotes.** The entry says "stratum-weighted" and never says which weights. The three usual ones are worked out. One word from all three is the verdict. If they differ, the test stays open with that reason.
- **Role news, part (a).** Its check on chance moves each statement to another stored game of the player. The site keeps only his last six games of the current season. If fewer than 40 statements can be moved, no word is given. No other check is put in its place.

### Faults found on the way

- The site's count of graded calendar and explode-next events took in rows closed without an answer, so it ran ahead. Both days will move later than the calendar says today.
- The calendar's running share of 25% moves used 0.223 (the log of 1.25); the history figure beside it uses 0.25. Both now use 0.25.
- The cheap "yes" line on the bets pages went on past 300 and could change its word from day to day. Past 300 it now shows no figure until the one reading, then that answer.

### Known before the reading

- The bets pages have shown a running cheap "yes" average since December, as the entry allows. The builder did not open them.
- The first 300 to settle are short bets from early December. The same average on the first 300 by scheduled close is printed beside the verdict and changes nothing.

## 2. The Weather card

- Tests: 2026-12-26-bp5-weather-nbm-centre-forward (2027-03-15) and 2026-12-28-algo6-weather-joint-forward (first look 2027-03-31).
- Three things must hold: the card's own switch is on, the look was kept with its bars met, and the Tests list says passed. The last one carries the correction across all tests, which a kept look cannot.
- The passed forecast shows on days not yet begun, as in its test. Where it is silent, our own chance stays.
- **The board's own chance is untouched.** The ledger writes it, and every open Weather test is measured against it.
- If both pass, the one read first stays: they were never tested against each other.
- The card never says buy. The after-fee test's own entry says a pass "opens nothing by itself".

## 3. What to switch on, and when

First `mode=looks&dry=1&id=<entry>` (counts only, works while off), then `mode=algo21-on&id=<entry>`, then `mode=looks&id=<entry>`, saved, then `scripts/algo7-look.mjs`.
**Switching on is the decision to read:** from then on the nightly job reads a test by itself once it is due.

1. After the deploy: cheap "yes" and thin quotes. The live list had both at their count on 12-29. The stricter rows may put thin quotes a little short.
2. When the dry read says 1,000: the calendar. Later than 12-30.
3. When the dry read says 400 and 80: explode next. Later than 2027-01-11.
4. Props and role news: any time; nothing is read before their counts.
5. `card:<entry>`: only after that test has passed and the owner has said yes.

## 4. After the deploy

- `mode=looks&dry=1` lists the six, each off, none "could not be read".
- The bets pages' cheap "yes" line shows no figure once 300 have settled.
- Weather looks as before.

## 5. Not verified

- No judge has run on the live database: speed and real row shapes are unseen.
- The Weather change was walked through the card's own functions, not in a browser.
- The scorecard's descriptive table by days to close is not built.

## Changelog lines

- model: Six of our tests that end at a set number of results now have a judge ready. Each reads its results once and keeps the answer, so a verdict can no longer drift as more results come in.
- fix: The running test of cheap "yes" bets kept averaging after its 300 bets were in. It now stops there and waits for one reading.
- fix: The Catalysts calendar's running share of 25% moves now counts a move the same way as the history figure beside it.
