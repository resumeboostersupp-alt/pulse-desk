# Potential shortages on the Commodities tab, and the companies exposed: design note (phase 1, read-only)

2026-12-12. Owner: "Can you also add any potential shortages in the commodities tab and which companies stand to
benefit". Read against origin/main 865c1cb. No host was contacted for this note (see "Hosts" for why none needed to be).

## 1. What is stored today, per commodity, and for how long

Everything on the Commodities tab is a kv feed holding the newest answer only (`feed-cache.server.ts`); the few stores
with history are named. "Re-readable" means the source itself serves the history keylessly, so a backtest can rebuild
it without the site having kept it.

| Input | Store (key) | Covers | Kept | History at the source |
|---|---|---|---|---|
| Front-month price, changes, 52-week range | `feed:commod-prices` (Yahoo spark, 2y daily closes read, only the changes kept) | all 30 futures in `COMMODITIES` | newest | 10y daily, re-readable (the seasonality feed already reads it daily) |
| Daily close log | `supply-shock-closes` (kv) | the same 30 | from 2026-12-08, 400 sessions | as above |
| Futures curve (first four months, month ~1y out, roll yield) | `feed:commod-curve` | 30 | newest only | NONE: Yahoo drops expired months, so past curve shapes cannot be rebuilt free |
| Seasonality | `feed:commod-season` | 30 | newest stats | re-readable |
| Managed money, producers, swap dealers (CFTC Disaggregated) | `feed:commod-cftc` (3y of weeks summarised) + point-in-time store `observations` `cftc:<code>:prod-net-1w`, `open-interest-1w`, feature `hedging-pressure-pct-156` | 29 (no COMEX aluminium row) | kv newest; store grows weekly | 2006 on, re-readable (publicreporting.cftc.gov) |
| US crude, Cushing, gasoline, distillate stocks; refinery use | `feed:commod-eia-petroleum` (`WeeklyStat`: value, same-week 5y avg/min/max, year ago, 26 recent weeks) | CL, BZ, RB, HO | newest | 1980s on, re-readable (www.eia.gov history pages) |
| US gas in storage (EIA's own 5y average) | `feed:commod-eia-gas` | NG | newest week | weekly history page on the same host (not read today) |
| USDA WASDE US balance sheets: ending stocks, total use, stocks-to-use; beef and pork | `feed:commod-wasde` | ZC, ZS(+ZM, ZL), ZW/KE, CT, SB; LE/GF, HE | newest report: 3 marketing years | every past monthly text on the ESMIS page the reader already uses |
| USDA Crop Progress (condition, stages) | ESMIS keyless reader (`esmis-crop-progress.ts`) | corn, soybeans, winter wheat | newest (in season, Apr to Nov) | past weekly texts |
| NASS Quick Stats: quarterly grain stocks, prices received, hog and cattle inventories | `nass:*` kv (owner key, deployed server only) | corn, wheat, soybeans, cattle, hogs, milk | newest pull | API history |
| USDA cash prices (LMR) | `feed:commod-cash` | cattle, hogs, boxed beef, pork, dairy | newest | n/a |
| World Bank Pink Sheet (monthly) | `feed:commod-pink` | iron ore, nickel, zinc, tin, lead, aluminium, cobalt, coal, LNG, EU gas, urea, DAP, potash, palm oil, rice | last 13 months | workbook carries 1960 on |
| FAO Food Price Index | `feed:commod-fao` | food groups | 13 months | file carries history |
| US Drought Monitor (US area D1+), NOAA Niño 3.4 | `feed:sweep-usdm` (120 days), `feed:sweep-cpc-nino` | grains, softs, livestock (national, not crop-weighted) | 120 days / newest | re-readable |
| CPC 6-10/8-14 day outlooks | weather tab feed | NG demand | newest | no |
| Chokepoint transits, world oil | `feed:imf-portwatch`, `feed:jodi-oil` | crude, LNG, grain lanes | newest | partly |
| Supply-shock headlines by commodity and kind (strike, outage, export ban, sanctions, drought, frost, chokepoint...) | `supply-shock-store` (headlines 21 days; daily counts 130 days from 2026-12-08), forward record `supply-shock-forward` | 30 futures + fertiliser | since 2026-12-08 | none (collected forward) |
| Critical minerals: import reliance, top producer and share, export controls (USGS MCS 2026, hand-entered and dated) | `strategic-importance.ts` (static) | lithium, rare earths, antimony, graphite, uranium, nickel, cobalt, copper, zinc, boron | annual | USGS annual PDF |
| Strategic companies, government awards | `strategic-data.ts` (static), `strategic:usaspending`, `strategic:prices` | ~40 tickers | awards store grows | n/a |
| Stock closes | `closes_daily` (2y a stock, nightly), `screen_days` | every screened US stock | 2y+ | n/a |
| Real yields | `feed:commod-real-yields` | gold, silver | newest + year range | re-readable |

Not stored at all: uranium price (Yahoo's UX=F answers nothing), lithium/rare-earth/antimony/graphite/cobalt-daily
prices, helium and rare gases (neon, krypton, xenon), exchange warehouse stocks, freight indices, any days-of-supply
series, any stocks-to-use history beyond the three years inside one WASDE.

## 2. Indicators that can be computed now (no new host, no key)

1. Inventories against the same-week five-year range: crude, Cushing, gasoline, distillate (`WeeklyStat.vsAvg5`, and
   the place between `min5` and `max5`), natural gas (`GasStorage.total.vsAvg5`). Four energy markets + NG.
2. Stocks-to-use: corn, soybeans, wheat, cotton, sugar from WASDE, against the two prior marketing years in the same
   report (a short history; see 3b for the longer one). Beef and pork: ending stocks over use.
3. Curve shape: front-to-next and annualised 12-month roll yield for all 30 (backwardation depth). The CHANGE in
   depth needs a history the site does not keep: the new section starts its own daily snapshot (kv, forward only).
4. Price against its 52-week range and its speed (1-month change): all 30.
5. Positioning: managed-money net percentile over 3 years, producer net change (29 markets).
6. Supply shocks on file: the supply-shock store's 7-day shock and relief headline counts and its surge flag, by
   commodity, with the matched rules (export ban, strike, outage, sanctions, drought...). This is the "small port"
   the brief asks for: no new lexicon, the same stored tags. Counts started 2026-12-08, so the surge baseline (30 days)
   is not ready until early January; until then the raw 7-day count is shown and scored on a fixed scale.
7. Weather: US area in drought and its month change (grains, softs, livestock), Niño 3.4.
8. Producer concentration, US import reliance and export controls for the 10 critical minerals (static USGS figures,
   dated 2026-12-07).
9. Fertiliser and the metals without a future (nickel, zinc, tin, lead, cobalt, iron ore): monthly price against the
   year (Pink Sheet) and headlines only. No inventory figure exists free.

## 3. Indicators that need a new read

a. Days of supply (crude, gasoline, distillate) and gas-storage history: more series on hosts already read
   (www.eia.gov history pages, the reader's own `LeafHandler` address; series W_EPC0_VSD_NUS_DAYS,
   W_EPM0_VSD_NUS_DAYS, W_EPD0_VSD_NUS_DAYS as EIA names them, to be confirmed with one request each when the fixture
   is made). Public domain, weekly, same one-at-a-time reader, same refusal pause. NOT a new host. Proposed for stage A.
b. Stocks-to-use history (10 years, to say "the lowest since 2013/14"): past WASDE texts on the ESMIS library the
   WASDE reader already uses (usda.library.cornell.edu). One release every second year covers every year (each holds
   three), so five small requests once. Public domain. NOT a new host. Proposed for stage A as a one-off, slow backfill
   by the deployed reader (one old release per collector run), nothing from the builders' machine beyond fixtures.
c. World stocks-to-use (coffee, cocoa excluded, sugar, cotton, rice, palm oil, wheat, corn, soybeans): USDA FAS
   Production, Supply and Distribution (apps.fas.usda.gov/psdonline, keyless bulk CSV, public domain, monthly).
   NOT PROPOSED NOW: the source catalog records "usda.gov answered 403 to an earlier builder, so its pages were not
   asked again". apps.fas.usda.gov is another host under the same domain, and the house rule is not to go round a
   refusal by another address, so it was not contacted, its terms are unread, and it is an OWNER DECISION (D1 below).
d. Crop-weighted drought (share of corn/soy/wheat/cattle area in drought): USDA publishes it weekly from the Drought
   Monitor (agindrought.unl.edu, same university host family as droughtmonitor.unl.edu, which the site reads through
   usdmdataservices.unl.edu). Terms unread and no request made; it would replace the national figure for grains.
   Deferred: integrator's call, one robots/terms read first.
e. Official export-restriction notices: Federal Register documents are already read by the news pipeline
   (federalregister.gov) and reach the supply-shock store when a headline matches; no further read needed. Foreign
   governments' notices (China MOFCOM, Indonesia, India DGFT) have no stable machine-readable feed; they arrive as
   headlines only.

## 4. Not obtainable free and lawfully (said plainly on the page where a row would otherwise look empty)

- COMEX/NYMEX warehouse stocks and deliverable supply: cmegroup.com is refused everywhere. Never contacted.
- LME warehouse stocks and cancelled warrants: licensed data (LME market-data terms forbid redistribution); the free
  pages are delayed and for viewing only. Not proposed.
- SHFE/INE stocks: published weekly on the exchange's site with no stated reuse terms. Not proposed.
- ICE certified stocks (coffee, cocoa, cotton, sugar, OJ): ICE report centre, licensed. Not proposed.
- Baltic Dry and other Baltic Exchange indices: licensed. A proxy from data already read (the closes of listed
  dry-bulk shippers and the BDRY fund through the Yahoo reader) is context about equities, not a freight index, and is
  not put in the score.
- Uranium spot/term price (UxC, TradeTech): licensed. The page says no price is read; the mineral row carries USGS
  import reliance and the stored headlines, and the company map carries the listed trust and miners.
- Lithium, rare earths, antimony, graphite, gallium, germanium prices (Fastmarkets, SMM, Argus, Asian Metal): paid.
- Helium, neon and other rare gases: no public price; USGS publishes annual helium figures only. A static dated line.
- IMF Primary Commodity Prices: www.imf.org refused the site earlier (catalog); not asked.
- Lumber, oats, rice, milk, OJ inventories: no free series (the cards already say so).

## 5. Hosts checked against the refused list before proposing

| Host | On `refused-hosts.ts`? | Use here |
|---|---|---|
| query1.finance.yahoo.com | no | existing reader, no new request shape |
| www.eia.gov, ir.eia.gov | no | existing reader; 3a adds series on the same pages |
| usda.library.cornell.edu (ESMIS WASDE) | no | existing reader; 3b reads older releases |
| esmis.nal.usda.gov | no | existing crop-progress reader |
| publicreporting.cftc.gov | no | existing reader; the history test reads more years |
| usdmdataservices.unl.edu, www.cpc.ncep.noaa.gov | no | existing |
| thedocs.worldbank.org | no (data.worldbank.org is refused to the builders' machine: not used) | existing, deployed only |
| news.google.com | no | existing supply-shock reader, unchanged |
| apps.fas.usda.gov | not listed, but usda.gov is recorded as having answered 403 | NOT contacted; owner decision D1 |
| cmegroup.com | REFUSED everywhere | never |
| sec.gov | refused from the builders' machine | stage B's company basis is written from filings by name and section without fetching them here; the deployed reader may verify (see 7) |
| www.imf.org | recorded refusal | never |

Phase 1 contacted no host: every proposal for stage A is an existing reader on an existing host.

## 6. Stage A design: the tightness score

One row per market: the 30 futures, plus fertiliser, uranium and the other critical minerals as "limited evidence"
rows (their own table, because most parts are missing and a rank against crude oil would mislead).

Parts, each 0 to 100 (50 = normal, higher = tighter), each shown with its figure, date, source and age:

| Part | Reading | Scale (fixed before any outcome is seen) | Weight |
|---|---|---|---|
| Inventories | stocks vs same-week 5y average (energy) | 50 − 4 × (% vs average), clamped 0..100 (12.5% below = 100) | 30 |
| Stocks-to-use | this year's ratio vs the mean of the prior years on file (grains, cotton, sugar, meats) | 50 − 1.25 × (% vs prior mean), clamped (40% below = 100) | 30 (takes the inventories slot: a market has one or the other) |
| Curve | annualised front-to-12-month roll yield (falls back to front-to-next annualised) | 50 + 2.5 × (roll yield %), clamped (20% backwardation = 100) | 25 |
| Curve change | change in that roll yield over 20 sessions (own snapshot) | folded into Curve as ±10 points once 20 sessions exist; "collecting" until then | (in Curve) |
| Price | place in the 52-week range and 1-month change (the kept feed has no 3-month figure) | 0.5 × place×100 + 0.5 × (50 + 2.5 × 1-month %), clamped | 15 |
| Positioning | managed-money net percentile (3y) | percentile × 100 | 10 |
| Supply shocks | net shock headlines in 7 days (shock − relief), surge flag | 50 + 5 × net, clamped; +15 on a surge | 15 |
| Weather | US drought area and month change (crops, livestock) | 50 + (D1% − 30) + 2 × month change, clamped | 5 |
| Import reliance and producer concentration (minerals rows only) | USGS net import reliance, top producer's share, export control on file | mean of reliance % and top share %, +10 if a control is on file, clamped | 20 (minerals only) |

Score = weighted mean over the parts that have a figure (weights renormalised), shown with "n of m parts read". A row
needs at least three parts, or two including a physical one (inventories or stocks-to-use), to get a level word;
otherwise it is listed as "too little to say". Level words on fixed cut-offs: under 55 Normal, 55 to under 65
Tightening, 65 to under 75 Tight, 75 and over Shortage signals. A part older than its feed's age rule is dropped from
the score and shown as stale.

Per row: rank, score, level, one sentence built from the two parts furthest above 50 with their figures ("US crude
stocks are 6.1% below the five-year average for this week and the curve is backwardated by 8.2% a year"), what would
ease it (rule-based, from the same parts: a stock build, the curve moving to contango, relief headlines, rain), and
each input's age. Method fold: the table above, verbatim. The composite carries the Untested chip and its record line.

Positioning and price are "the market already agrees" parts, not physical evidence; the fold says so, and a row whose
score comes only from them cannot pass "Tightening".

### Registered tests (before any outcome)

- `2026-12-12-shortage-tightness-history`: on the history that can be rebuilt (2012 on): a HISTORY composite of
  the parts with history only (inventories for CL, RB, HO, NG from EIA; price; positioning from CFTC), same scales and
  weights renormalised, computed each Friday with only data released by then. Question: does the top third by score
  have a higher next-20 and next-60-session front-month return than the bottom third, and separately a higher realised
  volatility? Pass bar for direction: spread > 0 with t >= 2.0 (clustered by week) in both halves of the sample, after
  a 0.1% a side cost and with the roll handled by using returns of the continuous series only inside a contract month
  (roll days dropped and counted). Volatility is reported as a second, separate claim with its own bar. A shuffled-date
  placebo. The entry says plainly that the curve, stocks-to-use history, headlines and weather are NOT in this test.
- `2026-12-12-shortage-tightness-forward`: the full score as shown, recorded daily from the first deployed day; graded
  at 20 and 60 sessions; minimum 250 graded market-dates over at least 40 distinct weeks before any verdict.
Until one passes, every reading is "untested" and the wording stays descriptive.

## 7. Stage B design: who has moved with it

`data/commodity-companies.json`: per commodity, companies by role: producer/miner, equipment and services, royalty and
streaming, shipper/storage/pipeline, substitute, direct holding (commodity funds, flagged as funds), and "hurt"
(heavy consumers). Each link: ticker, name, role, SIC code, basis (the 10-K item and the words it rests on, e.g. "Item
1 Business: 'copper' named as principal product; segment 'North America copper mines'"), revenue share where the
filing states one (else null, never estimated), purity (pure play / mostly / diversified), ADR and fund flags, the
date checked.

Honesty about the basis: sec.gov cannot be read from the builders' machine, so the first file is written from
well-known public facts (SIC code and principal business), each link marked `basisStatus: "curated, filing wording not
yet verified by the reader"`. A deployed step (the existing SEC reader, at its own polite pace) checks that the
company's newest 10-K names the commodity and stores `verified: date, count of mentions`; the page shows "filing
checked" only after that. Links the reader cannot confirm in two filings are shown struck from the ranking, not
silently kept.

Measured sensitivity: from `closes_daily` and the commodity's stored closes: beta and correlation of daily log returns
over 250 sessions (and 60), with N and the window on screen, and the beta's standard error; needs 120 paired sessions
or it says "too few sessions". A description of the past, worded "has moved with". Rank = purity weight (pure 1.0,
mostly 0.7, diversified 0.4, fund 1.0) × max(0, correlation); weights in the fold.

Registered: `2026-12-12-shortage-producers-forward` (after the score crosses into Tight, do the mapped producers beat
their sector fund over the next 20/60 sessions after costs?) and a history twin on the HISTORY composite for energy
(XLE-relative), same bars as above. "Stands to benefit" appears as the owner's heading with the standing line "has
moved with; no test of what happens next has passed yet".

Also on each company's page: "Exposed to: copper (producer), has moved with it 0.6 (250 sessions)".

## 8. Stage C

Level-change alerts through the existing alert path; a Today line when a market moves to Tight or above; the
critical-minerals rows deepened from the strategic store (awards, import reliance, controls); the two tests' grading
on "How our calls are doing".

## 9. Owner decisions

- D1. USDA FAS PSD (world stocks-to-use for softs, rice, palm oil): the domain refused an earlier builder once. Allow
  the deployed server one polite read of its terms and robots page, or leave world balances out? Default: left out.
- D2. Crop-weighted drought (agindrought.unl.edu): same question, lower stakes. Default: the national figure stays.
- D3. Exchange warehouse stocks (LME, SHFE, ICE): only by a paid licence. Default: none; the page says so.
- D4. The heading. The owner's words are "stand to benefit"; the tested wording is "has moved with". Default: heading
  "Who has moved with it (and who is hurt)" with the owner's phrase in the sub-line and the untested badge.
