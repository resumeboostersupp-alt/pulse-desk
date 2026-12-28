# Moving off Yahoo and Nasdaq.com: the plan

2026-12-28. Nothing here has been switched. Every step waits for the owner's yes.

## In short

- **Why.** Yahoo's robots file tells automated readers to stay out of the address we read. Nasdaq's terms bar automated reading and need written consent to show its content.
- **What can move.** Daily closing prices of US stocks can move to Marketstack, which the owner already pays for. That is the only large part with a source we hold whose terms fit.
- **What cannot.** **Futures have no covered source.** Nor do world indexes, the VIX during the day, most currencies or foreign live prices. If Yahoo went, those would go.
- **Live US prices** could come from Alpaca or Pyth, which we already read. Nobody has been able to confirm that their terms let us show the prices.
- **Running tests** stay on Yahoo until they end, unless one is formally changed. Most end by the end of 2027; 11 of the 78 run into 2028 or later. So "off Yahoo completely" is not possible before then without ending or changing tests.

## What each feeds today

| | Yahoo | Nasdaq |
|---|---|---|
| Requests a day | 126,535 on the last count; about 55,000 expected after the next release | 88 |
| Pages | live prices everywhere, all charts, Futures, Currencies, Commodities, world indexes, the VIX, the 15-minute Bitcoin card, dividends, some headlines | the list of US stocks, trading halts, the short-sale threshold list, one news feed that mostly fails |
| Behind the pages | the nightly scan of 2,470 stocks, the Screener, and the grading of 78 registered records | the stock list used by the scan |

**Most of Yahoo's load was our own checking.** After every release a check opens 261 pages at two widths, and that ran 24 times in the day counted. The next release shares one read between all our servers, so the same checks cost much less.

## What would be lost if Yahoo stopped today

- Futures and Commodities prices, curves and seasonality, and what futures imply about Fed decisions
- World indexes, the VIX card and most of the Currencies tab
- Live prices for about 800 foreign listings
- Most live US prices and all intraday charts, until Alpaca's or Pyth's terms are confirmed
- New results for 78 registered records

## The order

1. **Done, in the next release:** fewer requests to Yahoo. Nothing is removed.
2. **Compare.** Marketstack's closes are counted beside Yahoo's every night, for at least 30 trading days. The counter is built and off. It shows on no page.
3. **Drop Nasdaq.com's news feed.** 39 of its last 43 requests failed.
4. **New tests use Marketstack** for US closes, if step 2 looks good. Old tests keep Yahoo.
5. **The nightly scan and the Screener's closes** move to Marketstack.
6. **Live US prices** move, if a source's terms are confirmed.
7. **Decide on what has no source:** futures, world indexes, the VIX, currencies. Keep, drop, or pay for one.

## What we need from the owner

**1. Pause Marketstack's history download, or not?** The plan allows 97,000 requests a month. There is not room for both jobs.

| | Pause it | Leave it running |
|---|---|---|
| Daily closes | about 2,500 stocks every day | 469 US stocks every day, as now |
| When US closes could move | about 30 trading days after the pause | not until the download ends: mid-May 2027 at best, about September 2027 at the pace budgeted |
| The cost | 68,189 smaller US and foreign listings wait for their 15-year history. Each month paused is a month later. Daily closes must go on every day, so after the switch the history has only a trickle of room | the move waits five to nine months, and we lean on Yahoo's closes all that time |

A pause also needs a small code change: today, switching the download off does not hand its share to the daily closes. My suggestion is to pause, because the listings waiting are ones few pages use.

**2. Four sets of terms to read in a browser.** A bot check or missing page stopped us: Alpaca (showing prices), Coinbase (market data), Kraken (its API; its website terms bar bots) and Pyth (showing prices on the paid plan).

**3. One e-mail would settle Marketstack.** Its site offers the data for "market dashboards" and commercial use, but its agreement never says outright that prices may be shown. The owner could ask them: "May we show your end-of-day prices on our site, with your name beside them?" We have not written to anyone.

**4. Futures.** Keep reading Yahoo for them, drop them, or look for a paid source? We hold none.

---

# Appendix: the technical table

## Yahoo, by use

Counts are from the stored tally of 2026-12-28 16:45 UTC (24 to 25 hours, a floor). "Held" means a source this site already reads with a key or licence it already has.

| Use | Requests a day | Read by | Held source | Covered? | What would be lost |
|---|---|---|---|---|---|
| Board and live price lane: US stocks and funds (1,110) | part of 68,870 | every price page | Alpaca Basic (IEX trades only, 200 requests a minute); Pyth Pro (1,056 US feeds) | **not yet**: display terms unread for both | consolidated volume; IEX is one exchange, so thin stocks go stale |
| Browser price stream | not counted by the server | open pages | Pyth Pro's stream, already the second source | **not yet**, as above | symbols Pyth does not carry |
| Foreign listings (825 on ten exchanges) | 45 a refresh | Stocks, world pages | Marketstack end of day: 60 read each session, 1,680 stored with a price | end of day only, and not within the plan's room | all live and same-day prices |
| Currencies (234) | 12 a refresh, plus 4,062 for closes | Currencies | ECB reference rates (once a day, about 30 currencies); Pyth (39 pairs) | the ECB's daily rates only | live moves; most pairs |
| Coins priced by Yahoo (110) | 6 a refresh | Crypto | Coinbase, Kraken | **not yet**: Coinbase's market data terms could not be read; Kraken's site terms bar bots | coins neither lists |
| Futures: front month, curve, ten-year seasonality, Fed path, gas | 7 a refresh with indexes and yields, plus collector reads | Futures, Commodities, Macro, bets | **none** (Marketstack's commodity prices name no contract month) | **no** | all of it |
| World indexes | in the row above | Today, Futures | Marketstack: up to 15 index levels, once a day | end of day only | live levels |
| VIX and its family | 6,513 for the card | Today, sentiment | FRED carries the VIX close, a day late | close only | intraday VIX; most of the family |
| Treasury yields | in the board | Macro | Treasury and FRED, daily | end of day | intraday yields |
| Daily charts | 20,378 | every chart | Marketstack bars: 15 years for 10,304 listings | US stocks with stored history only | everything else's chart |
| Intraday charts | in the charts | stock pages | Marketstack 15-minute bars for 32 stocks a half hour | **no** | nearly all |
| Bitcoin 15-minute card and record | 7,242 | the card; two or more registered records | Coinbase | not yet, terms as above | the record's own source |
| Nightly scan (`screen_days`, `closes_daily`, `universe_bars`) | in 19,470 "everything else" | Screener, scores, grading | Marketstack end of day | **yes**, once every name is read each session | nothing, if the comparison holds |
| Dividends and splits | in "everything else" | Dividends, charts | Marketstack | **no**: 5.37% and 18.18% disagree, over the 5% bar, so both stay hidden | |
| Implied-move history, grading (about 60 collector steps) | in "everything else" | registered records | see the changeover rule | by amendment only | |
| Headlines (feeds.finance.yahoo.com) | 790 | stock pages, sentiment | SEC filings, press-release feeds | partly | per-stock headlines |
| Earnings calendar page (finance.yahoo.com) | 291 | catalysts | none confirmed | no | dates not in a filing |

**Marketstack's closes so far.** On 200 stocks (2026-12-14), 0.78% of 48,743 closes were more than the allowed gap from Yahoo's, under the 1% bar. The misses named are mostly share-basis differences after splits and spin-offs (APH, CRWD, CMCSA). Delay: after the close. Display: allowed on our reading (`research/marketstack-terms.md`), not spelled out by them. Of its 15-minute bars, 13 of 664 were outside 2%.

**Tiingo** is for internal use only and can show nothing.

## Marketstack's room

| | Requests a month |
|---|---|
| The site's stop | 97,000 |
| Daily closes now: 469 US and 60 foreign | 11,640 |
| Daily closes for about 2,500 names (22 sessions) | about 55,000 |
| History download now | 46,544 (6 requests a listing, 7,757 listings) |
| Rotation of 49,091 other listings | 19,400 |
| Minute prices, page reads, lists | 19,416 |

Full daily closes and the download come to about 101,500 before anything else. The two finish dates in the page both come from the site's own figures: 2027-05-17 if every day's allowance is spent, nine months at the budgeted share. The remaining 765 foreign listings would need about 16,800 a month more, which does not fit beside full US closes unless the rotation is cut.

## Nasdaq

| Address | A day | Use | Replacement | Lost |
|---|---|---|---|---|
| api.nasdaq.com | 0 | gated since it refused the site on 2026-12-08 | done: listing rebuilt without it; option chains and analyst figures stopped | already lost |
| www.nasdaq.com news feed | 43 (39 failed) | headlines by stock | none needed | almost nothing |
| www.nasdaqtrader.com symbol files | part of 45 | the list of US stocks | the SEC's ticker file or Marketstack's directory (179,758 tickers), both held. To build: neither gives fund, unit and warrant marks the same way | some labels |
| www.nasdaqtrader.com halts | part of 45 | halt notes on charts and squeeze pages | **none held** | halts |
| www.nasdaqtrader.com threshold list | part of 45 | squeeze evidence | **none held** | that evidence |

## CNBC, BEA and the hosts with no earlier check

Terms and robots readings: `hosts-checked.md`. Nothing below was stopped by this round.

| Source | State | Replacement |
|---|---|---|
| CNBC | stopped 2026-12-28 | none found |
| BEA | stopped 2026-12-28 | FRED: built, off, waiting for the owner on FRED's API terms and for FRED to list days ahead |
| Bank of Canada | stopped 2026-12-28 | the BIS: built, off. **stats.bis.org has not answered the site since 2026-12-22**: 73 of 73 requests failed in the day counted, the older central-bank feed included |
| Polymarket (12,929 a day) | terms unclear | none; owner's reading |
| Binance's data address | stopped (src21-b) | none |
| KuCoin (412) | no | none for what only they carry (27 coins on the site come from KuCoin) |
| Freddie Mac mortgage rates (36) | no | FRED carries the same weekly rate |
| TreasuryDirect (36) | no by robots file | fiscaldata.treasury.gov, already read |
| Netflix Top 10 (7) | no | none |
| CoinGecko (7) | robots file says no | CoinPaprika, already read |
| OKX, Formula 1 results, MoneyPuck | only while the site is non-commercial | |
| Coinbase, Smarkets, Gate, VoteHub | terms could not be read | owner to read |

## The changeover rule for registered records

1. **A record keeps the source it started with until it ends.** That is the default.
2. It moves only by a registered amendment, entered before the switch, that names the first session on the new source and shows an overlap check on that record's own stocks.
3. **Old days are never graded again**, and one holding period never mixes sources: a trade opened on Yahoo's price closes on Yahoo's price.
4. If Yahoo stopped without an amendment, the record ends that day and says so. It is not carried on by a substitute.

Suggested bar for an overlap check, to be registered before anyone reads the comparison: 30 sessions, at least 98% of the record's stocks present each day, at least 99% of closes within 0.5%, and at least 99% of five-session returns within 0.5 points.

## The side-by-side reader (built, off)

`src/lib/src21/compare.ts` and `compare.server.ts`: `marketstack_eod` beside `closes_daily` over the last 30 sessions. It counts missing stocks each session, close gaps and five-session return gaps by size, pairs that point opposite ways, and stocks on another share basis. It prints symbols and gaps, never prices. It asks no outside host.

It covers US closes only, the one use with a held source whose terms fit. Coins, currencies, futures and dividends already have a nightly second-source count in the reconciliation; the reader repeats those counts beside its own. No other reader was built, because no other use is fully covered.

## The live check after each release: its cost, and two ways to lower it

| For each release | Yahoo requests |
|---|---|
| Before src21-c | about 4,500 counted (107,065 over 24 runs, the market-hours refresh included). The tally is a floor |
| After src21-c, expected | about 1,500 at most (36,800 over 24 runs, the refresh included) |

One run is 522 page loads in about 20 minutes. All 24 releases in the window changed code the site serves, so none could have skipped its check.

1. **Group releases.** Eight a day instead of 24 saves up to 24,000 requests a day. No check is lost, but a finished patch waits a few hours, and a fault is found among more changes.
2. **Let the phone-width load reuse the answers the wide load just got.** That saves up to half of what is left, about 750 a release. Both layouts are still drawn and judged. What goes is the second asking of the same server functions, so a fault that shows only on a second request would be missed.

The first is the better one: it costs nothing to build. Neither has been changed.

## The registered records

Made by `node scripts/src21-price-records.mjs` from `research/register.json`. It lists forward records whose own entry names one of these stores or addresses. A record that reads Yahoo without naming it in its entry (the first Bitcoin 15-minute record is one) is not here, so read a record's code before any amendment. "Last date" is the latest date the entry mentions, usually its final reading. "Priced in" was set by hand from each entry's subject.

| Record | Priced in | Its entry names | Last date in its entry | Could move to |
|---|---|---|---|---|
| 2026-12-02-xasset-comovement-record | mixed | yahoo | none named | its US stocks only; the rest has no covered source |
| 2026-12-02-options-unusual-forward | US stocks | yahoo | 2027-10-10 | Marketstack closes, after the overlap check |
| 2026-12-02-exploder-score-forward | US stocks | yahoo | 2028-01-31 | Marketstack closes, after the overlap check |
| 2026-12-05-breakout-rules-forward | mixed | yahoo | 2028-01-31 | its US stocks only; the rest has no covered source |
| 2026-12-06-explosive-h2-dtc-catalyst-rvol-forward | US stocks | nasdaq.com, yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-06-sentiment-agreement-forward | US stocks | screen_days, yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-06-explosive-board-forward | US stocks | nasdaq.com, yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-07-catalyst-window-forward | US stocks | nasdaq.com, screen_days | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-07-big-calls-forward | US stocks | nasdaq.com, yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-07-squeeze-watch-forward | US stocks | yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-07-after-hours-forward | US stocks | screen_days, yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-07-drivers-ensemble-forward | US stocks | yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-07-crypto-drivers-forward | coins | yahoo | 2027-06-30 | Coinbase, once its terms are read |
| 2026-12-07-catalyst-size-forward | US stocks | nasdaq.com, screen_days | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-07-squeeze-v2-forward | US stocks | yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-07-buying-windows-forward | mixed | yahoo | 2027-12-31 | its US stocks only; the rest has no covered source |
| 2026-12-07-explosive-v2-forward | US stocks | yahoo | 2028-01-31 | Marketstack closes, after the overlap check |
| 2026-12-07-cheap-accel-forward | US stocks | yahoo | 2028-06-30 | Marketstack closes, after the overlap check |
| 2026-12-07-headline-tone-v2-forward | US stocks | screen_days, yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-07-news-press-events-forward | US stocks | screen_days | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-07-unusual-clusters-forward | US stocks | nasdaq.com, yahoo | 2027-09-30 | Marketstack closes, after the overlap check |
| 2026-12-07-options-ivrank-forward | US stocks | nasdaq.com, yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-07-options-unusual-strikes-forward | US stocks | nasdaq.com, yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-07-options-skew-forward | US stocks | nasdaq.com, yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-07-options-gex-range-forward | US stocks | nasdaq.com, yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-07-congress-trades-forward | US stocks | yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-07-drivers-readings-forward | US stocks | yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-07-buying-windows-tiers-forward | mixed | yahoo | 2027-12-31 | its US stocks only; the rest has no covered source |
| 2026-12-07-commodity-shock-headlines-forward | futures | yahoo | 2027-12-31 | no covered source |
| 2026-12-07-history-signals-forward | US stocks | yahoo | 2029-12-31 | Marketstack closes, after the overlap check |
| 2026-12-08-swing-scores-vs-implied-forward | US stocks | yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-08-swing-setups-forward | US stocks | closes_daily, screen_days, yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-08-squeeze-v3-forward | US stocks | yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-08-explosive4-forward | mixed | yahoo | 2027-12-31 | its US stocks only; the rest has no covered source |
| 2026-12-08-sw2-ensemble-forward | US stocks | screen_days, yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-08-explosive-board-forward-v2 | US stocks | day-quotes, nasdaq.com, yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-12-confluence-forward | US stocks | closes_daily, screen_days | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-12-shortage-tightness-forward | futures | yahoo | 2027-12-31 | no covered source |
| 2026-12-12-shortage-producers-forward | US stocks | yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-12-m5-shown-ranges-forward | mixed | closes_daily | none named | its US stocks only; the rest has no covered source |
| 2026-12-12-m5-conformal-stocks-forward | US stocks | closes_daily | none named | Marketstack closes, after the overlap check |
| 2026-12-13-m5-drawer-horizons-forward | US stocks | closes_daily | none named | Marketstack closes, after the overlap check |
| 2026-12-13-m5-btc15-vs-exchange-forward | coins | yahoo | none named | Coinbase, once its terms are read |
| 2026-12-13-m5-conformal-assets-forward | mixed | yahoo | none named | its US stocks only; the rest has no covered source |
| 2026-12-13-m5-stage-b-forward | US stocks | closes_daily | none named | Marketstack closes, after the overlap check |
| 2026-12-13-m5-vol-forward-pages | US stocks | closes_daily, yahoo | none named | Marketstack closes, after the overlap check |
| 2026-12-13-catalysts4-explode-next-forward | US stocks | closes_daily | 2027-09-30 | Marketstack closes, after the overlap check |
| 2026-12-12-sentiment3-media-score-forward | US stocks | screen_days, yahoo | 2027-06-30 | Marketstack closes, after the overlap check |
| 2026-12-12-sentiment3-expert-blend-forward | US stocks | screen_days | 2027-06-30 | Marketstack closes, after the overlap check |
| 2026-12-13-sentiment3-disagreement-forward | US stocks | screen_days | 2027-06-30 | Marketstack closes, after the overlap check |
| 2026-12-13-sentiment3-analyst-trend-forward | US stocks | screen_days | 2027-06-30 | Marketstack closes, after the overlap check |
| 2026-12-13-sentiment3-priced-in-forward | US stocks | screen_days | 2027-06-30 | Marketstack closes, after the overlap check |
| 2026-12-13-under10-setup-forward | US stocks | closes_daily | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-14-catalysts5-calendar-forward | US stocks | closes_daily | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-14-filings-d1-forward | US stocks | closes_daily, yahoo | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-14-smalldeals-forward | US stocks | closes_daily | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-14-m8-forward-size-vol-companions | US stocks | closes_daily | none named | Marketstack closes, after the overlap check |
| 2026-12-12-dividend-safety-cut-forward | US stocks | yahoo | 2028-07-15 | Marketstack closes, after the overlap check |
| 2026-12-14-signals1-indicator-rule-forward | US stocks | closes_daily, screen_days | 2027-06-30 | Marketstack closes, after the overlap check |
| 2026-12-14-media6-entity-features-forward | US stocks | closes_daily | 2027-06-30 | Marketstack closes, after the overlap check |
| 2026-12-14-value1-value-score-forward | US stocks | closes_daily, day-quotes, screen_days | 2028-06-30 | Marketstack closes, after the overlap check |
| 2026-12-14-learn1-wl-model-forward | US stocks | closes_daily | 2027-06-30 | Marketstack closes, after the overlap check |
| 2026-12-20-screener2-wide-indicator-forward | US stocks | closes_daily, universe_bars, yahoo | 2027-06-30 | Marketstack closes, after the overlap check |
| 2026-12-20-learn2-laggard-forward | US stocks | closes_daily | 2029-12-31 | Marketstack closes, after the overlap check |
| 2026-12-20-media7-pdufa-runup-forward | US stocks | closes_daily | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-20-screener3-opportunities-forward | US stocks | closes_daily, universe_bars | 2027-06-30 | Marketstack closes, after the overlap check |
| 2026-12-21-screener4-best-buys-forward | US stocks | closes_daily, universe_bars | 2027-06-30 | Marketstack closes, after the overlap check |
| 2026-12-21-signals1-indicator-forward | US stocks | closes_daily, screen_days | 2027-06-30 | Marketstack closes, after the overlap check |
| 2026-12-22-ratings4-buy-challengers-forward | US stocks | closes_daily | 2027-06-30 | Marketstack closes, after the overlap check |
| 2026-12-22-ratings5-insider-cluster-forward | US stocks | closes_daily | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-22-ratings6-lag-short-forward | US stocks | closes_daily | 2029-12-31 | Marketstack closes, after the overlap check |
| 2026-12-22-ratings6-forward-graders | US stocks | closes_daily | 2027-03-22 | Marketstack closes, after the overlap check |
| 2026-12-22-sentiment7-live-record | US stocks | screen_days | 2027-06-30 | Marketstack closes, after the overlap check |
| 2026-12-24-weak4-gas-rbob-forward | futures | yahoo | 2027-06-30 | no covered source |
| 2026-12-24-sig4-si-change-forward | US stocks | closes_daily | 2027-12-31 | Marketstack closes, after the overlap check |
| 2026-12-26-bp4-btc15-exchange-quote-forward | coins | yahoo | 2027-06-30 | Coinbase, once its terms are read |
| 2026-12-27-buys1-strict-buy-forward | US stocks | closes_daily | 2030-01-31 | Marketstack closes, after the overlap check |
| 2026-12-28-buys13-steady-buy-forward | US stocks | closes_daily | 2029-01-31 | Marketstack closes, after the overlap check |

78 records: 3 futures, 3 coins, 7 mixed, 65 US stocks.
