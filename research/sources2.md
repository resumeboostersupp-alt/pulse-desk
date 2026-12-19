# sources2 round 2: more free sources, ranked by decision value (2026-12-19)

Owner, verbatim 2026-12-19: "Continue upgrading all of our data. Also look for new sources and upgrade everything".
Brief: `briefs/sources2-brief.md` (+ RELAUNCH-COMMON "Value first"). Round 1 of this brief (2026-12-14) is
`research/sources2-candidates.md`; nothing judged there, in `free-data-sources-2026-12.md`, `sources4-verdicts.md`,
`media5-sources.md`, `media6-sources.md` or `marketstack2-inventory.md` is surveyed again here, only cited.
No key entered, no account made, no terms accepted. Samples kept in `~/.config/pulse-desk/research/sources2r2-data/`.

## Plain words first

- The site already reads about 230 hosts. Almost every area of the brief is already read: Treasury FiscalData (TGA,
  debt, MTS, DTS taxes, interest, exchange rates), Census indicators (trend-chart files), EIA (petroleum, gas storage,
  grid, retail fuel), CFTC COT (disaggregated + TFF, incl. CME bitcoin/ether), FINRA short volume, short interest and
  the weekly ATS/OTC file, Fed H.4.1/H.8/H.10, NY Fed rates/repo/SOMA, ECB, BoE, BIS, Nasdaq Trader symbol files and
  halts, NYSE and Nasdaq Reg SHO lists, OCC daily option volume, Manifold, PredictIt, Smarkets, eight crypto venues,
  mempool.space, DefiLlama, the TFTC bitcoin-ETF flow file, NWS/NCEI/NBM weather, nflverse and the other sports feeds.
- The one new source with clear buy/sell value is **Coin Metrics Community** (keyless, CC BY-NC 4.0, allowed for this
  personal site with credit): bitcoin and ether **exchange inflows/outflows, coins held on exchanges, MVRV** (market
  value over realised value) and active addresses, daily, back to 2010. The site has none of these today.
- The second is the round-1 carry-over **House roll-call votes** (clerk.house.gov, US government work): the record
  that settles "Will the House pass ..." questions, as the Senate file already does for the Senate.
- The biggest data gap found is not a new source: five collector steps have been held since 2026-12-08 by the
  api.nasdaq.com refusal. Two of them (company growth figures) are already replaced by the SEC route; earnings-beat
  grading and analyst targets have no free lawful replacement (owner decisions below).
- Honesty: nothing new is shown to beat a market. New figures carry "untested" until a registered test says otherwise.

## Requests from this machine

User-Agent `PulseDesk-sources-check/1.0`, no personal data; one robots/terms check and at most one or two samples a host.

| Host | robots / terms | Sample | Result |
|---|---|---|---|
| community-api.coinmetrics.io (new) | robots 404 (no rules, JSON 404 body); docs: "available to the community under the Creative Commons license" (CC BY-NC 4.0), "API key is not required", limit "10 requests per 6 seconds" per IP (first-hand, kb.talostrading.com/coinmetrics, the docs' new home) | `/v4/timeseries/asset-metrics?assets=btc,eth&metrics=...` 200, 36 rows; catalog-v2 200 (31 daily community metrics each for btc and eth, incl. FlowInExUSD, FlowOutExUSD, SplyExNtv, CapMVRVCur) | **usable** (non-commercial + credit) |
| api.finra.org (read) | already read keyless (otcMarket group) | `fixedIncomeMarket/corporateMarketBreadth` and `corporateMarketSentiment` POST: **401 "Failed to authenticate"** | needs a FINRA API credential: owner step; not a refusal |
| clerk.house.gov (new; round 1 robots 404 = no rules) | US government work | `/evs/2026/roll001.xml` 200 application/xml, 95 KB (vote metadata + totals + 435 members) | **usable** |

## Verdicts, ranked by decision value

Value = does it sharpen a buy/sell call, a bet edge or a figure's freshness. "Built" = in this round's patch.

| # | Source | Decision it changes | Verdict |
|---|---|---|---|
| 1 | **Coin Metrics Community** (BTC, ETH: exchange in/out flow USD, supply on exchanges, MVRV, active addresses, fees) | Crypto buy/sell: net coins leaving or reaching exchanges and how far price sits above holders' cost (MVRV) are the standard on-chain reads; the site had none | **BUILT (stage B1)**: collector job (feeds lane, once a day, one request), table `outside_asof` with as-of times, Data status row, Bitcoin panel figures, as-of read for models. History test registered before any outcome (stage C). |
| 2 | **House roll-call votes** (clerk.house.gov `/evs/<year>/roll<NNN>.xml`) | Politics bets: "Will the House pass X" settles on these votes; the card can say "passed 218-214 on <date>" | **BUILT (stage B2)**: incremental reader (new numbers only), kept copy, outside reference on House bill questions, Data status row |
| 3 | api.nasdaq.com replacements (held since 12-08: cheap growth, growth any, analyst-insider, options flow, grade earnings beat) | Stock buy/sell inputs | Not a new source. Growth figures: already read from SEC company facts ("sec figures" step); the two held steps are leftovers. Options flow: Alpaca chains carry no open interest per contract in the snapshot used. Earnings beat needs estimates: only Alpha Vantage EARNINGS (owner's key, 25 a day, shared with the calendar) - **owner decision**. Analyst targets: no free lawful source - **owner decision** (Finnhub/FMP keys). |
| 4 | FINRA TRACE corporate market breadth / sentiment | Credit breadth as a risk-on/off read | Key needed (401 above): **owner step** (a free FINRA API account). Not built. |
| 5 | EIA Short-Term Energy Outlook (api.eia.gov `steo`, keyed host already read) | Gas/oil bets | Low: monthly forecast; the site already reads the futures curve by month and EIA weekly retail prices, which move a weekly gas bet more. Skipped. |
| 6 | Fed commercial paper rates (DDP release CP, www.federalreserve.gov read) | Funding stress | Low: the site already shows SOFR/repo/OFR stress and the Chicago Fed NFCI; CP spread adds little. Skipped. |
| 7 | NY Fed Corporate Bond Market Distress Index | Credit stress | Low freshness: published monthly (last Wednesday), per NY Fed's 2022 release (second-hand). Skipped. |
| 8 | Fed Z.1 | Household allocation | Quarterly, months late. Skipped. |
| 9 | BEA API (apps.bea.gov read for the calendar) | GDP/PCE detail | Needs a free UserID (key): **owner step**. GDPNow/NY Fed nowcast already cover the bet. |
| 10 | Census EITS API | Retail sales etc. | Already read via the trend-chart files; the API wants a key (free-data-sources-2026-12.md). No change. |
| 11 | FINRA margin statistics (www.finra.org, monthly xlsx) | Leverage sentiment | Monthly, three weeks late. Skipped (not contacted). |
| 12 | Cboe daily options statistics | Put/call | Data lives on cdn.cboe.com (refused); the site computes put/call from OCC daily volume. Not contacted. |
| 13 | ETF flows from issuers' holdings files | Fund flows | iShares/SSGA terms forbid (free-data-sources-2026-12.md); BTC ETF flows already read (TFTC). Not contacted. |
| 14 | Other prediction markets (Manifold, PredictIt) | Bet consensus | Already read. Metaculus and Betfair refused. No new venue with enough volume and clear terms. |
| 15 | Other crypto exchanges (Gemini, Bitstamp) | Prices | Eight venues already read; Bitstamp needs a commercial licence; Gemini adds nothing new. Not contacted. |
| 16 | blockchain.com charts, Glassnode, Etherscan | On-chain | mempool.space covers hash/fees; Glassnode paid; Etherscan free tier may not be shown to users. Coin Metrics (row 1) covers the rest. |

## Freshness notes for the integrator (not built here; owned by the data-audit builders)

- /api/health 2026-12-19 19:46Z: OECD SDMX "not answered for 11 days", VoteHub 36 h, Pyth Pro refused 5 days.
- Four forward-test kinds 100% voided last week (after-hours-snap, c4-explode, c5-cal, nfl-injury-benefit).

## Owner decisions

1. Earnings-beat grading from Alpha Vantage EARNINGS (shares the 25-a-day key with the earnings calendar).
2. A free FINRA API account for TRACE corporate breadth (row 4); a free BEA UserID (row 9).
3. Analyst targets: no free lawful source; a paid key is the only route.

## Stage C: the registered history test of the two on-chain readings (2026-12-19)

Entry `2026-12-19-sources2-onchain-history`, committed (af8d3049) and its scorer committed before the one fetch and
run. Coin Metrics Community history, 10,147 rows in 2 requests (bitcoin 2010-07-18 on, ether 2015-08-08 on), kept at
`~/.config/pulse-desk/research/sources2r2-data/onchain-history/` with its SHA-256 in `src/lib/onchain-history-results.ts`.

| Member | Early (to 2022), signed Z | Held-out (2023 on), signed Z | Bar | Placebo share held-out |
|---|---|---|---|---|
| M1 net coin off exchanges / market value, 30 days | 1.49 (BTC IC 0.14 n 141, ETH 0.04 n 89) | 0.21 (BTC -0.06, ETH 0.10; n 47 each) | 2.24 both | 0.37 |
| M2 MVRV (expected: lower before better months) | -0.38 (wrong way) | 2.12 (BTC IC -0.21, ETH -0.23) | 2.24 both | 0.012 |

Verdict **NO EDGE**. MVRV came close on the held-out years only and went the wrong way before; the flow reading has
nothing held-out. The other 29 sample phases (report only): M2 held-out median 1.63 (range 0.58 to 2.54), M1 held-out
median -0.41. The panel says "no tested edge" with the id; no score uses either reading on this evidence.
