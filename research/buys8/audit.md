# buys8: companies that failed or left the exchanges (accurate BUY ratings, round 8, 2026-12-28)

Answer: from the first deploy the site keeps a leaving stock's last prices, its stopped-on day and, where a filing says, the
reason. No free, lawful and complete history of prices for companies already gone was found. One public file may hold part of it;
a one-file trial is proposed and not run. No rating changes and nothing is proven about any BUY.

## 1. What was lost, and what is kept now

Nothing deletes a delisted stock's rows. They could still be lost in four ways:

| Where | How it was lost | Now |
|---|---|---|
| Daily closes of every listing (`universe_bars`), the listing's own row, Marketstack's rows | One row a ticker: when another company takes the ticker, its prices replace the old ones | A copy is kept in `stopped_listings` when the listing leaves. A later holder's prices can never replace it |
| Closes of the $1B+ scan (`closes_daily`) | Two companies end up in one series | The copy ends before the newcomer's first day |
| The day's listing changes (`listing_events`) | If they could not be stored, the new list replaced the old one anyway and the delisting was gone. A day with over 5% changes was dropped whole | A failed store keeps the old list, so the next run sees the change again. On an over-5% day the names that went are kept (`snapshots`, `listing-gap`) |
| The company's last SEC filings | The filing reader asks only for companies listed today, and keeps no Form 25, Form 15 or merger papers | Its list is asked 2, 15 and 50 days after it leaves, before the others, at most 10 of the run's 30. No extra request a run, no new host |

`stopped_listings` (migration 0366): stocks, ADRs and funds; last close and day, up to about 400 days of closes and volumes, the
SEC number, the listing status letters, the reason. `stopped_on` is set 45 days after the last new close, or at once when the
ticker is reused. A stock that goes on trading over the counter keeps being copied for as long as the price reader follows it.
A stock back under its own name is marked back, not stopped. A ticker change is not an ending. The table and `listing_events` are
now in the weekly encrypted backup.

Listings that left since the record began on 2026-12-08 are filled in on the first run, with whatever prices are still stored.
Not covered: a ticker handed over between two daily reads shows as a rename, not as a delisting.

## 2. Forward records: what each does with a company that stops trading

Read from the graders' code. Their rules are frozen and unchanged.

| What happens to the name | Records |
|---|---|
| Left out of the result | screener2-wide-day (and its 60-session reading), screener3-opps-day, screener4-best-day, learn5-formula-day, learn1-wl-day, signals1-day, ratings4-challenger-day, sig4-si-change, **buys1-strict-day**, value1-month, cheap-growth-base (and cheap-accel), squeeze-watch, squeeze-v2, squeeze-v3, explosive-board-day, drivers-day, drivers-readings-day, sentiment-day, sentiment-v2, sentiment3, coverage-spike-day, m5-stock-ranges-day, picks-buy, picks-avoid, rule-flag, big-calls, options-card, unusual-cluster, opt-base |
| Waits, then left out | swing-setups and swing2-top20 (60 days), explosive4 (5 days), explosive-closes, congress-lean (10 sessions) |
| Waits with no end | ratings6 insider cluster, m5-vol; m5-range for its few single stocks |
| Graded at its last price | learn2-laggard-list, ratings6 lag-short, under10-setup-day, exploder-pick, exploder-week, cheap-base, small deals, buys7 |
| Counted as no change for the month | picks-list, model-portfolio |
| Left out or counted as a miss, by what the price feed answers | explosive-v2-week, breakout-day |

Two (screener3-opps, screener4-best) already print a last-price reading beside the result. filings-fwd was not settled: only its
writer was found in the code, no scorer.

**New entry:** `2026-12-28-buys8-strict-buy-stopped-forward`. It reads the strict BUY's own lists and grades every company, a stopped
one at its last close with the money then held as cash (buys7's rule). Same looks as the strict record: 2028-01-31, 2029-01-31,
2030-01-31. Expected answer, written first: does not pass, and differs from its companion by under 0.1 points a session. The two
read the same lists, so passing both is one piece of evidence. The strict record has written no session yet.

**No other entry was added.** For the running records `/api/jobs?mode=buys8-check` counts, record by record, how many of their
names left inside the horizon and how many of those have no price at its end. No return. It reads a name anywhere in the stored row,
so picks and comparison names are counted together.

## 3. Past prices: free and lawful sources

| Source | Coverage of companies gone | Terms, in our words | Verdict |
|---|---|---|---|
| SEC fails-to-deliver files ([data.gov record](https://catalog.data.gov/dataset/fails-to-deliver-data)) | Every security with undelivered shares on a day, gone or not, since 2004, with the previous day's close. Days without a fail are missing | US government data, listed as public with no use restriction; no key | **Trial proposed**, not run |
| Tiingo, on the owner's key | A random sample is already filling: 22,391 tickers, 15,382 no longer trading | [Internal use only](https://www.tiingo.com/about/pricing); needs a key (already held) | Stays as it is: the best route to a full answer, about May 2027 free, or $30 for one month (open owner decision) |
| Alpaca, on the owner's key | All-exchange daily bars from 2016; its [FAQ](https://docs.alpaca.markets/us/docs/market-data-faq) does not say delisted names are served; one open-source project says they are | Needs a key; display terms not found | Not acceptable as a new source under the brief. Worth one owner question, as the key is held |
| Stooq | Unknown | [robots.txt](https://stooq.com/robots.txt) bars every reader but two search engines | No |
| MarketParquet | Says 8,500 delisted stocks since 2000 | [Terms](https://marketparquet.com/terms): the history is bought and needs an account; only the newest days are free; using it accepts the terms | No |
| Papers With Backtest (Hugging Face) | 3.5% of its symbols | [Card](https://huggingface.co/datasets/paperswithbacktest/Stocks-Daily-Price): download needs a login and a subscription | No |
| TroveLedger (Hugging Face) | Not stated | [Card](https://huggingface.co/datasets/Traders-Lab/TroveLedger): copied from Yahoo; non-commercial; no passing on | No |
| HF Data Library (Zenodo) | Not stated; from 2022; one small exchange | [Record](https://zenodo.org/records/19501605): open licence, but downloads are paused | No |
| Pubmarks (GitHub) | About 20 companies, all still trading | No licence stated | No |
| USEquity (GitHub) | Code, not data: it needs Alpaca and Massive keys | Open licence for the code; each provider's terms for the data | No |
| EODHD, Massive, Sharadar, Norgate, FirstRate, Algoseek, QuantRocket | Yes, to different depths | Key, account or payment | No |
| Yahoo, Marketstack (both in use) | Yahoo drops delisted tickers; Marketstack answers 422 for most of them (15 of 20 asked on 2026-12-30; 1 full) | In use for listed stocks | No past prices |
| Nasdaq Data Link's old free table | Ends in 2018 | Needs a key; the host refused this project before | No; not asked again |

So: no source gives a full daily history for free. `2026-12-28-buys8-fails-file-prices-dry` proposes reading ONE file on the
deployed server and storing only counts, with the bar for going on fixed first. Nothing is built or switched on. The site's own
reader of these files is off and keeps only tickers listed today, so switching it on as it stands would not help.

ieee-dataport.org holds a small open list of 473 large companies that left in 2021 to 2026. Its robots file bars Claude's reader,
so it was not opened.

## 4. Why companies vanished

Registered as `2026-12-28-buys8-stopped-company-endings` with its rule fixed before any count. **There is no count yet**: the stored
filings can be read only on the deployed site. `buys8-check` gives the mix, each company's reason and the filing behind it.
Expected: a few dozen companies in three weeks, under half of them explained, most of those bought or merged. No share of bad
endings is given under 20 explained companies, and buys3's bound keeps its assumptions (30%, 55% and 100% losses, 25% gain) until
100 are explained.

## Changelog lines

- data: When a stock, ADR or fund leaves the US exchanges, the site now keeps its last prices, the day it stopped trading and, where a stored company filing says, why it left. Before, a new company taking over the ticker could replace them.
- model: The forward test of the stricter stock BUY starts in January, and it now gets a second reading that grades companies that stop trading at their last price instead of leaving them out. No rating changes.
- data: We looked for a free, lawful history of prices for companies that no longer trade. No complete one exists without an account or a payment; one public US government file may hold part of it, and has not been read yet.

## After the deploy

1. Migration 0366 is applied: `/api/jobs?mode=buys8-check` in the database window answers `ok: true`.
2. After the next daily listing read (the day after the deploy at the latest), the collector's "security master" note ends
   "stopped listings: N new, ..." with N above 0. Then `buys8-check` shows `kept.listings` equal to the delisted stocks, ADRs and
   funds in `events` (kinds s, a, f), and most with a last close.
3. If the `sec-filings` switch is on, its next note says "N lists of companies that left the exchanges read for why", and
   `kept.listsRead` rises. If it is off, `listsRead` stays 0 and reasons come from older stored filings only.
4. The learn5-card note (learn1-ratings.yml, 23:03 UTC) holds "strict BUY with stopped companies graded (shadow): graded 0, waiting 0"
   until the strict BUY's first session in January; its first grade comes 20 sessions later.
5. The Sunday backup lists `listing_events` and `stopped_listings`.

## Not verified

- How many listings have left, how many closes are still held for them and the mix of reasons: these need the deployed route.
- Whether the `sec-filings` and `catalyst-filings` switches are on.
- How long the price reader goes on returning a stock that moved to over-the-counter trading.
- The fails files' layout and coverage: known from descriptions of them; no file was read and sec.gov was not contacted.
- The dates by which Tiingo's sample fills are the project's earlier estimate, not worked out again here.

## Next rounds

1. Read `buys8-check` a day after the deploy: the first real mix and the records with stopped names.
2. If the trial read is agreed: build it as registered, counts only.
3. m5-vol and the insider-cluster record keep rows open for ever when a company stops. New entries with a stop rule, if they matter.
4. After 100 explained companies (about spring), set the measured share beside buys3's bound.

Skipped as low value: a page for stopped companies, a new entry for each running record that leaves names out (the counts come
first), and warrants, units, rights, preferreds and notes.
