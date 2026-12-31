# sent3: who says what about stocks and other assets, and why

Third of twenty rounds. Registered as `2026-12-31-sent3-who-says-what-and-why` and, for the second try, `2026-12-31-sent3-who-says-what-v2`. No price was read and nothing here feeds a BUY.

## In short

- Most stored headlines hold no opinion. About 9 in 100 carry a view of somebody outside the company; 67 only report something; 23 are about another company or subject than the one they were stored for.
- We built a reader that finds these views by word rules and set its bar beforehand: right at least 80 times in 100 on headlines kept apart, with a low end of at least 70. **It did not pass, twice.** So no page shows "What people are saying" yet, and no view is counted anywhere.
- One part did pass: when it says an analyst is speaking it was right 32 times in 36. The rule set beforehand says that alone shows nothing, so nothing is shown. It is where the next round starts.
- One free new reader is built and off: articles by the economists of the New York Fed, the Federal Reserve Board and the ECB.

## What is held

8,150 pairs of a headline and an asset (269 assets, 37 days, at most the newest 60 of one asset), 900 drawn by lot and labelled. Every figure is an estimate from the labels, each heap weighted back to its size (`round3-held.json`).

| In 100 stored headlines | Outside view | Only a fact | About something else |
|---|---|---|---|
| Stocks | 14 | 52 | 32 |
| Coins | 12 | 84 | 4 |
| Commodities, currencies, rates, indexes | 1 | 86 | 13 |

By source, outside views in 100: stock-pick sites 23, The Motley Fool 22, Benzinga 19, 24/7 Wall St. 15, Yahoo Finance 14, Decrypt 13, Zacks 12, Nasdaq.com (syndicated) 11, CoinDesk 2, PR Newswire under 1, The Block and the press-release wires none seen. Each source rests on 25 to 143 labelled headlines.

Of the 107 outside views the labels found: 72 are the writer's own opinion, 23 an analyst's, 6 a fund's or known investor's, 1 an official's, none an economist's, 5 cannot be told. 58 point up, 30 down, 15 both ways, 4 say no direction. 40 give no reason; price already high or low (18), demand (12) and product (10) lead the rest. 81 give no time span.

This is not the whole store: a page read gives at most the newest 60 of an asset. fiscal.ai and Alpaca headlines are in none of it.

## The reader

| | Version 1 | Version 2 |
|---|---|---|
| Judged on | 600 headlines kept apart | 318 new headlines |
| Outside view: right | 24 of 30 (low end 66 in 100) | 150 of 218, 69 in 100 (low end 63) |
| Analyst | 3 of 4, too few | 32 of 36 (low end 77): reached the bar |
| Writer's own opinion | 15 of 24 | 96 of 169 |
| Points up | 16 of 25 | 91 of 155 |
| Points down | 1 of 1, too few | 22 of 32 |

Every other class failed or had too few cases (`round3.json`, `round3-v2.json`). Version 1 found 24 of the 66 views in its kept-apart part. Of 100 headlines version 2 did not call a view, 6 were one.

**Labelled by an AI reader, not a person**: fresh readers that saw the guide and their batch only, not the rules. Two of them agreed on outside view or not in 87 of 90 and 27 of 31 headlines.

**Why it failed.** The commonest miss is a question such as "Can X's new product drive growth?". In the first lot the label readers called 8 such headlines a view and 4 a plain question; in the second, 10 and 33. The fault lies partly in our guide, which left that case open. A second fault: words of a view about another company in the same headline.

Against what was expected: views were as rare as expected (1 in 12 expected, 1 in 11 found); up to down was 2 to 1 as expected; the reader was expected to be right 85 in 100 and was not.

**Seal.** Rules were committed before each judging, with the SHA-256 of the labels (`round3-seal.txt`). For version 2 the seal was committed just after the labels and just before the judging. There was no third try.

## One view counted once

Built and tested (`src/lib/views/once.ts`), used by nothing yet. The same words within 72 hours are one view; a named house or person counts once per asset in seven days; an outlet speaking for itself is one voice; unnamed analysts are joined within three days when half of their words are the same; a view told again in 30 days with no new rating or target is not new.

## The new reader

`feed:voices-writing`: Liberty Street Economics (New York Fed), FEDS Notes (Federal Reserve Board), the ECB blog. Titles, links and the publisher's own time beside the time we read it, every 12 hours, in the table the speeches use. No key. Terms are in `sources.json`. It is off until its dry read. No feed was fetched while building it, so its first dry read is the first real test. A few articles a week: far under 1 MB a month, no new table.

Not added: the San Francisco Fed's mood index and the Census business outlook. Their terms were not read this round.

## Left out as low value

- Page parts, the twice-daily list and a count over the whole store: built, then taken out, because the reader did not pass. Kept as a patch outside the repository.
- A forward record: headlines are kept 180 days with the time we first saw them, so it can be worked out later.
- "X or Y, which is the better buy?": the label readers called it now a view, now a plain question.

## Changelog lines

- model: We tested a reader that finds who has an opinion on a stock or coin, and why. It was right 69 times in 100 and needed 80, so we do not show it.
- data: A new free source is built and waits to be switched on: articles by economists at the New York Fed, the Federal Reserve and the European Central Bank.
