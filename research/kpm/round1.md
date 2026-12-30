# Kalshi and Polymarket tabs, round 1

## Part a: a price says its own age, and old prices are not compared (kpm1-a, 2026-12-30)

What was wrong. An event's row showed the newest read among all its outcomes as the age of the one price it shows: the
2028 Republican nominee row said "as of 1 min ago" beside a verdict that said the quote was 82 minutes old. And one
exchange was called cheaper, or a gap between the two was listed, with no look at how old either price was.

What changed. The row, the card and its footer carry the shown price's own read time; a group of prices is as old as its
oldest. Two exchanges are compared only while both prices are within the verdicts' own limit (VERDICT_RULE.maxQuoteAgeMin,
45 minutes; quote-age.test.ts holds the two equal). Otherwise the page says so with both ages. The card also fills in the
other exchange's price and fee, which it left blank, and names the exchange each break-even belongs to.

Shown marks only. pairBest, pairAfterFees, pairGapShown and crossGap keep their arithmetic. No recorder, registered test or
judge reads the changed functions (buildCards, marketPick, opportunities, the board's order).

- 2026-12-14-bets5-verdict-forward: not affected; it has always refused a quote over 45 minutes on either leg.
- 2026-12-12-bestbets-lockin-forward and 2026-12-12-bestbets-saving-forward: left alone. Their registered universe takes
  pairs under the gap scanner's rule (each quote at most 12 hours old, read within 2 hours of each other), so a row can rest
  on a quote over 45 minutes old. Each stored row says whether its quote was stale (over 60 minutes). No result was read.

Count from stored rows, one moment (2026-12-30 05:30 UTC), 56 questions open on both exchanges:

| Mark | Before | After |
|---|---|---|
| Pairs whose two prices may be compared | 56 | 4 |
| Gaps above zero, Both exchanges board | 18 | 1 |
| Gaps listed in Today's opportunities: Kalshi / Polymarket / Both | 5 / 0 / 5 | 0 / 0 / 0 |
| "Cheaper" on the first 12 event cards: Kalshi / Polymarket / Both | 3 / 3 / 3 | 0 / 0 / 0 |

Kalshi's side was over 45 minutes old in 52 of the 56 (median 141 minutes); Polymarket's in 1 (median 21). The limit was
not loosened. The remedy is to read those Kalshi markets more often, not to compare old prices.

Requests to an exchange, queries and page reads added: none.

## Changelog lines

- fix: On Kalshi, Polymarket and Both exchanges, a price now shows its own age. Before, an event's row could say "1 min ago" for a price read over an hour earlier, because another outcome of the same event had just been read.
- fix: One exchange is called cheaper, and a gap between the two is listed, only while both prices are under 45 minutes old. When a price is older the page says so and gives both ages. Most of these marks rested on older Kalshi prices, so far fewer show now.
- feature: The event card shows both exchanges' price, fee and the time each was read, and gives the chance needed to break even on each.
