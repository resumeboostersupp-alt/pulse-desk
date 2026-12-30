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

## Part b: the Kalshi side of matched questions is read each half hour (kpm1-b, 2026-12-30)

Built, off at deploy. Register entry 2026-12-30-kpm1-matched-pair-quotes, entered before the code.

- What it does: src/lib/pair-quotes.server.ts asks Kalshi for the questions both exchanges list, up to 100 in one request,
  as a step of bets-grade.yml after the most-traded re-reads and before grading. The board lays such a quote over the stored
  one only when it is newer, price, bid, ask and sizes together, with the moment Kalshi answered.
- Where it is kept: kv bets-pair-quotes. Tables bets and bet_snaps are not written, so the records that read them are as
  they were. The four records that read the board as shown are named in the register entry.
- Limits: 2 requests a run, 100 in any 24 hours, each written down before it is sent. It asks nothing while Kalshi is
  paused, for 30 minutes after Kalshi refused anyone, when the site sent 1,000 requests in the last hour, or at its cap. It
  stops on a refusal. A quote read in the last 10 minutes is not asked again.
- Use, inside the database window: /api/jobs?mode=pair-quotes&dry=1 asks and reports tickers asked and answered, requests,
  and ages before and after, and keeps no quote; &status=1 only reads; mode=pair-quotes-on and -off are the switch. Turning
  it off removes the kept quotes at once.
- Cost to a page: one kv row more, read beside the most-traded re-reads, at most once every two minutes per server.
- Not measured yet: the real request count and how many questions become comparable. Both need the dry run on the live site.

## Changelog lines

- fix: On Kalshi, Polymarket and Both exchanges, a price now shows its own age. Before, an event's row could say "1 min ago" for a price read over an hour earlier, because another outcome of the same event had just been read.
- fix: One exchange is called cheaper, and a gap between the two is listed, only while both prices are under 45 minutes old. When a price is older the page says so and gives both ages. Most of these marks rested on older Kalshi prices, so far fewer show now.
- feature: The event card shows both exchanges' price, fee and the time each was read, and gives the chance needed to break even on each.
- (only once the switch is on) improvement: Kalshi's prices for questions both exchanges list are read again each half hour, so the two can be compared far more often.
