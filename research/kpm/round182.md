# kpm round 182: why most Kalshi prices are hours old, and the count of stored rules in parts (2026-12-31)

No migration, no new switch, no new register entry. No registered reading, record, BUY, order or amount changes. Nothing here has run live.

## 1. Why the prices got older between 18:01 and 21:01 UTC

**Four half hours passed without a read of Kalshi's list.** Each one makes every stored price of the list thirty minutes older. From the public logs of the half-hourly runs:

| Half hour (UTC) | What happened |
|---|---|
| 17:30 | Kalshi refused at about 17:38:15, during the run itself. None of our own checks was running. |
| 18:00 | The 15-minute pause after that refusal was still on when the run came. |
| 18:30 | Kalshi refused again at about 18:38:20. The accuracy check had begun to open its 54 pages at 18:37:39. |
| 19:30 | No run began: neither our clock nor GitHub started one between 19:12 and 19:58. |

| | Half are read within | Nine in ten within |
|---|---|---|
| 18:01 | 141 min | 202 min |
| 21:01 | 262 min | 292 min |
| 21:01, less the four lost half hours (120 min) | 142 min | 172 min |

- It is not the evening, not a longer list, and not kpm178's reads by name (they change page loads only).
- **About 140 minutes is the ordinary level.** One run reads 13 to 22 pages in its ten seconds, and it takes about six runs to go once through the list. Fresher prices for the whole list would need more requests, which is not allowed. The main list stayed at 22 minutes because it is read by name.

## 2. What was changed for it

1. **The accuracy check no longer runs twice for one hour.** GitHub starts its timetable up to hours late, after our clock has begun the same hour's check. This happened at 18:37 and 20:42 on 31 December, 18:23 and 20:26 on the 30th, and on earlier days. Such a late start now ends before it opens a page. A start on time, one by hand, or one without another check since its due time runs as before. If the earlier runs cannot be read, it runs. The workflow gains the right to read runs (`actions: read`), nothing more.
2. **`mode=price-ages`** shows it at once next time: the prices by the half hour they were read in, how much of the age is lost half hours and by what cause, pages a run, and the day's refusals with who asked. Counts from stored rows; nobody is asked.

What this cannot promise: the refusal of 17:38 came with none of our checks running, so fewer checks will not end all refusals. kpm175's switch (`own-checks-on`, off) is the next step already built; its first reading is due on 1 January and is left alone. The lost 19:30 start is a matter of the clock's two chains, not of Kalshi.

## 3. Politics by name: 7 of the first 9 not answered

**By the code, almost certainly our own pause, not Kalshi.** After the refusal of 18:38 nothing is sent for 15 minutes. The quiet minutes in which a page may read by name fell inside that pause. A partial answer is kept for one minute only, so each page load a minute apart tried again, sent nothing, and was counted as failed. The two accuracy checks opened pages at 18:37 to 18:51. The stored count could not prove it: `byNameFailed` held four causes in one number.

Added: `failedWhy` beside `byNameFailed`, a day: our own pause (nothing sent), our own line full (nothing sent), Kalshi refused, Kalshi gave an error, no answer in time, other. A test plays that hour: one refusal, then page loads that send nothing. `byNameFailed` and its registered limit (over one in five: switch off) are unchanged. Failures in our own pause count towards that limit although they ask nothing; whoever reads it should see `failedWhy` first. Counts from before this release have no reasons.

## 4. The count of stored rules (`mode=whole-rules`)

- **Before:** one statement read both whole tables with five word searches in every rule, then a second one read the rules again for examples. No answer in 100 s.
- **What is known of the cause:** on made-up rows on a Mac the word searches cost about 0.6 s for 10,000 rules, so some 60,000 rules would take 4 to 5 s. The rest is probably the site's small database reading both tables from disk. That is not proven.
- **Now:** it reads on by the table's key in parts of 100 to 4,000 rules, begins no part after 12 s, and leaves one that is unanswered at 17 s. It keeps where it stands and says `done: false` until all is read. A finished count is given again for an hour; `fresh=1` begins anew. `-on` and `-off` count nothing, so they answer at once.
- The counts are those of the old statement in parts of any size (test). 30,000 made-up rules: 5.7 s in 10 parts, on a busy Mac.
- Stored: one row, `kpm182-whole-count`, under 20,000 letters (0.02 MB).
- No word on a card changes.

## 5. Called off: told from all the rules

- **Sets on one site (Best bets):** a kept set now keeps the listings of its legs, so the line is told from every rule we hold, Polymarket too. Where only some are held it says how many. Of a large set it tells three sentences and says how many more there are. Two sets with one title and different listings keep the old line.
- **No record or list reads the added field.** The same sets with and without it gave the same stored record, the same Best bets list and the same additions, but for the field itself (test). A second test names the only files that use it.
- **Opened event.** The list of outcomes that `eventView` gives shows prices only, no BUY, so there was nothing to add there. The place that did show such a BUY without the line is the opened event card of the decision page. It has the line now. It is added as the page is answered, never to the kept board.
- Still without it: an opened question in the question list, whose BUY does not hold its own listing.
- All of this is behind kpm177's switch, which is off.

Stored: some 20 letters a leg in rows that exist already.

## 6. Checks

A type check of the changed files is clean. New tests: ages, reasons, parts, sets, cards, and the late start on the real times of 30 and 31 December. Not verified: anything live; how long a part takes on the site's database; the share of our own pause in the seven failures.

Seen by the way: the accuracy checks of 18:37 and 18:46 on 31 December were red with 59 figures, "2027-01-01T16:00 is in the future", on the swing trades and deals pages. Not touched here.

## 7. What to do after the deploy

All in the database window; none asks an exchange.

1. `/api/jobs?mode=price-ages`: `half.withoutLossesMin` should be near 140 whatever `half.minutes` says. `lostSince` and `byCause` name the lost half hours.
2. `/api/jobs?mode=whole-rules`, again until `done` is true (each call under 20 s; perhaps up to ten calls). If `failed` names a part that took too long, ask again: the next part is half as large.
3. With that count read, `card-easy` can be decided as planned.
4. After a UTC day: `/api/jobs?mode=politics-by-name`, `failedWhy`.
5. `whole-rules-on` is a separate decision; the lines of section 5 show only then. Sets kept before the deploy have no listings until the next half-hourly run.

## Changelog lines

- fix: Our hourly accuracy check no longer runs a second time when GitHub starts it late. That leaves more room for reading Kalshi's prices.
- data: We now count which half hours passed without new Kalshi prices, and how much older that made them.
- fix: A set of bets on one site now says what all the rules we hold say about a called-off event, on Polymarket too. (Only once kpm177's switch is on.)
- fix: An opened event whose BUY is two bets now says what the rules hold if the event is called off. (Only once kpm177's switch is on.)
