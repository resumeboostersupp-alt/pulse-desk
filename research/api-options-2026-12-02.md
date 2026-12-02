# More data for Pulse Desk: what to add (checked 2026-12-02)

This note pulls together four research reports written on 2026-12-02: clean history, real-time data, stock-picking signals, and wider market context. It is written for the desk's owner and for the engineer who will connect the sources.

Nothing here was bought, signed up for or connected. No keys were entered. The researchers made only a few test requests to free public addresses.

**One rule covers almost everything below.** Pulse Desk is a public Vercel page. Nearly every source here is licensed for personal use only, or forbids passing the data on. Before any of it is shown on screen, the desk needs a sign-in that only the owner can pass. Otherwise the data may only feed back-end scores that the page never displays. Even a source that is free to use can still have this rule.

---

## 1. The short answer: what to sign up for

Only the owner can do these steps. That means creating the account, paying, and pasting the key into Vercel's environment settings. The engineer cannot do them.

| Source | What it gives the desk | Monthly cost | Who must act |
|---|---|---|---|
| **Sharadar Bundle, Full History, personal licence** (buy from sharadar.com) | Prices that include delisted stocks, back to Dec 1997. Raw, split-adjusted and fully adjusted closes. Fundamentals "as first reported", dated by filing. Insider trades, 13F holdings, 8-K events, S&P 500 membership history. | $69 a month, or $499 a year (about $42 a month). Source: https://sharadar.com/pricing | Owner: buy it, create the key, paste it into Vercel. Engineer: run a one-time bulk load from a local machine into Neon. |
| **Alpaca Market Data, Algo Trader Plus** | Real-time US stock trades and quotes from every exchange. Pre-market and after-hours bars. Options (OPRA) quotes. A news stream. Halt and price-band messages. Raw or adjusted prices on request. | $99 a month. The Basic tier is free but uses IEX only. Source: https://docs.alpaca.markets/docs/about-market-data-api | Owner: open the account and paste the key. Live streaming also needs a small always-on relay, or a browser connection that shows the key in the page. |
| **SEC EDGAR contact setting** (`SEC_CONTACT`) | Unlocks free SEC data: fundamentals as first reported, share counts, buybacks, Form 4 insider trades, fails-to-deliver, 13F. | $0 | Owner: set a name and contact email as `SEC_CONTACT` in Vercel. |
| **Databento CME Standard** (only if futures matter) | Live and historical CME futures (ES, NQ, CL, GC, ZN) from the exchange feed. 16+ years of top-of-book history. | $199 a month from 2026-06-22. Source: https://databento.com/pricing and https://databento.com/blog/updates-to-subscription-pricing | Owner: account and key. Needs a relay; this is the hardest source to wire. |
| *Alternative to Sharadar:* **EODHD ALL-IN-ONE** | One API for daily prices (30+ years), delisted US tickers from about 2000, intraday, and global coverage. No confirmed as-first-reported fundamentals. | $99.99 a month, or $83.33 a month billed yearly ($999.90). Source: https://eodhd.com/pricing | Owner, only if chosen instead of Sharadar. |
| *Alternative to Alpaca:* **Massive (formerly Polygon.io) Stocks Advanced** | Real-time US stocks, 20+ years of history, websockets, financials and ratios. Individual use only. | $199 a month. Source: https://massive.com/pricing | Owner, only if chosen instead of Alpaca. |

**Suggested total:** Sharadar ($42 to $69) plus Alpaca Plus ($99) comes to about $141 to $168 a month. Databento adds $199 only if futures matter.

The reports agree that none of the real-time feeds fixes survivorship bias or point-in-time fundamentals. That takes a separate history dataset such as Sharadar.

---

## 2. Free sources to connect now, no account needed

Ranked by value. "Answered" means a researcher sent one test request on 2026-12-02 and got data back.

### 1. FINRA consolidated short interest
- **Adds:** real short interest for every listed and OTC stock, twice a month. It includes shares short, the change since the last report, average daily volume and days to cover. Today the desk has only daily short *volume*.
- **Answered:** `GET https://api.finra.org/data/group/otcMarket/name/consolidatedShortInterest?limit=1` (and `?limit=2`). A POST with a filter on `settlementDate` also worked without a key. Sorting needs an exact settlementDate match, so filter by date and then page through.
- **Format:** two reports got JSON; the context report got CSV. The format probably depends on the request headers. This is not confirmed.
- **Limits:** 1,200 requests a minute per IP and up to 5,000 records per answer, per developer.finra.org/docs (signals report). The context report did not find the limits.
- **History:** FINRA says about 5 years rolling, with exchange-listed coverage from June 2022. But the first record returned was dated 2020-04-15. The two facts do not fully match.
- **Look-ahead risk:** records carry the settlement date, not the publication date. FINRA publishes several business days later, and the exact gap is not confirmed. Store the date the desk first saw each record.
- **Licence:** the signals report read FINRA's "Developer API – Specific Terms – Equity Data (12-2022)". It allows non-commercial personal use, and passing data on only to end users for their own non-commercial use. The other two reports did not read the terms.
- **Effort:** easy. One settlement date per run is about 20,000 rows, paged at 5,000.

### 2. Nasdaq Trader halts feed
- **Adds:** every trading halt and volatility pause in US-listed stocks today, with reason code, halt time and resume times. Codes T1 (news pending) and H10 (SEC suspension) flag likely losers.
- **Answered:** `GET https://www.nasdaqtrader.com/rss.aspx?feed=tradehalts` returned 82 items.
- **Limits:** none published. Poll every 1 to 2 minutes from the server. Browser access (CORS) is unconfirmed.
- **History:** a rolling daily list. Save the rows to build history.
- **Licence:** terms for automated use not checked.
- **Effort:** easy.

### 3. Free crypto derivatives data
- **Adds:** liquidations, a second venue for open interest and predicted funding, and a second order book beside Coinbase.
- **Answered:**
  - OKX liquidations: `GET https://www.okx.com/api/v5/public/liquidation-orders?instType=SWAP&uly=BTC-USDT&state=filled`
  - Kraken Futures ticker: `GET https://futures.kraken.com/derivatives/api/v3/tickers/PF_XBTUSD` (mark price, open interest, funding rate and predicted funding)
  - Kraken spot depth: `GET https://api.kraken.com/0/public/Depth?pair=XBTUSD&count=2`
- **Not tested:** Bybit's public `allLiquidation.{symbol}` socket, which pushes every 500 ms. Its URL and limits were not on the page read.
- **Limits and terms:** Kraken limits unconfirmed; exchange terms not checked.
- **Effort:** easy.

### 4. SEC EDGAR (free, but needs the `SEC_CONTACT` value)
- **Adds:**
  - Fundamentals as first reported. Every fact in data.sec.gov company facts carries a `filed` date. Do not use the `xbrl/frames` endpoint, because restatements leak into it.
  - Share-count change and buybacks.
  - Form 4 insider trades, live from each company's submissions file, plus quarterly data sets from 2006.
  - Fails-to-deliver from 2004 (zip files).
  - 13F holdings from 2013 (zip files).
- **Rule:** at most 10 requests a second, with a User-Agent that gives a name and contact email.
- **Not confirmed:** sec.gov refuses the research machine, so no request was sent. Whether SEC answers Vercel's servers is unknown. The reports also differ on this. The clean-history report lists SEC EDGAR as already connected. The context report treated sec.gov as off limits and pointed to Finnhub for insider data instead.
- **Effort:** medium. The files are large, and the zips must be unpacked on the server.

### 5. Nasdaq analyst, ownership and calendar pages (api.nasdaq.com, already used by the desk)
- **Answered:**
  - `/api/analyst/AAPL/estimate-momentum`: consensus now, a week ago and a month ago, with counts of upward and downward revisions. This is the only free estimate-revision signal found.
  - `/api/analyst/AAPL/ratings`
  - `/api/company/AAPL/insider-trades`
  - `/api/company/AAPL/institutional-holdings`
  - `/api/quote/AAPL/short-interest?assetClass=stocks`: about one year of twice-monthly rows.
  - `/api/calendar/dividends?date=2026-12-03`
  - `/api/ipo/calendar?date=2026-12`
- **Not tested:** a splits calendar, assumed to exist by analogy.
- **Point-in-time:** no. Each answer is a current snapshot. Save one a day to build history.
- **Licence:** nasdaq.com/legal limits use to "personal, non-commercial". Owner-only display.
- **Risk:** these are not official APIs and could change or start blocking. No published rate limit.

### 6. TreasuryDirect auctions
- **Adds:** upcoming and completed Treasury auctions. After results come out: high yield, bid-to-cover and the bidder split. A weak auction is a rates event the desk does not carry.
- **Answered:** `GET https://www.treasurydirect.gov/TA_WS/securities/upcoming?format=json` (8 upcoming securities).
- **Not tested:** `/TA_WS/securities/auctioned`.
- **Fiscal Data alternative:** `auctions_query` on api.fiscaldata.treasury.gov answered, but its newest row was from 2026-10-22 with no high yield. It looks behind.
- **Note:** the researcher sent three requests to this host, one more than allowed.

### 7. DefiLlama
- **Adds:** chain TVL and stablecoin supply, a crypto risk-on gauge.
- **Answered:**
  - `api.llama.fi/v2/historicalChainTvl/Ethereum` (from 2017)
  - `stablecoins.llama.fi/stablecoincharts/all?stablecoin=1`
- **Refused:** defillama.com/docs/api answered 403. The researcher used api-docs.defillama.com instead.
- **Limits:** rate limits not stated.

### 8. Ken French Data Library
- **Adds:** daily and monthly factor returns and industry portfolios, so the desk can split a stock's return into market, size, value and momentum.
- **Access:** zip files from mba.tuck.dartmouth.edu. Not downloaded. Newest month shown: September 2026.
- **Licence:** unconfirmed.

### 9. GLEIF
- **Adds:** legal-entity IDs and parent links.
- **Answered:** `api.gleif.org/api/v1/lei-records?filter[entity.legalName]=Apple Inc.`
- **Licence:** CC0, not re-read today.
- **Priority:** low on its own.

### Other free sources, not tested
- **Interactive Brokers stock-loan files:** borrow fee and shares available, by FTP as user `shortstock`. Not tested, because it would be a file download.
- **Atlanta Fed Market Probability Tracker:** rate odds from SOFR options. File location unconfirmed.
- **Open Source Asset Pricing:** 212 published signals, for offline research only.

---

## 3. Free sources that need a free key

### OpenFIGI
- **Adds:** maps tickers, CUSIPs and ISINs to one stable ID, so a renamed or delisted stock stays joined.
- **Without a key:** 25 mapping requests a minute.
- **With a free key:** 250 a minute.
- No daily caps (openfigi.com/api/documentation). Requests are POST, so none were tested.

### Finnhub (a free key already exists)
- **Adds:** insider transactions and insider sentiment, analyst recommendations, price targets and upgrades/downgrades, company news, IPO, split and dividend calendars. It also has a socket with real-time forex and US trades.
- **Unclear:** which endpoints are free. The pricing pages did not render. Sources disagree on whether insider trades are free. Estimates, price targets and upgrades look paid.
- **Limits:** about 60 calls a minute and 50 socket symbols.
- **Reports disagree:**
  - The real-time report says the key "is already used" in `src/lib/outside/finnhub-earnings.ts`.
  - The signals and context reports say that reader is written but **not wired**, and its own note says "DO NOT WIRE" because the page is public.
  - Check the file before relying on either.
- **Paid plans (search snippets, unconfirmed):** $49.99, $129.99 and $199.99 a month for market data. All-in-One is listed at $2,500 a month (finnhub.io/pricing).

### Alpha Vantage NEWS_SENTIMENT (existing key)
- **Adds:** news with time stamps and sentiment per ticker.
- **Catch:** it shares the existing 25-a-day allowance. Whether this endpoint is free, and how far back it goes, is unconfirmed.

### Alpaca Basic (free)
- **Adds:** IEX-only real-time data for 30 socket symbols, and 200 REST calls a minute.
- A free way to test Alpaca before paying for Plus.

---

## 4. Looked at and rejected

**Paid history and price feeds**
- **Norgate Data** ($630 a year Platinum; $787.50 Diamond; https://norgatedata.com/stockmarketpackages.php): excellent delisted data, but there is no web API. It is a Windows-only desktop updater, so it cannot feed Vercel. The signals report had this only as unconfirmed; the clean-history report confirmed it at https://norgatedata.com/ndu-faq.php.
- **Tiingo Power** ($30 a month or $300 a year; https://www.tiingo.com/about/pricing): a cheap upgrade, but delisted coverage is unconfirmed and the licence forbids display. It does not fix survivorship.
- **Alpha Vantage Premium** ($49.99 to $249.99 a month; https://www.alphavantage.co/premium/): an independent check against CRSP found its adjusted prices inconsistent, and it has no point-in-time data.
- **Financial Modeling Prep** (Starter $29, Premium $69, Ultimate $139 a month, from search snippets only): the site refused with 403, so nothing could be confirmed.
- **Intrinio Individual** (about $150 a month, third-party figure): poor value next to Sharadar, with no outside display allowed.
- **QuantConnect Morningstar data:** usable only inside QuantConnect's platform.
- **Twelve Data Pro** ($99; https://twelvedata.com/pricing): mostly overlaps Alpaca, Finnhub and Massive.
- **Massive Starter ($29) and Developer ($79):** delayed 15 minutes. These prices come from third-party pages and are unconfirmed.

**Databento: the reports disagree**
- The clean-history report lists "US Equities Standard" at $199 a month with 16+ years of history, and calls it overkill for history needs.
- The real-time report says Databento US Equities is listed at $4,000 and calls it too expensive. It says $199 is the CME (futures) and OPRA Standard price.
- Check https://databento.com/pricing before deciding.

**Options and news services**
- **Tradier:** real-time options greeks need a Tradier brokerage account. It has no history for expired options.
- **Unusual Whales API:** last published prices were $150 and $375 a month (May 2025, unconfirmed now). Only worth it if ready-made flow alerts beat computing them from Alpaca options data.
- **Marketaux** ($29 to $199 a month; marketaux.com/pricing): sentiment and ticker tagging are not stated.
- **Coinglass** ($29 to $299 a month; coinglass.com/pricing): no free tier. The free OKX and Kraken endpoints cover much of the same ground.
- **Benzinga:** the pricing page refused with 403.

**Free but not usable**
- **Stocktwits:** its terms (revised 2026-07-10) forbid automated access.
- **OpenInsider:** HTML scraping with no terms found. The SEC data sets are cleaner.
- **iborrowdesk.com:** the connection failed.
- **Ruled out by host rules:** FRED and ALFRED, CME FedWatch, Wikimedia pageviews, GDELT, and the BLS schedule pages.
- **Google Trends:** no official free API was found.

---

## 5. Open questions and unconfirmed facts

**Licence and display**
- **Licence for display:** can personal-licence data be shown on a private, owner-only site? Sharadar's terms do not address this; Alpaca, EODHD and Finnhub display terms are unconfirmed. The safe reading is to put it behind an owner-only sign-in.

**Prices and plan contents**
- **Sharadar price:** the reports disagree.
  - The clean-history report read $69 a month or $499 a year straight from sharadar.com/pricing.
  - The signals report could not reach Nasdaq Data Link's price page. It quoted a secondhand $39 a month, or $299 to $399 a year, for the prices dataset alone.
  - The sharadar.com figure is the first-hand one.
- **Sharadar details:** whether its date key is exactly the filing date, and its rate limits. Both unconfirmed.
- **EODHD:** whether its fundamentals are as-first-reported (not confirmed, so treat them as restated). Whether daily rows carry both raw and adjusted closes. Which plans include delisted data. EODHD prices also differ between sources: the clean-history report read $99.99 or $83.33 a month yearly; the signals report saw promotional prices of $53.99 and $89.99.
- **Alpaca:**
  - Which plan includes the overnight feed and the news stream.
  - Whether it allows only one socket per feed (forum sources only).
  - Whether delisted stocks are fully covered.
  - Production halt messages need a talk with Alpaca sales.
- **Massive:** whether its history includes delisted stocks and point-in-time fundamentals. Its Starter and Developer prices.

**Free sources**
- **FINRA short interest:** exact publication lag after settlement, and the true start of its history (2020 data was returned, but FINRA's note says June 2022 for exchange-listed stocks).
- **SEC EDGAR:** whether SEC answers requests from Vercel's servers.
- **Nasdaq pages:** rate limits and how long these unofficial endpoints will last.
- **TreasuryDirect:** what time of day auction results appear (about 1:00 pm ET is assumed, not checked).

**Real-time wiring**
- **Always-on relay:** a Vercel function cannot hold a live connection open. Any streaming feed needs one of three routes:
  - A small always-on relay. The reports suggest about $5 a month for a small server; this is not verified.
  - A browser connection, which shows the key to anyone who opens the page.
  - Polling from the 30-minute collector.

**Gaps no source fills**
- **ETF flows:** no free, clean source was found.
- **Point-in-time analyst estimate history:** no free source has it. Saving Nasdaq's estimate snapshots daily from now on is the practical route.
