# sent7: what professionals say, beside the thing it is about

Seventh sentiment round. Registered first and alone as `2027-01-01-sent7-what-professionals-say`. Nothing here feeds a BUY, a lean or a score, and no price after a piece is read.

## In short

- **We already held it and showed it nowhere.** Since 31 December the site keeps the titles of speeches and articles from central banks (201 on 1 January). With this version they can be shown: one line a currency or market, with how many, how old, from whom, and the price move before.
- **No tone is shown.** On 200 titles labelled before the rules ran, our word rules gave a tone to 3. What a piece is on was told right 132 times in 200. Both failed the bar set beforehand, so the page shows the titles themselves.
- **One new reading:** how managers in the euro area say business is going, from Eurostat, which the site already reads.
- Both are behind switches, off. No migration, no new table.

## Free commentary: what is read, what could be, what may not

Drawn from `sources.json`, no new request. "Terms" is the day the publisher's page was read; a dash means none was found or read.

| Source | Subjects | Pieces | Delay | History | Terms | State |
|---|---|---|---|---|---|---|
| Speeches, Bank for International Settlements | currencies, rates | 50 in the feed | 1 to 21 days | 50 | 12-30: free, non-commercial, with credit | read; shown by this round |
| Speeches, Federal Reserve Board | dollar, rates | 15 in the feed | same day | 15 | 12-30: public domain | read; shown by this round |
| Liberty Street Economics, New York Fed | economy, banks | 10 to 12 a month | none | 100 in the feed | 12-30: use and automated reading allowed | read; shown by this round |
| FEDS Notes, Federal Reserve Board | economy, rates | 15 in the feed | same day | 15 | 12-30: public domain | read; shown by this round |
| European Central Bank, blog and press feed | euro, rates | 15 blog posts; 7 of 15 press items are speeches or interviews | same day | short | 12-30: free when quoted exactly with its name | read; shown by this round |
| Five outlets and companies' own words | stocks, coins | see `sources.json` | hours | since November | earlier rounds | read; used elsewhere on the site |
| Chicago Fed | economy | monthly | same day | long | 12-30: publishing needs leave | never tried |
| Bitcoin Optech | Bitcoin | one a week | same day | since 2018 | 12-30: free licence | not worth it: technical, no view of price |
| Action Forex, investingLive, Abnormal Returns, farmdoc, Econbrowser, Wolf Street, MishTalk, A Wealth of Common Sense, Damodaran, San Francisco Fed blog | currencies, crops, stocks, economy | mostly not counted; farmdoc one a working day | same day | long | none found | held: the owner would have to ask |
| ING Think, MarketPulse, Substack, World Gold Council, sentix | currencies, gold, everything | not counted | same day | long | bar this use | not allowed |
| Ritholtz, Marginal Revolution, Naked Capitalism, Seeking Alpha, NFIB, ifo, IEA | stocks, economy, oil | not counted | same day | long | refused our reader, or on the refused list | never asked again |
| Funds' letters to investors | stocks | none on the list | | | none read | not tried |

**No outside commentator on single stocks, coins or gold is both free and allowed.** That is why the lines are about currencies.

## What we hold (1 January 2027)

The live check gave 201 titles, the newest from 31 December. The counts below were made on this Mac from the same feeds (195 titles and 7 pieces of the ECB's press feed), because the live check does not yet count by subject.

| Subject | Last 30 days | Last 7 | Newest |
|---|---|---|---|
| The US dollar | 22 | 2 | 31 December |
| The euro | 25 | 2 | 31 December |
| The Canadian dollar | 2 | 0 | 17 December |
| The yen, pound, franc, Australian dollar | 1 each | 0 | 10 to 16 December |
| US stocks (named in the title) | 1 | 0 | 23 December |
| Gold, silver, copper, oil, gas, crops, coins | 0 | 0 | |
| Banks of other countries, one count only | 20 | | |

73 pieces in 30 days after 5 doubles. The same bank with the same title within 45 days counts once, on the earliest day. A subject with nothing said has no line.

## The one judging

200 titles, labelled by an AI reader following a written guide, not by a person. The labels' seal (`round7-seal.txt`) was committed before the rules ran. A second AI reader agreed on what a piece is on in 169 of 200 and on tone in 177.

| | Right | Of | Low end of the 90% range |
|---|---|---|---|
| Interest rates | 13 | 15 | 67%, too few cases |
| The economy | 47 | 64 | 64% |
| Banks | 44 | 58 | 66% |
| Money | 6 | 7 | too few cases |
| Something else | 22 | 56 | |
| Tone, all sources together | 2 | 3 | too few cases |

By source the lot held: Liberty Street 85, Federal Reserve Board speeches 48, Bank for International Settlements 30, ECB blog 15, FEDS Notes 15, ECB press 7. Tone failed in every one. No second try was made.

The failed rules are kept in `src/lib/sent7/words.server.ts` for the record; no page uses them. They were moved there unchanged after the judging, because one pattern would have stopped older iPhones from loading the page.

## What we expected, and what came

| Expected | Came |
|---|---|
| about 100 pieces held, two thirds from the BIS | 201; about a quarter from the BIS, half from the New York Fed's economists |
| fewer than 10 in the last 7 days | 4 for currencies with a line |
| half about the dollar and the euro | 47 of 73 |
| 1 to 5 each for the smaller currencies | 1 or 2 |
| no title names US stocks | 1 in 30 days |
| fewer than 1 in 6 cautious, 1 in 10 hopeful | 31 and 10 of 200 |
| the rules find a tone in fewer than 1 in 8 | 3 of 200 |
| topic passes for rates and money | no: too few cases |
| fewer than 1 in 10 doubles | 17 of 402 |
| Eurostat carries the Commission's surveys, monthly, adjusted for the season, since the 1980s or 1990s | yes, monthly and adjusted; the start was not checked, we asked for 150 months |

## Managers in the euro area

- Table `ei_bssi_m_r2` of Eurostat, industry and services, one request a day, about 14 kB an answer. Terms: "CC BY 4.0", free with credit (read 31 December). Robots file open.
- Read with sent5's survey rule, unchanged: the place among the past 120 months, top and bottom tenth are "more" and "less" hopeful, no line once the month began more than 75 days ago. November's reading therefore stands until about 15 January.
- The line gives the euro's move before and says that we have not counted how much of the answer follows prices.

## Two fresh readers

Two AI readers saw the words with made-up figures. Neither read a call to buy or sell. Both said that a price move beside a speech invites linking the two; the page says at the top that this is untested. Words they had to read twice were changed; the changed words were not read again by a third.

## Room

Nothing new is kept but one row of about 6 kB, written over each day: 0 MB a month. The titles already kept grow by at most about 1 MB a month, up to 20,000 rows, as said in round 3.

## Routes, in order

The reads answer only in minutes :00 to :09 and :30 to :39 UTC.

1. `mode=said-check` (reads the store only). Expect `held` with five sources and about 201 rows, `pieces30` near 70, lines for the dollar, euro, yen, pound, franc, the Canadian and Australian dollars and perhaps US stocks, each with `price: true`.
2. `mode=said-dry`: the lines as a page would show them.
3. `mode=said-lines-on`. The Sentiment tab shows the lines; a currency's, commodity's or coin's own page shows its line when it has one. Back: `mode=said-lines-off`.
4. `mode=managers-survey-dry&dry=1`, once. Expect `ok: true`, two sectors, up to 150 months each, last 2026-11 or 2026-12. `refused`: stop, do not run it again.
5. `mode=managers-survey-on`. Two more lines after the next "managers survey" step. Back: `mode=managers-survey-off`.

## Left out as low value

- A line on single stocks' pages: one title in 202 named a listed company.
- A second try at tone or topic: titles say too little, and the texts are not kept.
- Consumer, retail and building surveys of the same table: industry and services say most about the euro's economy.

## Not verified

- The new pages were not opened in a browser, and no live line was seen.
- The values of the managers' answers were not looked at.
- The live count by subject waits for `mode=said-check`.

## Changelog lines

- feature: The Sentiment tab can now show what central banks said about each currency in the last 30 days: how many speeches and articles, how old, from whom, with links, and how the price moved before. You no longer have to search each bank's site.
- data: We can now read each month how factory and service managers in the euro area say business is going, and whether that is unusual for the past ten years.
