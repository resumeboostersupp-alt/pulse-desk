# marketstack2 round 2: every Marketstack v2 endpoint on the Professional plan, against what the site does with it

Written 2026-12-19. Owner, verbatim: "we need real time data and we should be including all data from marketstack api".

Sources:
- The v2 endpoint list and fields come from Marketstack's published v2 definition, read for research/marketstack-terms.md
  (2026-12-09 and 2026-12-12), and from the live probes on the deployed server (12-12 and 12-14).
- The docs pages were read again on 12-19 (docs.apilayer.com getting-started and overview). They confirm the same
  endpoint families, the 5-requests-a-second limit and the 1,000-row page. The v2 endpoint page's old address now
  answers 404, so nothing in this file depends on a newer reading of it.
- Usage on 2026-12-19, from `/api/jobs?marketstack=status`: 33,689 of 97,000 used this month (the provider's own count
  is 33,749 of 100,000). Today's cap is 5,134 and the month is on course. Requests are counted one per symbol (settled
  12-12 and seen again on 12-19).

## The table

Column key:
- "Used?" / "Stored?": whether the site asks for it and where it keeps it.
- "Monthly cost" is in quota units at the planned size. One unit is one symbol; an ETF request counts 20.

| Endpoint | Fields | Used? | Stored? | Shown where | Cadence | Monthly cost |
|---|---|---|---|---|---|---|
| `eod`, `eod/latest` | open, high, low, close, volume, adj_*, split_factor, dividend, exchange, price_currency | yes | marketstack_eod, marketstack_bars (15 y) | every-listing rows (close), stock pages (chart before Yahoo's first day; whole chart where Yahoo has none), price check's third source when shut | 469 most traded + 60 foreign each session, the 49,022 with no free source in rotation; history 15 y | daily 11,640 + rotation 19,400 + history 46,544 (was 60,124) |
| `intraday/latest` | last, open, high, low, close, volume, date, symbol, exchange | **yes, new pass** | kv ms-bar:<SYM>, marketstack_asof (`intraday-1min`) | stock page line (checked against the page's price); **every-listing rows on US exchanges, preferred to the close** | **every half hour while open: starred, BUY rows, Today's board (32 a pass)**; pages on request, kept 10 min | **realtime lane 11,640 (planned 9,152, 20% headroom)**; live lane 3,880 (was 1,940) |
| `intraday` (a session's bars) | as above | yes | kv ms-15m | 1-day chart when Yahoo sends none | on request | from the live lane |
| `stockprice` | price, trade_last | yes | kv ms-live | stock page, beside the bar (marked when behind it) | on request | from the live lane |
| `splits`, `dividends` | split_factor, stock_split; dividend, payment/record/declaration dates, distr_freq | yes | marketstack_splits, marketstack_dividends | **hidden**: the comparison with Yahoo failed (splits 18.2%, dividends 5.4% disagree, bar 5%) | with each history; dividends ahead once a week | in history; ≤430 |
| `tickerslist` | ticker, name, has_eod, has_intraday, stock_exchange{mic, country} | yes | marketstack_tickers | Stocks tab every listing (179,758 tickers), Sources | monthly | in directory 970 |
| `tickerinfo` | company, sector, industry, address, website, … | yes | marketstack_misc ticker-info | stock page "Marketstack facts" | on request, kept 30 days | live lane |
| `exchanges` | mic, name, acronym, country, city, website, status | yes | marketstack_exchanges | Sources | monthly | directory |
| `currencies`, `timezones` | code, symbol, name; timezone, abbr | yes | marketstack_misc | Sources | monthly | 2 |
| `indexlist`, `indexinfo` | benchmark, price, changes, date | yes | marketstack_misc index; **marketstack_asof `index`** | Commodities tab, Sources | 15 indexes once a day | ~470 |
| `bondlist`, `bond` | country, yield, changes, date | yes | marketstack_misc bond; **marketstack_asof `bond`** | Commodities tab, Sources | 10 countries once a day | ~320 |
| `commodities` | commodity_name, commodity_price, unit, changes, datetime | yes | marketstack_misc commodity; **marketstack_asof `commodity`** | Commodities tab, Sources | 18 once a day (provider: 1 a minute) | ~560 |
| `commoditieshistory` | daily prices | yes | marketstack_misc commodity-history | Sources | a year a request, once for 15 y | one-off ~270 |
| `etflist`, `etfholdings` | fund list; holdings with weights | yes | marketstack_misc | fund pages, Sources | 30 funds a month (×20 each) | ~620 |
| EDGAR (`cik_code`, `submissions`, `company_facts`, …), `companyratings` | — | no | — | Sources lists them as not on this plan | answered 403 on 12-12 | Business plan only: an owner money decision, not taken |

## The month's budget after this round (Professional, stop 97,000)

| Lane | Before | After | Why |
|---|---|---|---|
| daily | 11,640 | 11,640 | unchanged |
| catch-up (rotation) | 19,400 | 19,400 | unchanged |
| history (backfill) | 60,124 | 46,544 | gives up the new lanes' share while the 15-year history is fetched |
| realtime (new) | 0 | 11,640 | 32 stocks × 13 passes × 22 sessions = 9,152 planned: 20% of the lane is headroom |
| live (pages) | 1,940 | 3,880 | the every-listing pages ask for up to 50 bars a page (each kept 10 min for every viewer) |
| directory, misc, probe | 3,896 | 3,896 | unchanged |

Spread: the existing day cap (what is left of the stop spread over the days left, ops1's guard) is unchanged. Each lane
still takes at most a twentieth of its month in a day. The realtime pass asks once per half-hour window.

What this costs the owner: the 15-year history now reads about 410 tickers a day instead of 530, so the remaining
74,908 tickers take about 183 days instead of 142. Those tickers are mostly OTC and foreign listings. No plan change.

## Real time: what "real time" means here

- The bar is Marketstack's 1-minute intraday bar. The plan lists "Real-Time Updates: intervals below 15 minutes" on
  Professional. If the 1-minute part answers that it is not on the plan, the site uses the 15-minute bar for the rest
  of the month and says "15-minute bar".
- US intraday on Marketstack is IEX, one exchange. The site says "1-minute bar (IEX)" with the bar's own time and
  never calls it live.
- Truth route:
  - Each pass compares every bar with the site's own live price (Yahoo's spark, else Alpaca's IEX feed) read at the
    same moment, inside the price check's band (0.5%, or 2% under $5).
  - The second price is stored beside the bar (`extra.other`).
  - Health counts the bars compared and those outside the band (`realtime`). Data status flags the last 7 days' count
    amber (`disagrees-with-live`).
  - A stock's page says so in one line, only when its bar and the page's price differ past the band.

## The shown-price rule (fresh1's hand-over)

`src/lib/ms-prefer.ts` `preferIntraday` decides which price is shown:
- The bar is shown when it is newer than the stored close's session, at most 4 days old, and within 40% of the close.
- Otherwise the stored close is shown, marked "close <day>", with the reason in the row's title. A bar 40% away is
  read as a split or a bad print.
- It is used on the Stocks tab's every-listing rows.
- The stock page header keeps its own price (Yahoo's live price). The Marketstack line below it shows the bar with its
  time and the disagreement line.

## For models (learn1)

`marketstack_asof` (migration 0255) holds series, id, as_of (the figure's own time), known_at (when stored) and value.
- Series: `intraday-1min` / `intraday-15min`, `index`, `bond`, `commodity`.
- Read through `/api/jobs?marketstack=asof&before=<ISO>[&series=][&ids=]`. It returns only rows known at or before
  `before`.

## Deliberately skipped (low value)

- **Showing splits and dividends.** They failed their comparison with Yahoo. Showing them would put known-wrong rows on
  the page; the gate stays.
- **Currencies and time zones beyond the Sources list.** These are reference lists. Nothing on a page decides
  anything with them.
- **Index and bond history endpoints.** The v2 definition read for this round has none. The daily levels now build a
  series in `marketstack_asof` from today.
- **More intraday intervals (5, 10, 30 min, 1 hour).** Every interval costs the same unit a symbol, and the finest one
  is the most useful. Coarser bars add nothing a 1-minute bar does not carry.
- **A Marketstack price in the 15-second board or the sockets' fallback.** That would cost a unit a symbol every 15
  seconds, far past the plan. Yahoo and Alpaca already cover it.
- **New fields on the stock header, Dividends and ETF pages.** Every stored field is already listed in "Marketstack
  facts" and the Commodities and Sources folds. Adding words without a decision behind them was not done.
