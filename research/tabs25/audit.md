# tabs25 audit

Every tab, next round. Base e052552e, rebased before hand-back. Evidence: the stored reports of the live checks after
tabs23 and after tabs24 (run 50757580229), and the code. Nothing was asked of an outside host, the site was not opened in
a browser, and the database was not read. The expected results below are therefore predictions; the next live check is the
proof.

## fx/all wide, 0.036 to 0.455

tabs24 did not cause it: none of its commits touch desk.tsx, where the block is drawn, and the same growth is in the
check before tabs24 on Stocks (equity/prices wide 0.279). The price list's header was 54 px while loading and 178 px once
read (222 px on Stocks): the up/down line arrived, the text widened, and the sort chips wrapped under it. Inference, not
measured: the score depends on whether the loading header paints before the prices arrive, so it varies between runs.

## Causes shared by the risers (there is not one)

| Cause | Pages (shift in run 50757580229) | Change |
|---|---|---|
| Price list header changes shape | fx/all 0.455, fx/prices, equity/all, equity/prices wide | the title takes the row, the late line, CSV button and sector list keep their places; the changing stream note moved into "How these prices update" |
| An age chip lands on its own line | board/scoreboard phone 0.306, strategic/actions phone 0.212 (both from fresh1's 54524a3e); commodities, events phone | an unseen chip holds the line while the time is read |
| Related row in view under a loading page, then pushed off | record/marks, econ/next (traced); likely other record views, politics, dividends | the page's own part is at least a screen tall |
| "On this page" row arrives late | board, challenge, equity, futures, fx, glossary, plays, record, works | reserved from the first paint, as on market pages |
| News signals (and likely laggards) had no sub-tab, so they sat above all of them | equity and crypto sub-tabs | News signals show in Sentiment, laggards in Catalysts |
| Screener title grew from two lines to five | seven phone views, 0.11 to 0.17 | fixed title, one held line of counts, the rest in one fold |
| Loading line much shorter than the list | exploder, cheap, squeeze, options, fx/context, news, commodities, undervalued, record, props, NFL standings, setups/status wide 0.246 | each holds about its measured height |
| Side column note came and went | about 0.002 on 491 of 522 loads | a note shows once it has stood five seconds |

## fx/context wide, 6.9 s

One server call took 4.3 s: a cold server waited its full 4 s for the central banks although a kept set was at hand. With a
kept set read in the last 12 hours the wait is now 0.5 s and the page's next ask brings the fresh one. An older set, or
none, waits as before. "No X rate read" is unchanged.

## Breakout growth (PANW, CRWD, FTNT "not read yet")

Found in the code, not in the store. The list has 208 stocks. The writer asked the SEC for six, once a session, at the
session's end, and each answer lasts seven days: at most about 30 could carry growth from a request, and a stock whose
copy could not be read stayed at the head of the line. Now each collector pass after the session is written reads six
more, the watchlist first, inside the step's own 20 s; a failed one goes to the back; the page fills cells from that store.
The session's forward record is not rewritten (tested). From the next session on, more of the record's untested growth
flags will hold a value instead of "not read"; no rule or pass bar changed. New kv key: breakout-growth-tried.

## Tab by tab

- Today: "reports Dec 23" beside a call when the stock reports within ten days. Next: what changed since the last look.
- Stocks, Currencies, Futures, Crypto: price list header. Next: coins' 5 and 20-day range; days to roll on futures.
- Screener: header. Not touched: Opportunities and Best buys (ratings2 holds screener-best.tsx).
- Breakout and Explosive: growth; holds. Next: check the growth cells after one evening's passes.
- Under $10: holds; phone lists start with 3 companies and 8 checklist stocks. Next: why Price flags is still long.
- Undervalued: the "as of" lines hold their place. Next: a "near the 52-week low" filter (needs the server's paging).
- Commodities: chip; with all groups shown a phone starts each with one card. Next: front contract's last trading day.
- Bets, Kalshi, Polymarket: a phone starts each short list with 4 markets and the main list with 10. Next: break-even
  after fees beside each chance.
- NFL: a phone starts each game with the likeliest name at each position; the matchups block holds its place.
- Props, Economy, Politics, Options, News, Sentiment, Windows, Challenge, Live, Sources, Chart patterns, Record: holds.

## Left, and why

- Stock pages' 7 to 9 s tail: "Reading the six families of evidence" is one call of 2.4 to 2.8 s that reads several large
  stored rows, and the history chart draws after it. It needs a timing read on the server before a change.
- econ/calendar (one 4.3 s call) and kalshi/markets (calls of 5 to 6 s): not started.
- record/* on a phone (24,000 to 27,000 px) and works/all: the tall tables were found, not folded.
- screener/opportunities: ratings2 holds its file.

## Skipped as low value

- Days on the list for swing candidates, the digest's date on Proof, the injury report's time per game: detail that does
  not change a decision.
- Days to each political race's resolution: one more figure on a card, and no decision turns on it.

## Tests

src/lib/tabs25.test.ts and src/lib/tabs25.server.test.ts, run by scripts/tabs25-suite.test.mjs. Updated because the text they
pin moved, each still checking the same thing: bets10.server (NFL hold), tabs16 (reserved row, still names markets), tabs20
(the Screener's rating word), tabs21 (Dividends hold, now not on the method view, where it was itself a 0.117 shift).

## Changelog lines (for the integrator)

- fix: Breakout's watchlist now fills in earnings and sales growth for its stocks through the evening after each close, watchlist first, so you can judge PANW, CRWD or FTNT on growth instead of reading "not read yet".
- feature: Signals today says when a stock reports within the next ten days, so you can see that a call carries an earnings report with it.
- fix: Price lists, the scoreboard, deals, the Screener, chart patterns and other tabs keep their layout while they load, so you can start reading or tapping without the page moving.
- fix: Currencies in context answers sooner on a cold server by using the central-bank rates it read in the last 12 hours, each still shown with its own date.
- fix: On a phone, the market boards, Under $10, Commodities and NFL players start with the first rows and "Show all", so you reach the next section sooner.
