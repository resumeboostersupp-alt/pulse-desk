# options2: a free, allowed source for "Big and unusual calls today" (2026-12-14)

Owner, 2026-12-14: "Yes look for another free source". The table read Nasdaq's option chains; api.nasdaq.com refused
the server on 2026-12-08 and the site does not go around a refusal, so the table has been frozen since.

Rule for a "yes": the source's terms and robots allow an automated reader; no new account, key or accepted terms; no
paid plan. Never contacted for this survey: api.nasdaq.com and every nasdaq.com host, cdn.cboe.com, www.theocc.com,
cmegroup.com, and every host in RELAUNCH-COMMON / refused-hosts.

## Verdicts

| Source | What it has | Verdict | Why |
|---|---|---|---|
| **Alpaca market data, indicative options feed** (data.alpaca.markets, with the owner's existing key; open interest from paper-api.alpaca.markets) | Per contract: bid/ask (indicative), last trade (15 min late), the day's volume (dailyBar), IV and greeks; previous day's open interest from the contracts list; historical daily option bars since February 2024 | **CHOSEN** | Already in use on the deployed site (the option chain view reads it; CONTINUE.md: "SPY option chain loads live from Alpaca"). The key exists (names ALPACA_KEY_ID / ALPACA_SECRET_KEY, checked by name only; nothing printed). Alpaca's plan page (docs.alpaca.markets/docs/about-market-data-api, read 2026-12-14): Basic gets the "Indicative Pricing Feed" for options, 200 historical API calls a minute, historical data limited only to the "latest 15 minutes". No new account, terms or payment. Limits, stated on screen: quotes are indicative (derived from OPRA, not the consolidated quote), trades and so volumes are 15 minutes late, open interest is the previous day's. |
| Yahoo Finance options (query1/query2.finance.yahoo.com/v7/finance/options/{SYM}) | Full chains with volume and open interest | **NO** | One probe from this machine 2026-12-14: HTTP 401 `{"code":"Unauthorized","description":"Invalid Crumb"}`. Reading it needs a session cookie and a crumb taken from Yahoo's consent flow, which is getting around an access control. Its robots.txt (both query1 and query2, read the same day) is `User-agent: * / Disallow: /`. Not used. (Note for the integrator: the same robots line covers the site's existing spark reads on query1; not changed here, outside this brief.) |
| Marketstack | EOD and intraday stock prices, splits, dividends, tickers, exchanges | **NO** | No options endpoint at all (its endpoint list, docs.apilayer.com/marketstack/docs/api-endpoints-v1, read 2026-12-14). Marketstack is stocks6's; nothing touched. |
| Alpha Vantage (key held) | REALTIME_OPTIONS, HISTORICAL_OPTIONS | **NO** | Both marked "this is a premium API function" on its documentation page (read 2026-12-14). The free key does not cover them. |
| Finnhub (key held) | /stock/option-chain | **NO** | A premium endpoint; the free key does not cover it. |
| Massive (Polygon) options | Free "Options Basic" EOD aggregates, 5 calls a minute | **HOLD (owner decision)** | Needs a new account and terms (on hold already in owner-api-keys-checklist.md: free plan non-commercial). |
| Tradier | Chains with greeks | **HOLD (owner decision)** | Needs a brokerage account; data may not be passed on (sources4-verdicts). |
| MarketData.app, EODHD, Intrinio, Barchart, Unusual Whales, Cboe LiveVol | Chains or trade tapes | **NO / HOLD** | Paid, or a new account. A trade-by-trade tape stays paid (options-unusual.ts PAID_TAPES). |
| Cboe delayed quotes, OCC, CME, Nasdaq | | **REFUSED** | Not contacted (brief). |

## What the rebuilt table shows (from Alpaca)

Per flagged contract, with the read time and the source on every row:
- volume against open interest (volume / previous day's open interest);
- volume against the contract's own average: today's volume / its mean daily volume over the prior 20 sessions,
  from Alpaca's daily option bars (sessions with no bar count as zero, from the contract's first bar in the window);
  null and said so when the bars are not answered;
- premium in dollars, ESTIMATED: volume x mid x 100 (the last price when there is no two-sided quote);
- strike against spot (strike / spot - 1) and expiry (date, days left);
- where the last trade sat against the quote (a hint, no tape).

Flags (written before any outcome, same thresholds as the Nasdaq table where they overlap): volume at least 3x open
interest with at least 500 contracts; at least 5x the contract's 20-session average with at least 250 contracts and at
least 5 sessions of history; estimated premium $250k+ (whale $1M+).

Budget: the most-traded underlyings first (ordered by each one's total option volume at its last read, the fixed liquid
list and OCC's busiest names seeding the order), at most 8 underlyings a pass inside the "options flow" step's 25
seconds, each re-read at most every 2 hours in market hours and once per session otherwise. A pass makes about 1 + 3 to
6 requests per underlying (prices once; chain pages; open interest pages; one bars request for up to 40 candidates),
far inside the plan's 200 a minute. The table says how many underlyings were read out of how many ranked.

Refusals: 401/403/429 from the chain host pauses every Alpaca chain read (the shared "options-alpaca-pause" the chain
view and the options step honour); a refusal from the contracts host pauses only open interest
("options-alpaca-oi-pause"); a 403 on the bars endpoint pauses only the averages ("options-big-bars-pause", 24 hours)
so a plan gap there never stops the chains.

## Honesty

Context, not a direction claim. The options lean (calls) passed before costs only and did not pass after a 0.5% cost
(research/models-6-9-summary.md). No new test is registered here: the rows are display only, in no score, labelled
untested. The Nasdaq forward test 2026-12-07-big-calls-forward is left exactly as registered (its source is Nasdaq; it
writes nothing while Nasdaq refuses). Any future test on these Alpaca rows must be registered before its first outcome.
