# kpm round 178: politics prices by name, and a called-off bet told in more places (2026-12-31)

Items 1 and 2 sit behind the switch `kpm178-politics-by-name`, OFF. Item 4 sits behind kpm177's switch `kpm177-whole-rules`, OFF, except one line about a cut rule text, which shows at once. No migration. Register: `2026-12-31-kpm178-politics-prices-by-name`, a count, entered alone before the code. Nothing here has run live.

## 1. First: what is not as the brief hoped

1. **A politics list kept for two hours changes the daily record.** In 32 days of stored rows, 75 of 199 politics contracts were first seen later in the day than the day's first run, on 26 days. 54 to 58 of them would have been written later, or never. So the record keeps its way, a walk of six pages, and only page loads change.
2. **The saving is therefore small:** about 80 to 110 requests a day of some 7,100. About 25 a day if page loads fall to 20 walks a day. A page load may only go its own way in about 12 of each 30 minutes.
3. **It does not freshen the old Kalshi prices on Best bets.** All 20 that were over 45 minutes old in the copy of 14:31 UTC wait for kpm173's requests by name, and that switch was still off. Switching it on is the remedy.

## 2. Requests to Kalshi a day

Before: the health answer of 2026-12-31 08:40 UTC, 24 hours (round 175's counts). After: worked out from the code, not measured.

| Caller | Before | After, switch on | Why |
|---|---|---|---|
| Politics, page loads | 405 (about 67 walks of 6) | about 295 to 325 | about 27 walks become 2 or 3 requests each |
| Politics, half-hourly run | about 309 (about 51 walks) | about 309 | unchanged on purpose: it feeds the record |
| Everything else | about 6,385 | about 6,385 | not touched |
| **All** | **7,099** | **about 6,990 to 7,020** | |

Item 2 (only Polymarket fails) saves only during such a failure, so it is not in the table. On a made-up morning with 80 minutes without Polymarket: 102 requests before, 57 after. Two ordinary made-up mornings: 120 before, 90 after, 6 of them by name. In every one of these, with refusals too, no half hour asked more.

## 3. How it works with the switch on

- After a whole walk the site keeps the names of the contracts of the shown and paired questions.
- A page load that is due for new prices asks for those names (at most 4 requests, never more than the walk took). This only happens from the moment the record has read in this half hour (or minute 18) to minute 20. An answer lives ten minutes, so none of these can reach the next record. They are also kept under a key of their own, which the record never reads.
- If a request by name fails, the read ends there. No walk follows. The pause after a refusal is as before.
- If a contract does not come back, its question is left out once and the next read walks the list.
- While only Polymarket fails, Kalshi's whole part stands in for up to five minutes, with its own read time shown.

Storage: four small rows, each written over in place: the list (under 20,000 letters in the test), the page's own answer (about the size of the present one), a time, and counts for nine days. Switching off deletes the first three.

## 4. Called off: where it is told now

- **Boards:** an opened BUY that is two bets, on two sites or on one, says what both stored rules hold on a move or a call-off.
- **Best bets:** a set of bets on one site says it too. A row of a set does not hold its listings' names. For Kalshi the question is known from its address, so the rule of ONE of its bets is told, and the line says so. For Polymarket the line says that we have not looked up their rules. A set across the two sites, where both listings are known, gets both rules.
- **"Rules as listed"** says when the text stops at 1,500 letters. The text itself is unchanged. Not behind a switch.

No BUY, order, amount or count changes (tests). The line often says "We hold no rule": the store does not hold every listing. Not covered: the list of outcomes inside an opened event.

## 5. Checks

Tests: 16 new (names 4, page 8, pairs 4). They play the same hours twice, off and on, and hold that the record gets the same answers letter for letter, that no half hour asks more, and that no page shows an older price. Two mutations of the time limits were each caught. All also pass with the clock 120 days ahead.

Not verified: anything live; the real number of names behind the shown questions; the real share of page loads in the quiet minutes; how often a stored rule is found for the new lines.

## 6. What to do after the deploy

1. `/api/jobs?mode=politics-by-name`: switch off, nothing stored.
2. `/api/jobs?mode=politics-by-name-on`.
3. Half an hour later, the first route again: `lastWalk` with 6 pages and 12 or more questions, `requestsByName` 1 to 4 (null means too many names, so pages keep walking), `recordReadMinutesAgo` under 40.
4. After one whole UTC day: `pageReadsByDay` beside `/api/jobs?mode=own-checks`. If `byNameFailed` is more than one in five of the reads by name: `/api/jobs?mode=politics-by-name-off`.

All of these work only in the database window and ask no exchange.

## Changelog lines

- fix: The Politics page now asks Kalshi for less, and its prices are as fresh as before. (Only once kpm178's switch is on.)
- fix: When Polymarket does not answer, the Politics page keeps the Kalshi prices it just read for a few minutes. (Only once kpm178's switch is on.)
- fix: On the bet boards, a BUY that is two bets now says what the rules hold if the event is called off. (Only once kpm177's switch is on.)
- fix: On Best bets, a set of bets on one site now says that a called-off event can pay back less than you paid. (Only once kpm177's switch is on.)
- fix: "Rules as listed" now tells you when the text shown is cut short.
