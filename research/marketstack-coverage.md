# Marketstack: every endpoint, where it is stored and where it is shown

Written 2026-12-14 (stocks6). The owner asked, verbatim: "make sure we're including all market stack data on the
site. I'm paying for it." This file lists every endpoint of Marketstack's version 2 API on the Professional plan.
For each one it gives:

- whether the endpoint is on the plan,
- whether the site reads it,
- where the answer is stored,
- which page shows it.

The same table is kept in code as `COVERAGE` (src/lib/marketstack.ts). The Sources page shows it as the
**Marketstack** view (`/?tab=sources`, view "Marketstack"), with each store's last read and row count.

Sources for "on the plan":

- The live probes from the deployed server: 2026-12-12 (section 9 of research/marketstack-terms.md) and 2026-12-14 10:14 UTC (`probeLive` on /api/health).
- The provider's own documentation, read 2026-12-12.

## The table

| Endpoint | On the plan | Read | Stored | Shown |
|---|---|---|---|---|
| `eod`, `eod/latest` | yes (probe 12-12: 14 rows, adj_close, split_factor, dividend) | yes. Daily for the 469 most traded and 60 foreign listings. The rest of the work list is read in rotation (OTC, then foreign; a fifth of the plan's catch-up share). Each listing's 15-year history is read once. | marketstack_eod, marketstack_bars | shown on the Stocks tab (every listing, each row's close and source), on stock pages (the chart before Yahoo's first day, or the whole chart where Yahoo has none), in a stock's "Marketstack facts" (history stored) and in the Sources Marketstack view |
| `intraday` (15 min) | yes (probe 12-14: newest bar 2026-12-11 21:00 UTC, current) | yes. On a stock page's request, kept 10 minutes for every viewer (live lane, 2% of the stop) | kv `ms-live:<symbol>`, `ms-15m:<symbol>:<day>` | shown on stock pages (the "Also $X" latest-price line, and the 1-day chart when Yahoo sends no bars) |
| `intraday` (1 min) | unknown. It is asked first, and a refusal falls back to 15 minutes for the rest of the month. | yes, as above | as above | shown on stock pages (latest-price line, interval named) |
| `stockprice` (real-time) | yes (probe 12-14: newest trade 2026-12-11 10:44 UTC; the 12-12 probe found it 7 months stale) | yes. Beside the intraday bar, one more unit of the live lane | kv `ms-live:<symbol>` | shown on stock pages (the latest-price line: "Marketstack real-time price", with its trade time, marked when more than an hour older than the intraday bar) |
| `splits` | yes (probe 12-12) | yes, with each listing's history | marketstack_splits | shown on stock pages ("Marketstack facts: splits") and in the Sources Marketstack view |
| `dividends` | yes (probe 12-12: pay, record and declaration dates, frequency) | yes, with each listing's history | marketstack_dividends | shown on the Dividends tab (a row's drawer: payment, record and declaration dates), on stock pages ("Marketstack facts: dividends") and in the Sources Marketstack view |
| `tickerslist` | yes (179,758 tickers, 131,899 on US venues) | yes, once a month | marketstack_tickers, universe_names | shown on the Stocks tab (every listing; search and /s/<symbol> reach all of them) and in the Sources Marketstack view |
| `tickerinfo` | yes, per the documentation; not probed yet | yes (new). On a stock page's request, kept 30 days | marketstack_misc kind `ticker-info` | shown on stock pages ("Marketstack facts: company") |
| `exchanges` | yes (2,893) | yes, once a month | marketstack_exchanges | shown in the Sources Marketstack view (Exchanges) |
| `currencies` | yes, per the documentation; not probed yet | yes (new), once a month | marketstack_misc kind `currencies` | shown in the Sources Marketstack view (Currencies) |
| `timezones` | yes, per the documentation; not probed yet | yes (new), once a month | marketstack_misc kind `timezones` | shown in the Sources Marketstack view (Time zones) |
| `indexlist` | yes (read since 2026-12-12) | yes, once a month | marketstack_misc kind `index-list` | shown on the Commodities tab (Marketstack: indexes) and in the Sources Marketstack view |
| `indexinfo` | yes | yes, 15 world indexes, each once a day | marketstack_misc kind `index` | shown on the Commodities tab (Marketstack: indexes, with the day read) and in the Sources Marketstack view |
| `bondlist` | yes, per the documentation | yes (new), once a month | marketstack_misc kind `bond-list` | shown in the Sources Marketstack view (count) |
| `bond` | yes | yes, 10 countries, each once a day | marketstack_misc kind `bond` | shown on the Commodities tab (Marketstack: government bonds) and in the Sources Marketstack view |
| `commodities` | yes | yes, 18 commodities. One a pass (the provider allows one a minute), each once a day | marketstack_misc kind `commodity` | shown on the Commodities tab (Marketstack: commodities) and in the Sources Marketstack view |
| `commoditieshistory` | yes | yes, a year a request, once | marketstack_misc kind `commodity-history` | shown in the Sources Marketstack view (rows and last read) |
| `etflist` | yes, per the documentation; not probed yet | yes (new), once a month (counted as 20) | marketstack_misc kind `etf-list` | shown in the Sources Marketstack view (Funds) |
| `etfholdings` | yes | yes, the most traded funds, each once a month (counted as 20) | marketstack_misc kind `etf-holdings` | shown on fund pages ("Marketstack facts: fund holdings") and in the Sources Marketstack view |
| EDGAR (`cik_code`, `submissions`, `company_facts`, ...) | **no**: 403 `function_access_restricted` on 2026-12-12, Business plan only | no (a paid upgrade; not bought) | none | shown in the Sources Marketstack view, marked "not on this plan" |

## Figures still being cross-checked

Closes, splits and dividends are checked against Yahoo (and Alpaca for closes) on a sample of 200 tickers. On
2026-12-14 the check had been judged on 140 tickers, short of the 150 needed. Its results:

- Closes: 0.83% disagreed.
- Splits: 8 compared, short of the 10 needed.
- Dividends: 5.05% disagreed.

The sample drift that held it at 140 is fixed in this branch.

As the owner asked, these figures are now shown instead of hidden. Each one carries the label "Marketstack, not yet
cross-checked". A field that has been compared on enough data and failed its bar stays hidden. The bars in
research/register.json are unchanged.

Only closes that passed the check feed the site's own price check and closes_daily, which the graders read.

## Spending the cap

- The site's stop is 97,000 a month. The plan allows 100,000, and no paid overage is used.
- Each day's share is what is left of the month divided by the days left.
- In the last five days of a month the history download may also take what no other lane can still spend (`historyMonthFor`, 2026-12-30). On that day its share was spent with 19,291 requests of the stop left.
- GitHub drops most runs of marketstack.yml. So one run now calls the reader up to five times in a row, while each pass still makes 20 or more requests.
- The pace line on /api/health ("Today: … of … used") says whether today's share is being spent.
