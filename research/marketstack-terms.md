# Marketstack: the plan that was bought, its terms, and what the site may do with it

Read 2026-12-09 (marketstack2 round). Owner, 2026-12-09: "I put in the marketstack api key I bought a plan so it has a
lot of data" and "I'm on the 49.99 plan". Every quote below is from the provider's own pages, read without a key. No
keyed request was made from a builder's machine; what the key can really do is settled by the probe on the deployed
server (`/api/jobs?marketstack=probe`, section 6).

## 1. Pages read

| Page | Answer |
|---|---|
| https://marketstack.com/pricing | 200 |
| https://marketstack.com/faq | 200 |
| https://marketstack.com/billing-overages-documentation | 200 |
| https://marketstack.com/edgar | 200 |
| https://marketstack.com/documentation (redirects to docs.apilayer.com, "API Endpoints v1 (legacy)") | 200 |
| https://docs.apilayer.com/marketstack/docs/api-documentation | 200 |
| https://docs.apilayer.com/marketstack/docs/getting-started.md | 200 |
| The published v2 API definition (OpenAPI 3.0, "Marketstack" version 2.0.0, linked from the "API Endpoints v2" page) | 200 |
| https://www.ideracorp.com/legal/APILayer (the legal hub marketstack.com/terms redirects to) | 200 |
| "Apilayer Master Software as a Service Subscription Agreement" (PDF, version 082523ns, 6 pages, from that hub) | 200 |
| https://www.ideracorp.com/Legal/APILayer/Marketplace-Terms-of-Use | 200 |

## 2. The plans, as listed on the pricing page

| | Free | Basic | Professional (bought) | Business |
|---|---|---|---|---|
| Price a month | "$0" | "$9.99" | "$49.99" | "$149.99" |
| Requests a month | "100 Requests / mo" | "10,000 Requests / mo" | "100,000 Requests / mo" | "500,000 Requests / mo" |
| Each request past that | none | "+ 0.003996 each" | "+ 0.0019996 each" | "+ 0.00119992 each" |
| History | "1 Year History" | "10 Years History" | "15+ Years History" | "15+ Years History" |
| Use | "Non-Commercial Use" | "Commercial Use" | "Commercial Use" | "Commercial Use" |
| End-of-Day Data, Splits & Dividends, Stock Tickers Info, 2700+ Stock Exchanges Info, Currencies & Timezones, HTTPS Encryption | yes | yes | yes | yes |
| IEX Intraday Data (US), Stock Market Index, Bonds, ETF Holding | no | yes | yes | yes |
| Real-Time Updates, Real-time Stock Market Prices, Commodity Prices, Commodities History Prices | no | no | yes | yes |
| Company Ratings, Company Statements, Company Details, Company Concepts, Company Facts | no | no | no | yes |

"Real-Time Updates: Intraday data with data frequency intervals below 15 minutes (15min), like 1min, 5min, 10min."

### Overage: why the site stops at 80,000

The overage page: "When you reach your API calls limit, we will charge you a small amount for each new API call", and
"it is your responsibility to review and monitor for the plan's usage limitations. You are required to keep track of
your quota usage to prevent overages." Notices go out "at 75%, 90% and 100% of your monthly quota". The provider does
not cut the key off at the limit: it bills. So the site counts every request in its own database before making it and
stops at 80,000 in a calendar month (`src/lib/marketstack.ts` HARD_STOP; `marketstack.server.ts` takeUnits).

### What one request costs

- v1 documentation, the `symbols` parameter: "Each symbol consumes one API request. Maximum: 100 symbols".
- v2 definition, both fund endpoints: "ETF API endpoints apply a call-count multiplier of 20 toward your usage quota".
- v2 "Getting Started": "The API allows up to 5 requests per second"; pagination "defaults to 100 results per page
  (max: 1,000)". The v2 pages do not repeat the per-symbol line and state no maximum number of symbols.
- Commodities endpoints: "Rate limit for 1 API call per minute is enforced on this endpoint."

The owner's brief assumed 100 symbols for one request. The provider's own (older) page says otherwise, so the site
counts the dearer reading (one a symbol) until the probe and the dashboard show which is true. Under that count every
US listing after every session (about 13,000 x 22 = 286,000 a month) does NOT fit the plan; the budget in section 7
is sized for it. If a request turns out to be one whatever it carries, one call switches the count and the whole US
list fits (about 130 requests a session).

## 3. The licence

### What the pages say

- Pricing page, Professional: **"Commercial Use"**. (Free: "Non-Commercial Use".)
- Documentation overview: "Built for developers creating financial applications, market dashboards, analytics tools,
  and trading platforms that need reliable access to global market data."
- FAQ: "This universal format allows for easy integration into any platform, application, or website that can make
  HTTP GET requests."
- FAQ, on where the data comes from: "Stock market data provided by the marketstack API is licensed and sourced from
  multiple high-authority market data providers around the world. Stock market data from United States exchanges is
  licensed and sourced from Tiingo, Inc. out of New York City, USA."
- Master SaaS Subscription Agreement, section 2(a): Apilayer grants "a limited, non-exclusive and non-transferable ...
  right and license during the Subscription Term to access and use the Licensed Material".
- Section 1(e): "'Licensed Data' means data made available to the Customer via the Licensed Software."
- Section 6(f), the only clause about the data: "Customer acknowledges that Apilayer is not responsible for the
  availability of, content of, or accuracy of Licensed Data."
- Section 5(a): "Customer shall not reproduce the SaaS Services or the Licensed Material ... except as provided in
  this Agreement." ("Licensed Material" is defined as the software and its documentation, not the data.)
- Section 2(a), third parties: use "shall extend to use by third parties under a written agreement with Customer to
  provide outsourcing services for Customer's own internal business operations".
- Section 10, on ending: the customer must "cease access to and use of the SaaS Service and purge any Licensed
  Software ... destroy the Licensed Documentation". Stored data is not named.
- Section 9(a): "In no event will Customer publish or disclose the results of any testing or performance
  specifications of the SaaS Services without Apilayer's express prior written consent."

### What the pages do not say

No clause was found, in any page read, that: allows or forbids showing prices on a public site; grants or forbids
passing the data on (redistribution, sublicensing of data, bulk export); requires a credit line or a link; limits how
long data may be stored; or passes on a condition from Tiingo or an exchange.

### The reading the build follows

| Question | Reading | Why |
|---|---|---|
| Commercial use | Allowed | The plan's own label. The site no longer depends on being non-commercial for this source. |
| **Showing figures and charts on the site's pages** | **Allowed, with the source named** | The plan is for commercial use, the documentation names "market dashboards" and "any platform, application, or website" as the purpose, and the agreement has no clause against it. It is not spelled out as a right in the agreement: see the owner decision below. |
| Passing the data on (a download, a CSV, an API of Marketstack rows) | **Not offered** | Nothing grants it; the licence is to "use", is "non-transferable", and third-party use is limited to outsourcers for the customer's own operations. |
| Storage | Allowed while subscribed | No limit is stated. If the plan is ever cancelled, stop showing and ask the provider before keeping the store. |
| Credit | Not required; given anyway | Every shown figure is labelled "Marketstack, end of day". |
| Real-time or intraday prices on a page | **Not built** | Exchanges and IEX set their own display rules for real-time prices, and nothing here passes those rights on. Design note in section 8. |
| Publishing an accuracy table that names Marketstack | Internal for now | Section 9(a) bars publishing "the results of any testing" of the service without consent. The accuracy totals go to the owner's health page and this research folder, not to a public page. |

**Owner decision 1.** The display reading rests on the plan's label and the documentation's stated purpose, not on a
sentence that says "you may display". One email to Marketstack support settles it for good: "We are on the
Professional plan. May we show end-of-day prices, charts, dividends and splits from the API on our public website,
labelled with your name? May we keep the history we have stored?" Until then the build shows figures (after the
accuracy gate) and offers no download. If the owner would rather wait for the answer: `/api/jobs?marketstack=display&name=research`
makes everything research-only with one call.

## 4. Endpoints in the v2 definition and where each stands

| Endpoint | Plan (pricing page / definition) | Used for |
|---|---|---|
| `/v2/eod` (`symbols` required, `date_from`, `date_to`, `limit` up to 1000, `offset`, `sort`) | all | daily rows after each session; 15-year history |
| `/v2/splits`, `/v2/dividends` | all | stored with each history |
| `/v2/tickerslist`, `/v2/exchanges` | all | the directory, once a month |
| `/v2/indexlist`, `/v2/indexinfo`, `/v2/bondlist`, `/v2/bond` | Basic and up | stored for later tabs |
| `/v2/etflist`, `/v2/etfholdings` | Basic and up; counted 20 each | 30 funds a month, stored for a later tab |
| `/v2/commodities`, `/v2/commoditieshistory` | Professional and up; one request a minute | stored for later tabs |
| `/v2/stockprice` ("Real-Time Stock Price ... Availability: Professional plan and above ... not a streaming endpoint; poll it") | Professional and up | probe only; design note |
| `/v2/intraday*` (IEX; intervals under 15 minutes "only supported if you are subscribed to the Professional Plan or higher") | Basic and up | not used |
| `/v2/companyratings` | Business | not on this plan |
| EDGAR: `/v2/cik_code`, `/v2/company_name`, `/v2/submissions`, `/v2/company_facts`, `/v2/concept/...`, `/v2/frames/...` | The pricing page lists "Company Details", "Company Concepts", "Company Facts" under Business only | the probe asks `/v2/cik_code` once, last, to see; a 403 writes it down as not on the plan |

Errors (Getting Started): 401 `unauthorized`; 403 `function_access_restricted` "Endpoint not available on your current
plan"; 404; 406 `data_not_available`; 429 `too_many_requests` "Monthly request quota exceeded" and `rate_limit_reached`.

History depth: the definition says of the ticker endpoint "Data is available from 2000 onwards for most major tickers";
the plan says "15+ Years History". The site asks for 15 years.

Tickers that no longer trade: no page read says whether they are served. The EOD endpoint's note says it covers
"over 500,000 tickers" and names NASDAQ, PINK, NYSE, NYSE ARCA, OTCQB and BATS, and US data comes from Tiingo, whose
own store keeps delisted tickers. The probe asks for one (Lehman Brothers, 2008) and records the answer. If it comes
back, a survivor-free history that may be SHOWN becomes possible, which Tiingo's own licence does not allow.

## 5. What is not on the Professional plan

Company Ratings and the company/EDGAR data (Business, $149.99). A larger plan would add those and 500,000 requests a
month, which is what "every US listing after every session" needs if requests are counted per symbol.

## 6. The probe

`/api/jobs?marketstack=probe` makes at most eight requests, counted like any other: a week of rows for two symbols in
one request; how far back one old ticker goes; a delisted ticker; one page of the tickers directory; one ticker's
dividends; its splits; the real-time price endpoint; one EDGAR endpoint (last, because a refusal rests the host for an
hour). It keeps facts only (field names, dates, counts, the usage headers the provider sent), never a price and never
the key, and its summary says how to settle the per-symbol question against the dashboard's count.

## 7. The month's budget (Professional; stop at 80,000)

Counted one a symbol (confirmed on 2026-12-12: a request for 83 symbols took 83 from Marketstack's own count), with
about 13,000 US listings and 60 foreign listings. The 15-year history is a one-off, so the lanes have two sizes
(re-sized 2026-12-12; the first sizes were 32,800 / 24,800 / 12,000, which would have taken six and a half months
to fetch the history):

| Lane | While the history is being fetched | After |
|---|---|---|
| Daily | 24,000: about 1,030 most-traded US names and the 60 foreign listings after every session | 44,000: about 1,940 US names and the 60 |
| Catch-up | 16,000: the other 11,970 US listings every 17 sessions (each read brings every session since the last) | 26,400: the other 11,060 every 10 sessions |
| History | 32,000: 15 years of daily rows, splits and dividends for about 5,333 tickers a month, most traded first (about two and a half months for the whole list) | 1,600: new listings only |
| Later tabs | 3,200 | 3,200 |
| Directory | 800 | 800 |
| Probe | 16 | 16 |
| Unspent | 3,984 | 3,984 |

The switch is made by itself: "after" begins when fewer tickers wait for a history than the small lane reads in a
month (266). The health page says in one sentence how many US listings get every session's close and how often the
rest come round (`updates`).

Counted one a request: all 13,000 US listings after every session (about 2,900 a month) and half the cap for history
(about 6,600 tickers a month).

Besides the month's stop: 3,333 a day, 40 requests a minute, a twentieth of each lane's month a day, 14 requests a
collector pass, and the provider's own count is believed over the site's if its headers carry one.

## 8. Real-time quote: design note only

`/v2/stockprice?ticker=` returns one last trade ("price", "trade_last", "currency") per request. As a fourth live
source for the price check it would be asked only for the name on screen, at most once a minute a name, from a lane of
its own (a few thousand a month), never polled across a list. Not built: showing a real-time price needs the
exchange's or IEX's display terms, which the pages read do not pass on, and Alpaca's IEX feed already covers it under
the owner's key.

## 9. Live findings, 2026-12-12 (the first probe on the deployed server, 8 requests)

| Asked | Answer |
|---|---|
| A week of daily rows, two symbols in one request | on the plan: 14 rows; fields include `adj_close`, `split_factor`, `dividend` |
| How far back one old ticker goes | first row 1996-12-12, 7,547 rows: about 30 years, more than the plan's "15+" |
| Tickers directory | on the plan: 683,580 tickers in all; a page of 1,000 held 829 on US venues |
| Dividends, splits | on the plan; dividends carry payment, record and declaration dates and `distr_freq` |
| "Real-Time Stock Price" (`/v2/stockprice`) | answered, but its `trade_last` was 2026-05-08 17:00: seven months stale. **Nothing is built on it and it is no longer asked.** Section 8's design note is withdrawn. |
| A ticker that no longer trades | **Not a source for companies that are gone.** Lehman Brothers (2008) answered 422. Then a registered test on 2026-12-30 asked for twenty US companies gone since 2012 (`2026-12-30-rise2-gone-companies-price-test`): 15 answered 422, 2 came back empty, 3 answered (Heinz, SunEdison, the old Hertz shares), 1 was full by the rule. A few old names are served, so "none" would be wrong; too few to use. A name in the stored directory does not mean its prices are served. Tiingo's research sample (shown nowhere) is the only source known to hold them. |
| An EDGAR endpoint | 403: **not on this plan** (Business only, as the pricing page lists). No longer asked. |

Headers on every answer: `x-quota-limit: 100000`, `x-quota-remaining` (99,573 after the probe), `x-ratelimit-limit-second: 5`.
The provider's count runs by the plan's billing month, not the calendar month. The site keeps `x-quota-remaining` from
every answer, shows it on health beside its own count, and stops when the provider's count reaches 80% of the plan,
whatever its own count says.

Per symbol or per request: the first probe could not tell. The probe now asks one single-symbol request and then two
requests for three and four symbols; a drop of one each time in `x-quota-remaining` switches the count to "request"
by itself, a drop of three and four keeps "symbol", and the evidence is kept on health (`countedPer`).

### What went wrong on the first run, and the fix

The reader went through the site's shared polite queue, which rests a host for an hour after any 403 and answers
later requests itself. EDGAR's real 403 (one endpoint not on the plan) therefore stopped everything, and the reader
read the queue's own answers as Marketstack's: it wrote "exchanges" and then "eod" down as not on the plan and counted
requests that never left the server. Fixed 2026-12-12:

- Marketstack is asked directly, one request at a time, by its one reader. A 403 is read: only a body that says
  `function_access_restricted` marks an endpoint, and it marks that endpoint alone, with no pause. Any other 403
  (a firewall, an empty body) marks nothing and rests the step for a day.
- Nothing is counted unless a request is about to leave; a resting or refused step counts nothing.
- A state kept by the first build has its marks and pause dropped once, by itself; `/api/jobs?marketstack=clear`
  does the same by hand. There is no longer a host hold to lift.

## 10. Second live run, 2026-12-12: empty histories, foreign listings, exchanges

What the run showed: 20 history reads, 1 stored and 19 empty; 4 of the 60 foreign listings priced; "0 exchanges".

### The cause of the first two: the spelling of a symbol

Found from Marketstack's own two published ticker lists (linked from its end-of-day documentation, read on
2026-12-12, no key): `supported_tickers_2.csv` (120,406 rows) and `v2_eod_tickers_finnworlds_tiingo.xlsx`
(512,378 rows of ticker and exchange MIC).

- Version 2 does not spell a foreign listing `SYMBOL.MIC` as version 1 did. Of London's 36,628 tickers 34,662 end
  `.L` and 254 end `.XLON`; Xetra is `.DE`, Paris `.PA`, Amsterdam `.AS`, Zurich `.SW`, Tokyo `.T`, Hong Kong
  `.HK`, Korea `.KS`, Taiwan `.TW`, India's NSE `.NS`, Australia `.AX`, Toronto `.TO`, Copenhagen `.CO`, Oslo
  `.OL`, Stockholm `.ST`, Madrid `.MC`, Milan `.MI`. Only 10 of the site's 60 foreign listings exist at all in the
  old form (which is why 4 had a price); all 60 exist in the suffix form.
- The history queue starts with the 60 foreign listings (they sort first), so the 20 tickers read were all foreign:
  the empties were the wrong spelling, not a fault in the dates or the paging. No US listing's history had been
  asked for yet.
- A US class share, preferred or warrant is spelled with a hyphen: `BRK-B`, `BF-B`, `BAC-PQ`. 11,099 US tickers
  in the list carry a hyphen and none a dot. The build asked for `BRK.B`.

### The fix

- Listings are asked for in the listed spelling (`askForms`): suffix for foreign, hyphen for US; the site's own
  name for the listing is unchanged. The old spelling is kept as a fallback only.
- A history read whose first page has no rows (or answers 404, 406, 422, or an error body) is tried again before
  the ticker is called empty: the plainest request there is (no dates, newest first, paged backwards to the start
  of the window), then that request in the other spelling. Each try is one counted request; a quota or pause in
  between leaves the ticker in the queue, never "empty".
- Every request of an empty read is kept (asked spelling, the address without host or key, status, error code,
  row count) and shown on health under `history.whyEmpty`, with a tally of reasons.
- The work list is rebuilt once by itself in the new spellings, which takes back "empty" and "failed" verdicts
  reached under an old spelling. `/api/jobs?marketstack=history-again` does that for every empty or failed ticker.
- Foreign listings are asked for in a request of their own, so an answer row that names only `SAP` cannot be read
  as the US listing.

### "0 exchanges"

Left over from the first run's fault: the exchange list was skipped as "not on this plan" and the month's cursor
had already moved on to the tickers when that mark was dropped. A month that has passed the list with nothing
stored now reads it again, once; if rows come that cannot be read, the note says which fields they had
(`directory.exchangeNote` on health).
