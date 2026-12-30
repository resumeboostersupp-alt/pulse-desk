# strat1: every market and what people try there, and a bench fit for coins, currencies and commodities

2026-12-30. Register entry: 2026-12-30-strat1-closes-bench-check (passed; a check of a tool, not of a strategy). No strategy was tested in this round, so no rating changes and there is nothing new to buy.

## The short answer

- The table (map.md, map.json) covers 18 parts of the market and 188 strategies: how each is priced, who trades it, when, what it costs, what a visitor can hold, what data we hold and lack, and every test here with its verdict. All 353 strategy entries of the register have a place in it.
- The first bench for coins, currencies and commodities had faults that could turn a bad rule into a good one. It has been rewritten, with rules on one page, a second program written from that page alone, and a check whose bars were fixed first.
- The rounds are in a new order (map.md, "Which rounds should follow"). Bonds and currencies come first. Seven of the planned rounds would only repeat, or can only be answered by live records.

## What was wrong with the first bench

- It counted rows, not days. One coin's chart has 70 days missing, and a five-day hold across it would have run for eleven weeks.
- It took calls made before a name had any price and started them at its first price. That was 989 of 4,000 drawn calls on the large coins and 2,562 on the second venue's.
- It took a faulty print, or a price standing still, for a market.
- On currencies 353 of 3,828 comparable calls differed by more than a hundredth of a point, the largest by 3.6 points, mostly from missing days.
- It refused every commodity call, because no contract names are stored.
- It had no opponent, so a coin rule looked good whenever coins rose.

## The check, line by line

| Line | Bar fixed first | Result |
|---|---|---|
| Two programs agree | no difference | none on 20,000 stored calls and 18,000 made-up ones; none again on the 4,000 scored a second time |
| Yes to nothing | at most 7.5 in 100 | 1.5 to 4.8 in 100 |
| A true lead is found | no more than 8 points under what was stated | 1.5 over to 6.9 under |
| Planted mistakes | all caught | 14 of 14 kinds |
| Joined charts jump only where a contract may change | 90 of 100 | 96 of 105 |

Two things to know about these.

- The last line rests on natural gas and oil, 92 of its 96. Gold, silver and platinum alone reach 4 of 11. Their days outside fall mostly in wild weeks, when a futures price and a fund's price are taken hours apart, but we did not prove that is the cause. Metals should be tested through the funds that hold them.
- In oil and natural gas two days in three lie inside such windows, so a high share there is easier to reach than it sounds.

The bench is careful: it says yes to nothing less often than the 5 in 100 it could. A true lead of 2 points in coins over ten days, across 600 calls, is found about 65 times in 100 against other coins, and only 22 times in 100 against the coin's own usual move. Coin questions need long records.

## What the bench can honestly do with a joined commodity chart

It prices a hold only when no day of it could hold a change of contract. That leaves holds of up to about three weeks in most markets and fewer in oil and gas. Of 4,000 drawn calls, 2,328 were refused for this reason. It cannot price a twelve-month trend, the gain from the curve, or anything held through a change. Those need prices by contract, which are not stored.

## Errors made and mended in this round

- The first draft of the table credited one pooled test (2026-11-30-published-signals) with seven strategies it had left out on purpose. The program that builds the table now refuses a citation the map does not place in that family and market.
- The first draft also said long bond yields were unused. Two entries had used them for trend rules.
- Before registration, a trial on an invented market showed that the stated share of leads found was wrong against the group, because other picks sit in the group. The statement was corrected before any stored price was read. 
- A slip found after scoring. The second venue's files repeat 257 daily candles where their pages join, always with the same price. The program that loads the charts passed them on twice. Both bench programs read the same rows, so they agreed, but on input that was slightly wrong: a repeated day can count twice in a name's own usual move, and can help make a price look as if it stood still. This touches one of the five stored sets in line 1 and no other line: the other four sets hold no repeated day, and lines 2, 3 and 5 do not use that venue. This was written before anything was scored again. The first score stays in bench-agree.json, and the set is scored once more, on the same drawn calls, into bench-agree-second.json.
- What the second score said: again no difference between the two programs, and the same calls bought, refused and open. The verdict stands on both. One thing did change. On the first score the old bench differed from the new on 100 of that venue's 1,267 comparable calls, one by 106 points. With each day held once it differs on none, so that was the slip and not a fault of the old bench.

## Sources

42 studies were read as far as their summary. For the other records we saw the title and authors only, and two were opened by earlier rounds. No full paper was read. Strategies with no study opened say so. api.crossref.org and api.openalex.org each answered "too many requests" once and were not asked again.

## Changelog lines

- (feature) Coin, currency and commodity pages now have a short block: what people try in that market, and how far each was tested here. None is proven to make money after costs.
- (data) We listed 188 strategies across 18 parts of the market, with who trades each, what it costs and what we found. 353 earlier tests each have their place in it, so nothing we tried is left out.
- (fix) Our test program for coins, currencies and commodities could stretch a five-day hold to weeks where a chart had days missing. It is rewritten, and two programs written apart agree on 38,000 calls. No published result used the old one.

## After deploy

- A coin page, a currency page, crude oil and gold: under the Signal card, a closed line "What people try on ..., and what we found". It opens to a list. A stock page and an S&P futures page have none.

## Not verified

- No page was opened in a browser.
- Costs are assumed: 1% for a large coin, 2% for a small one, 0.05% for a currency pair, 0.1% for a contract.
- Coins that died are missing, so a coin rule can be turned down on these charts and never shown to work.
- The two programs read the same stored rows. A fault in the rows would be in both.
- That public records of oil and gas prices by contract, and of returns by region, still answer and may be used.

## Skipped as low value

- No strategy batch was registered. A draft for bonds is handed to strat2.
- The block was not put on fund, stock or bet pages, which have their own lists of tests.
