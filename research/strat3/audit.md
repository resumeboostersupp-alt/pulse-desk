# strat3: currencies. The line with interest in it did not hold, so no strategy was asked

2026-12-30. Register entry: 2026-12-30-strat3-currency-line-check (did not pass).

## Short answer

We worked out what holding a currency earned: the change in price plus the gap between the two central banks' rates. It follows the real dollar fund UUP very closely by month. But two of the bars set beforehand were missed, and the rule was to stop then. **No question was registered, no strategy was scored, no live record is drafted, no switch exists.** The years for the three questions are unused.

## 1. The check

6,993 published days, 1999-01-04 to 2026-11-20. Rules and bars: line-rules.md, committed with the entry before any line was worked out. Two programs written apart differ on no day and no figure. Run once: line-check.json.

| Point | Result | Bar | |
| --- | --- | --- | --- |
| 1. UUP by month, 235 months | correlation 0.99, slope 1.00 | 0.95; 0.85 to 1.15 | held |
| 2. UUP's yearly gap | -0.53 points | within 0.75 | held |
| 3. The interest alone, 18 years | correlation 0.94, slope 1.28; off by 0.80 points | 0.80; 0.70 to 1.30; at most 0.71 | **missed** on the last |
| 4. The dollar index, 333 months | 0.99, gap 0.00 | 0.97; 0.25 | held |
| 5. Yahoo's prices, seven pairs | six between 0.97 and 0.98, yen 0.959 | 0.97 | **missed** for the yen |
| 6. Policy rates against market rates, 1999 to 2006 | within 0.14 points | 0.75 | held |

## 2. Why, looked at afterwards

why.json. It moves no bar and no verdict.

- **The interest.** UUP earned about 0.6 points a year less than the policy rates say, in 16 of 18 years, most in 2010 to 2012, 2015 and 2022. The hour of the price is not the reason (the same with the index's own close). Market rates in place of policy rates make it worse. What is left is what the fund pays to trade, its older fee, or what dollar futures really paid. We do not know which.
- **The yen.** The fault is in the second record, not in the line. Since about 2010 Yahoo's daily "close" of a currency pair is mostly the price at the **start** of that day:

| Years | Close the same as its own open | In step with the Fed's noon rate of the same day | of the day before |
| --- | --- | --- | --- |
| 2007 to 2009 | 6 in 100 | 0.69 | -0.05 |
| 2010 to 2012 | 60 | 0.33 | 0.61 |
| 2013 to 2016 | 74 | 0.22 | 0.78 |
| 2017 to 2020 | 76 | 0.24 | 0.76 |
| 2021 to 2023 | 89 | 0.17 | 0.82 |
| 2024 to 2026 | 89 | 0.24 | 0.73 |

  Read as the end of the weekday before, the yen agrees at 0.99 from 2010 on. On 2011-10-31 the bar opens at 75.75, trades up to 79.52, and "closes" at 75.74.

## 3. What that clock means elsewhere

Seen in the project's kept charts (saved 2026-12-02), not on the live site.

- The closes bench (research/strat1/closes-rules.md) takes a currency's close as known at the end of its London day. For most days since 2010 it is a price of the day's start. A rule that reads only such closes and trades at the next one is not helped by this: it reads old news and trades later. **A call seen during a day would be given a price from before it was seen.** No currency strategy has been priced that way on the bench yet; the bench's own check used calls drawn by lot.
- Any test that sets a currency's day beside a stock's or a coin's day compares different hours.
- To do, by whoever owns them: date these closes to the end of the weekday before, or use the Fed's noon rates; and look at how the site's own stored closes and live currency grading are stamped. No code of theirs was changed here.

## 4. A second clock, mended

src22's rule said a week of futures positions older than September 2022 counts as known seven days after its date. The CFTC published late in two shutdowns that lie before its own time stamps: the first late report of 2013 came on October 25 and the timetable was back by November 8; after 2018-12-21 the next up-to-date report came on 2019-03-08. `knownFrom` now gives those weeks a later moment. Nothing had read it yet. The dates come from the CFTC's announcements as a search engine showed them, not from its pages: its robots file limits automated use.
The weeks since then carry their own stamps, and those show the same: up to seven weeks late in autumn 2025, over three weeks late in February 2023.

## 5. Power, dates and costs

Not worked out: the round stopped before that step. The questions stay as a draft in batch-rules.md, marked not registered and not run. The two programs for the decisions exist outside the repository. The decisions were counted by the second writer (332 months for the dollar question, 192 calm months for carry, 323 calls on 156 month ends for the crowd); no gain of any was worked out.

## 6. For a visitor

- A currency page now says, inside "What people try on currencies, and what we found", what the gap between the two rates pays or costs someone who holds the pair for a year, from the rates the site keeps, each with its date. On dollar pairs it adds what the real fund earned less.
- Two lines on the Currencies tab said the rate gap had not been tested here. It had (2026-12-08-sig-17-fx-carry, did not pass). Both now say so.
- Treasury futures pages (ZT, ZF, ZN, TN, ZB, UB) carry the bond block that strat2 left out.

## 7. If the line is to be mended

That needs a new entry with bars of its own, and the honest position that this one failed. What would help: prices with one known hour (the Fed's alone, no second Yahoo check), a cost of about 0.6 points a year on the interest in every line, stated as measured here and not explained, and a fund for the Australian dollar. Before spending a round on it, count the power: about 330 months at a currency basket's swing may not see 4 points a year.

## Errors made on the way

- The yen's bar was set without working out what the hours between two price records do to a month's correlation.
- The first request for older policy rates (BIS) met a page saying the service was not running. It was not asked again; the stored file starts in 1998, so nothing before 1999 was used.

## Not verified

- UUP's fee (0.75 points a year) is from memory.
- The new sentence was tested as words, not looked at on a running site.
- Whether Yahoo's live closes, and what the site stores from them, have the same clock.

## Changelog lines

- feature: Currency pages now say in one plain sentence what the gap between the two countries' interest rates pays or costs someone who holds the pair for a year, with the date of each rate. On dollar pairs it adds that a real dollar fund earned about 0.6 points a year less than such rates say.
- feature: Pages of Treasury futures now show which bond strategies we tested, what came of each, and what a rise in yields takes off a bond.
- fix: The Currencies tab said buying the currencies that pay more had not been tested here. It was tested on 1999 to 2025 and did not pass, and the page now says so.
- fix: Weekly futures positions from the government shutdowns of 2013 and 2018 to 2019 now count as known only once they were published. No test had used them yet.
- data: We checked a way to work out what holding a currency earns, interest included, against a real dollar fund. It missed two of the marks we had set, so we tried no currency strategy on it.
