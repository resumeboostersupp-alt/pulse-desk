# buys6: the stricter stock BUY is the one shown, and history-only bets are not BUYs (2026-12-28)

Answer: every page now takes a stock's BUY word from one function, and that word is the stricter rule's. A stock the older rule reads up but the stricter one does not is NOT A BUY and says which condition it missed. The records keep grading the older rules exactly as registered.

Register: `2026-12-28-buys6-strict-buy-shown` (descriptive, no pass), committed before the code. The rule itself is strict-v1 (`src/lib/buys1/strict.ts`), frozen; no threshold was changed.

## Part A: what a page shows

- **One answer a session.** At the end of a Screener lap the session's names, and the first condition each other stock misses, are stored once (kv `buys6-strict-days`, four sessions). No migration, and no new read per row on a page.
- **One function.** `shownCode` in `src/lib/buys6/shown.ts`. It feeds the Signal card, Today, Every stock with its filters, counts and download, Best buys, Opportunities, Scans today, Undervalued, every list that shows a stock's reading (Swing setups, Under $10, Picks and others), the BUY notification, the starred changes and the stock tool answers.
- **Undervalued** had its own BUY from the value score. It now shows the same BUY word as everywhere, and its own result is a "value check". Its "Signal" column went, since the verdict now says it.
- **The chart's history band** on a stock is still the older rule replayed, and now says so and that it is not a BUY call.
- **The model rating** reads HOLD when its own BUY falls on a stock that is not a BUY.
- **Catalysts** showed a NOT A BUY badge from a catalyst rule. It now says "no direction call", on the page and in its download, so it cannot disagree with the stock's own page.
- **The "Untested" tag** said no registered test had an outcome. The stricter rule has one on past dates, so the tag now says no forward test has one yet.
- **Not a stock or ADR:** funds, preferreds, warrants, coins, futures and currencies keep the older rule, and the shared lists say so.
- **No laggard list before January 2027:** the other conditions apply and the page says the check starts then. The shadow record still waits for the list.
- **Not known is not a BUY:** under a year of clean closes, a split inside it, or no usual volume each say so.

Between a session's nightly read and the end of its Screener lap, a stock says it is not in the stricter check for this close yet. It is not called a BUY in that gap.

- **The likely-laggard mark** (r1228c) stays on every list it was added to. Its hover text now says a stock on the list is not shown as a BUY, which is true from the first list on.

## Records

`shown.server.test.ts` writes the Every stock, Opportunities and Best buys records and the kept BUY days with and without the new stored answer: the rows are identical and keep the older rule's names. A second test checks that no other record writer (signals1, swing, learn1, the formula, the value lists, the strict shadow, the bets job) reads the new code. With a laggard list in force the shown names equal the shadow record's names. Best buys and Opportunities now draw a list that can differ from what their records grade, and each page says so.

## Part B: history at this price

Every bet surface (board, cards, question lists, value view, "Bets only" and its counts) reads one gated set of verdicts, `boardVerdicts`; no surface was found that skips it. The ungated verdicts are read only by the job that writes the registered records, and a test now fails if anything else calls them. The gate's one exception, an hours band whose backtest passed, is empty: that backtest was judged once and passed none.

The rating report card and the truth table titled these rows as BUY YES / BUY NO. They now read "history at this price: kept for the record, not shown as a BUY", with the graded result as before. The truth table's stock rows are marked "older rule".

## Counts before and after

Not measured. The database address is not set for this repository's Actions, so the read-only run stopped before reading anything (run 52210367229). Before, on the 2026-12-24 session, from buys4: Signal card 269, Every stock 633 (339 trading $1M or more a day), Undervalued 436, Best buys 10 shown first, Opportunities 461 recorded, model 0. Expected after, as registered: 40 to 150 stocks in all.

## Check after the deploy

1. `/api/jobs?mode=buys6-check` inside the database window (minutes 0 to 9 of each half hour). Read-only, counts only. It gives before and now for each surface, and works before the first lap (`stored: false`). Expect `disagree: 0` and `bets.historyOnly: 0`.
2. After the next Screener lap, the same call says `stored: true`, and the lap's note ends with "stricter BUYs shown for ...".
3. One stock named on Every stock's BUY list: its page, Undervalued and Today say the same word.

## Left out

- `mode=buys4-map` still counts likely laggards among the older rule's BUYs, which the records grade. It is not a count of what pages show; `buys6-check` is.
- The kept BUY days (kv `screener-buy-days`) are still written but no page reads them now. Dropping the writer saves almost nothing.
- Past Scans comparisons do not carry over: new and dropped BUYs start once two sessions are stored under the stricter rule.

## Next rounds

- After January's laggard list: check that the shown names and the shadow record's names match on the live store.
- Count how many stocks miss only one condition, by condition, from the stored answers. Descriptive; no threshold moves.

## Changelog lines

- model: Stocks are called LEANS UP only under a stricter rule: a strong uptrend near the 52-week high, $5 or more, $20M or more a day, and SPY above its 200-day average. Expect far fewer. On past dates it lost less than the old rule and still trailed SPY after costs.
- feature: A stock that just misses says why, for example "Not a BUY: more than 5% below its 52-week high".
- fix: Every page now gives a stock the same word for the same close. Undervalued's own result is now a "value check", not a BUY.
- fix: Kalshi and Polymarket rows for "history at this price" in the report card are labelled as kept for the record, not shown as a BUY.
