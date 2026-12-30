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

## Part c: the inventory and four visible fixes (kpm1-c, 2026-12-30)

inventory.json lists 27 items over the seven sub-tabs of Kalshi, Polymarket and Both exchanges, with controls, source, the
age shown, and what is right, wrong or not checked; and the size and speed of each page on a phone and a wide screen.

| Before | After |
|---|---|
| Every sub-tab's first line said the exchange "is asked for live ones…", though only Questions asks. It never finished. | Says the prices are stored, when the newest was read, and that Questions asks for live ones. |
| A set earning less than Treasury bills showed green "Money on the table", led the page and moved its event to the top. | Grey "Pays, but less than Treasury bills". It moves nothing, and the first sentence says so when no set beats bills. |
| "−6.4¢ a share … about even with the price" | "too close to the price to tell apart" |
| "The owner's research doc" named to visitors as the source of grades and two base rates | "What the grades mean"; "From outside reading, not measured by this site" |

Requests, queries and page reads added: none.

## What was already good

Verdicts refuse old, one-sided and nearly closed quotes. Of 160 markets checked against the exchanges, no label or link was
wrong; 44 prices had moved since they were stored and 8 markets had closed. Fees are each exchange's own. A failed part
says so and leaves the others standing. No sideways scroll and no page error in live check 52677100490 (42 loads).

## The rounds that remain, by benefit to a visitor

Several belong in one round; the order matters more than the number.

1. Turn on the matched-question re-read after its dry run, so the two exchanges can be compared again (part b).
2. Questions: each row shows its own price's age. It shows the newest time in the whole list now. Needs seen_at in
   pageOutcomes (bets.server.ts), after algo22 merges.
3. One question's page in one order: what it costs, what it pays, our verdict and why, then the rest.
4. Search across both exchanges from every sub-tab, not only Questions.
5. Filter by when a question closes: today, this week, this month.
6. Markets on a phone: 10,651 to 11,282 px tall on one exchange. Show ten rows and the detail in a drawer.
7. Record: about 10,000 words and 3 to 5 seconds. Lead with three figures and load each fold when it is opened.
8. Re-read the Kalshi prices oldest among the rows visitors see first, inside the same request cap.
9. New York time everywhere: the page header and Questions use UTC, the cards New York time.
10. The day's move on a card whose pick is "No" or a named line: it shows a dash now, because it is matched by label.
11. Watched questions: what moved and what settled since the last visit.
12. Compare the two exchanges' rules in plain words beside every matched question, before the prices.
13. "Closing near even" rows show the price's age, not only the closing time.
14. Best bets says "stale" at 60 minutes where the verdicts use 45. A shown word only; the record keeps its rule.
15. Matched questions the strict key misses (77 of 182 pairs close on different dates): say why they are not compared.
16. The two base rates on the strategy view (about -20% a contract, 3 in 100 accounts) need a named source or should go.
17. An error on one part of Questions names what still works and when it will be tried again.
18. Charts: one scale and one time axis for both exchanges on a matched question.
19. Phone links too small to tap: 20 event titles on Both exchanges, Events and 6 on Polymarket, Record are 16 to 34 px tall.
    Then a keyboard and screen-reader pass over every table and fold.
20. Phone and wide screenshots of every sub-tab read by eye after each release; this round read text and sizes only.

Rounds 21 to 50: repeat the inventory on the new pages, take the items above that did not hold, and stop a line of work
when a round finds nothing a visitor would notice.

Skipped as low value: smaller type, more colours, more chips on a row, a second summary above the first sentence.

## Not verified

- None of the new screens has been seen in a browser; they are covered by tests and need the live check after release.
- Live parts (depth, charts, the stake calculator) were not opened: that asks the exchanges.
- Big moves, likeliest winners and the resolved list were read in code, not compared with stored rows.

## Changelog lines

- fix: On Kalshi, Polymarket and Both exchanges, a price now shows its own age. Before, an event's row could say "1 min ago" for a price read over an hour earlier, because another outcome of the same event had just been read.
- fix: One exchange is called cheaper, and a gap between the two is listed, only while both prices are under 45 minutes old. When a price is older the page says so and gives both ages. Most of these marks rested on older Kalshi prices, so far fewer show now.
- feature: The event card shows both exchanges' price, fee and the time each was read, and gives the chance needed to break even on each.
- fix: On Kalshi, Polymarket and Both exchanges, the first line no longer says live prices are being asked for on pages that never ask. It says when the newest stored price was read, and that Questions asks for live ones.
- improvement: A set of bets that locks in less than Treasury bills would earn is no longer marked green or moved to the top. When no set beats Treasury bills, the page says so first.
- fix: "Our record at this price" now says a result is too close to the price to tell apart, where it said "about even" beside a loss.
- (only once the switch is on) improvement: Kalshi's prices for questions both exchanges list are read again each half hour, so the two can be compared far more often.
