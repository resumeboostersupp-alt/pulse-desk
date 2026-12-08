# Buying signals across stocks, assets and events: what the research says, what we already tested, what to test next

Research only, 2026-12-08 (owner: "do research and identify every buying signal across events stocks and assets and
factor it in to our modeling"). No code, no test, no outcome was computed for this file. The proposed tests are in
`research/signal-register-proposals-2026-12-08.json`. They are **not** in `research/register.json`: models4, betsmodel
and swing append them (unchanged, or as amended before any data is read) before any outcome is looked at.

Read with: `research/register.json` (172 entries at 4c0dc53) and the verdicts the site computes from the results files
(`src/lib/test-ledger.ts` `verdictFor`, run over every entry for this file), `research/backend-plan-2026-12-08.md`
(backend-plan.patch), and the models4, edgeaudit, betsmodel and swing briefs.

---

## 0. Plain words first

1. **Most published stock-picking signals do not survive as something a small account can use.** The academic record
   agrees with our own record. Across 97 published signals, returns were about 26% lower out of sample and about 58%
   lower after publication (McLean and Pontiff 2016). About two-thirds of 452 anomalies fail a plain t > 1.96 once tiny
   stocks are handled properly (Hou, Xue and Zhang 2020). After trading costs, the average anomaly earns about 4 basis
   points a month (Chen and Velikov 2023). On this site, 15 French-library sorts, 8 published "best evidence" signals, 8
   short-horizon signals and 34 price rules were tested as "a top tenth that beats the market since 2001". None of them
   gave a usable edge after costs on survivor-free data. The only rule-sweep passes (wildest tenth, down 50%, long-run
   losers, strong-after-a-down-month) ran on survivor-only data, and survivor-only data flatters exactly those rules.
2. **Where research and our record both say prediction is realistic:** (a) **how big** a move will be (volatility,
   earnings-move size, squeeze-type big-move odds: several of our tests passed); (b) **prediction-market questions that
   have an independent reference price**: devigged sportsbooks, weather forecasts with a station bias correction (passed),
   options-implied crypto distributions, and Fed futures; (c) a **few slow, cheap-to-hold cross-asset signals** with
   long, replicated records: industry or sector momentum, currency carry, coin momentum among large coins, and commodity
   term structure. Direction for a single stock over days to weeks is close to a coin flip. Our record says the same:
   indicators, Drivers, the header readings, the 5-day outlook and boosted trees all showed no edge.
3. **Folklore to keep off the site as a "signal"** (section 5). Buying what members of Congress buy (we tested it 5
   ways; the research also finds nothing since the STOCK Act). Turn-of-month and pre-FOMC drift (gone after about 2006
   and 2015). The S&P 500 inclusion pop (gone). 52-week highs, TA crossovers, "altseason"/BTC dominance, weekend and
   halving effects in crypto, buying cheap longshots on Kalshi/Polymarket, and following a bet's price trend.
4. **Top 25 to test next** (section 4). Eight are event tests for betsmodel, ten are stock tests for models4 and swing,
   and seven are asset tests. Each has a fixed universe, point-in-time inputs, label, cost, baseline, pass bar, power
   estimate and test family. The three highest-scoring: a **probability** test of weather buckets against the Kalshi
   price (distinct from the failed "likeliest range" pick test), **sector-ETF momentum**, and **weekly momentum among the
   20 largest coins**.
5. **Data gaps** that block the strongest stock signals: insider Form 4 history (SEC host, an owner decision), a stored
   history of futures curves, funding and basis, daily option-chain summaries (implied-volatility spread and implied
   borrow), sportsbook snapshots with timestamps, and a survivor-free stock universe. Section 6 lists them for feeds3.

No advice anywhere: these are research tests. A signal shows on a tab as anything more than "context, untested" only
after its registered test passes after costs, as the site already requires.

---

## 1. Method

- **Sources.** Peer-reviewed papers and working papers (NBER, SSRN, FEDS, BIS, arXiv), the big replication projects
  (Hou-Xue-Zhang; Jensen-Kelly-Pedersen; Chen-Zimmermann's Open Source Asset Pricing, which the site caches as decile
  portfolios), decay studies (McLean-Pontiff; Chen-Velikov; Martineau; Greenwood-Sammon; Kurov et al.), and practitioner
  data where no academic source exists (marked as such). One web search per claim. Sites that refused were not
  retried. Figures not confirmed from a primary page are marked "(summary)": they came from a search abstract or a
  secondary write-up, so check the paper before quoting them on the site.
- **Our record.** The verdict for each related register entry, as the site computes it now (`verdictFor`), plus the
  key figure from its results file.
- **Data coverage.** Checked against `src/lib/sources.ts` (SOURCES_USED, SOURCES_MISSING), the readers in `src/lib`,
  `data/cache/` and the migrations. Coverage legend:
  **HAVE** = stored with history long enough to backtest; **FWD** = read now but only the latest copy is kept or the
  history starts recently (forward tests only, until the phase-4 observations/facts store keeps history);
  **GAP** = not read; **REFUSED** = the host refused this machine (never contacted).
- **Score** (section 3) = Evidence after decay (0-3) x Data coverage (0-3) x Horizon fit for a retail user (0-3) x
  Build cheapness (1-3), so 81 is the maximum. Evidence is cut to 1 when our own clean test of the same design failed,
  and a failed design is not proposed again unchanged. Every proposal says what is different from the earlier test.

---

## 2. The catalog

Each entry gives: **Def** (formula) · **H** horizon · **U** universe · **Effect** (where reported) · **Decay/OOS** ·
**Replication** · **Costs/capacity** · **Data** (and coverage) · **Ours** (our prior result).

### 2.1 Stocks: price-based

**S-MOM 12-1 momentum.** Def: r(t-12,t-1), rank cross-section, long top decile, hold 1 month. U: US common stocks.
Effect: about 1%/month long-short, 1965-89 (Jegadeesh and Titman 1993, JF 48:65). Decay/OOS: holds out of sample and
abroad (Asness, Moskowitz and Pedersen 2013, JF 68:929). Crashes after market rebounds (Daniel and Moskowitz 2016, JFE
122:221). Replication: replicates in HXZ, JKP and Chen-Zimmermann (Mom12m). Costs: turnover about 60-70%/month in deciles.
Most of the profit is in the short leg and small stocks. Data: HAVE (Yahoo bars, survivors only; OSAP deciles
survivor-free). Ours: French top decile since 2001 showed **no edge** (equal t 0.4/0.4; value t 0.5/1.2), though it held
1927-2026. On survivor-only data it "holds" (factor-results t 2.59/2.40), which is flattered. B1-B3 rule sweep: NO
EDGE. Picks boosted trees: plain momentum +1.77%/mo on the holdout but not judged. **Do not re-propose single-stock
12-1.**

**S-INDMOM industry momentum.** Def: industry r(t-6,t) or r(t-12,t-1), long top industries. H: 1-6 months.
Effect: industry momentum explains much of stock momentum (Moskowitz and Grinblatt 1999, JF 54:1249). Decay:
weaker after 2000 but positive. Implementable with sector ETFs at low cost. Replication: IndMom in Chen-Zimmermann
reproduces. Data: HAVE (French 30/49 industries cached for volshare/trend-age; sector ETFs via Yahoo). Ours: never
tested at the industry/ETF level. B16 (stock against its own sector) and IndRetBig (Hou 2007 lead-lag) are different
signals, and both failed. **Proposed (#2).**

**S-RESMOM residual momentum.** Def: 12-1 sum of FF3 residuals scaled by residual sd (Blitz, Huij and Martens 2011,
JEF 18:506). Ours: OSAP ResidualMomentum, VW t 1.0/-0.1 since 2001, **no edge seen**. Not re-proposed.

**S-STR short-term reversal (1 month / 1 week).** Def: -r(t-1 month), or weekly. Effect: Jegadeesh 1990 (JF 45:881)
and Lehmann 1990 (QJE 105:1). Decay: the raw monthly effect has largely vanished in large caps after costs.
Industry-adjusted weekly reversal survives better (Da, Liu and Schaumburg 2014, Mgmt Sci 60:658). In crypto it pays
mostly in thin pairs (Bianchi, Babiak and Dickerson 2022, JBF 142). Costs dominate: it is a liquidity-provision
premium. Ours: French reversal1 since 2001 no edge; B5 rule sweep NO EDGE; STreversal not run. Weekly, industry-adjusted,
liquid-names-only is untested. **Proposed (#14), with a low prior.**

**S-52WH 52-week high.** George and Hwang 2004 (JF 59:2145). Ours: High52 no edge; B7/B8 no edge (negative point
estimates). **Folklore for this site.**

**S-LRREV long-run reversal.** De Bondt and Thaler 1985. Ours: French reversal60 no edge; B17 passed on survivor-only
data, which flatters exactly this rule. Not proposed; see survivorship note in section 5.

**S-MAX lottery/max effect.** Bali, Cakici and Whitelaw 2011 (JFE 99:427). Ours: h6 max-effect **did not pass** (sign
reversed on today's listings).

**S-LOWVOL low volatility / betting against beta.** Ang et al. 2006 (JF 61:259); Frazzini and Pedersen 2014 (JFE
111:1). Decay: the effect lives in the short leg and microcaps. Long-only alpha is weak after costs. Ours:
lowvar-alpha **did not pass** (alpha t 0.92 first half). French variance/beta: no edge; B11 negative. **Do not promote
as a buy signal.** Its use is risk (smaller drawdowns), and derisking-matched-risk could not tell that apart from
holding less stock.

**S-TA technical indicators** (MA crossovers, RSI, MACD). Brock, Lakonishok and LeBaron 1992 found trading-rule
profits. Sullivan, Timmermann and White 1999 (JF 54:1647) show these do not survive data-snooping correction after
1986. Ours: indicator-direction-baselines, ticker-header-readings, drivers-readings and drivers-weighted all
**did not pass**. **Folklore for direction.**

### 2.2 Stocks: earnings and analysts

**S-SUE post-earnings drift.** Def: SUE = (EPS_q - EPS_{q-4}) / sd(of that change, 8q). Long top decile 60 days.
Effect: Bernard and Thomas 1989. Decay: drift gone in non-microcaps by about 2006 (Martineau 2022, CFR 11:613);
contested by a 2001-2024 replication (Subrahmanyam, summary). Ours: OSAP EarningsSurprise no edge (VW t 0.9/0.1);
pead-history did not pass (9 months only, 600 large caps; underpowered); entry-after-earnings-gap did not pass. **Not
re-proposed as drift.** The event-window variants (#7 and #10) are different.

**S-ANNRET earnings-announcement return** (Chan, Jegadeesh and Lakonishok 1996). Ours: OSAP AnnouncementReturn EW
first half t 4.3, second 0.8, so **no edge seen** (decayed).

**S-EAP earnings-announcement premium.** Def: stocks expected to announce in the coming window earn more than
non-announcers (Frazzini and Lamont 2007, NBER w13090; Barber, De George, Lehavy and Trueman 2013, JFE 108:118,
global). H: the announcement week/month. Decay: smaller but present in later samples (summary). Costs: one round trip
per quarter. Data: HAVE (Nasdaq earnings calendar dates, Yahoo bars; announcement dates are known in advance).
Survivorship is a caveat until the Tiingo research path is used. Ours: untested (earnings-week-swing was VOID on a
volume gate; it tested the range, not return). **Proposed (#10).**

**S-REV analyst revisions / recommendation changes.** Ours: AnalystRevision no edge (EW t -2.1); ChangeInRecommendation
untested but in the same family. Low priority.

**S-BEAT earnings-beat streaks.** Ours: earnings-beat **passed** for P(beat) (z 4.96/5.13). That is a probability of
beating, not a return. The price reaction is mostly priced in: entry-after-earnings-gap did not pass.

**S-STRADDLE options underprice the earnings move.** Def: ATM straddle bought 3 days before the report, held to the
announcement. Effect: +3.34% average (Gao, Xing and Zhang 2018, JFQA 53:2587), against negative straddle returns at
other times. Concentrated in small and volatile names. Data: FWD (Alpaca implied move, Nasdaq chains). Ours:
catalyst-size-history **passed** (rank correlation 0.323 against 0.299 for the median past move); catalyst-range
coverage passed in part (earnings weeks break ranges: 57% against 83%). **Proposed (#7)** as a size statement
(realized against implied), never a trade.

### 2.3 Stocks: fundamentals (value, quality, investment, accruals, issuance)

**Value** (B/M; Fama and French 1992), **gross profitability** (Novy-Marx 2013, JFE 108:1), **operating profitability
and investment** (Fama and French 2015, JFE 116:1; Cooper, Gulen and Schill 2008), **accruals** (Sloan 1996),
**net share issuance and buybacks** (Pontiff and Woodgate 2008; Ikenberry, Lakonishok and Vermaelen 1995), and the
**Piotroski F-score** (2000). Replication: all reproduce in OSAP; most survive in JKP's global sample (JKP report about
82% of 153 factors replicate globally; the US-OLS figure is lower, summary). Decay: post-2005 net expected returns near
zero for the average anomaly (Chen and Velikov 2023, JFQA 58:968). Value had a lost decade (2007-2020). Data: HAVE
(French and OSAP portfolios; SEC company facts at firm level, read on the deployed site; REFUSED from this machine).
Ours: French top decile since 2001: value, earnings, cash flow, dividend, profit, investment, accruals, issuance were
**all no edge** (equal and value-weighted). PS (Piotroski) no edge. Picks engine and ridge/boosted-tree composites did
not pass. **Not re-proposed as single sorts.** The only differently-designed test worth running is #9 (a composite
chosen only on pre-2001 evidence and judged after 2001), because combining signals is where the replication
literature finds the most robust gains, and our 8-signal composite was "real but not usable" (EW t 5.1/3.3).

### 2.4 Stocks: corporate events

**Insider buying (clusters; opportunistic vs routine).** Def: opportunistic = an insider without a same-calendar-month
trading pattern in the prior 3 years. Long stocks with opportunistic buys, 1 month. Effect: 82 bp/month value-weighted
(180 bp equal-weighted, summary) for opportunistic; routine about 0 (Cohen, Malloy and Pomorski 2012, JF 67:1009;
data 1986-2007). Clusters of several insiders are stronger (Seyhun 1998; Lakonishok and Lee 2001, RFS 14:79). Decay:
the post-2008 effect is smaller but positive in later work (summary). Costs: concentrated in small caps; filed within 2
business days since 2002 (SOX). Data: GAP at history scale (Form 4 read per symbol on view; SEC hosts REFUSED from this
machine; insider-filings.server.ts says "facts for display only"). Ours: untested. **Proposed (#11)**, gated on an
owner decision for the history source.

**Congress trades.** Pre-STOCK-Act claims of +1%/month for senators. Post-STOCK-Act: House buys underperform by 26 bp
over 6 months, consistent with random picking (Belmont, Sacerdote, Sehgal and Van Hoek 2022, JPubE 207). Trades follow
public recommendations and retail sentiment (Chen and Sacerdote 2026, NBER w35041). Leaders after ascension are the
exception (Wei and Zhou, NBER w34524; small n). Ours: congress-trades, clusters, fast-filers, sells and self-directed
all **did not pass** (main: -0.76% vs SPY over 60 sessions, t -2.02); member-persistence too few. **Folklore. Do not
re-propose.**

**Buybacks (announcements).** Ikenberry et al. 1995 (JFE 39:181): +12% over 4 years after open-market repurchase
announcements. Decay: much smaller after 2000 (Fu and Huang 2016, Mgmt Sci 62:964, summary). Data: GAP (no 8-K parser; SEC
REFUSED). The balance-sheet version (issuance) failed here. Not proposed.

**Dividend initiations.** Michaely, Thaler and Womack 1995 (JF 50:573): post-initiation drift of about +7.5% over a
year. Later work finds it weaker and size-concentrated (Boehme and Sorescu 2002, JF 57:871). Data: HAVE-ish (Yahoo chart
`events=div` gives dividend history per ticker; an initiation is the first dividend after 2+ years without one). Ours:
untested. **Proposed (#24), low prior.**

**Index inclusion.** The S&P 500 addition effect fell from about 7.4% in the 1990s to under 1% (Greenwood and Sammon
2025, JF 80:657). **Folklore now.**

**Spin-offs.** Cusatis, Miles and Woolridge 1993 (JFE 33:293): spun-off firms beat over 3 years. Later evidence is mixed
and concentrated in takeover targets (McConnell and Ovtchinnikov 2004, summary). Data: GAP (no free structured spin-off
list). Not proposed.

**IPO lockup expiry.** Field and Hanka 2001 (JF 56:471): about -1 to -2% abnormal return around the expiry, larger for
VC-backed IPOs. Persistent because it is a supply event, but small, and shorting is needed to use it. Data: GAP (IPO
dates from Nasdaq's IPO calendar on api.nasdaq.com, a host already read; expiry is usually IPO + 180 days). Not in the
top 25: it is a short-side, small-effect event. Useful as **context** ("lockup ends in N days").

### 2.5 Stocks: short selling, lending, flow

**Short interest.** High SI ratio predicts low returns (Desai et al. 2002; Boehmer, Huszar and Jordan 2010). Ours: OSAP
ShortInterest **real but not usable** (EW second half t 3.6, VW negative). Days-to-cover (Hong, Li, Ni, Scheinkman and
Yan 2016): **h1 did not pass** (-0.12% over 10 sessions). Squeeze scores pass for **big moves either way**
(squeeze-rebuilt passed; placebo-v2 passed; marks 25% falls too). Not re-proposed for direction.

**Borrow fee / option-implied borrow.** Fees predict returns. The fee itself is the "shadow dividend" that options-based
short signals pick up (Engelberg, Reed and Ringgenberg 2018, "Short-Selling Risk", JF 73:755; Drechsler and Drechsler 2014, NBER w20282;
Muravyev, Pearson and Pollet 2022, JF 77:1787: the implied fee predicts realized fees and returns better than
alternatives). Data: GAP for direct fees (paid). Implied borrow can be backed out of put-call parity on our Nasdaq/Alpaca
chains: FWD. **Proposed (#16)**, as an "expensive to short" warning with a test.

**FINRA daily short volume.** Daily short-sale volume predicts next-days' returns negatively: short sellers trade on
short-lived information (Diether, Lee and Werner 2009, RFS 22:575, 2005 Reg SHO data). The FINRA ratio mixes in
market-maker shorting, which makes it noisy. Decay: unknown on post-2020 FINRA files. Data: HAVE (1,382 daily files
since 2021-05 in data/cache/squeeze-shortvol). Ours: used inside squeeze scores (passed for move size), never alone
for direction. **Proposed (#12).**

**Retail order flow.** Sub-penny-improved marketable retail imbalance predicts the cross-section over the following
weeks (Boehmer, Jones, Zhang and Zhang 2021, JF 76:2249). About half of that is persistence and liquidity provision.
Aggregate flow does not predict the market. Data: GAP (needs TAQ). Not proposed.

**Dark pool / FINRA OTC weekly.** Little peer-reviewed evidence that weekly ATS volume share predicts direction.
Studies tie dark trading to information share and liquidity, not to a tradable sign. Data: HAVE (FINRA OTC weekly,
keyless since 2026-12-07). **Context only.** "Dark pool prints mean big buyers" is folklore.

**13F crowding.** Crowded hedge-fund stocks carry tail risk and lower returns in unwinds (Brown, Howard and Lundblad 2022, RFS, summary). 13F is 45 days stale. Data: GAP (SEC REFUSED). Not proposed.

**ETF flows.** Flow-driven ETF mispricing reverses: short high-flow and long low-flow ETFs earned 1.1-2.0%/month
(Brown, Davies and Ringgenberg 2021, RevFin 25:937, sample 2007-2016). Data: GAP (no free daily shares-outstanding
history). Not proposed. Owner may revisit if a free source appears.

### 2.6 Stocks: options

**IV spread (call minus put IV, same strike and expiry).** Cremers and Weinbaum 2010 (JFQA 45:335): high spread beats
low by about 50 bp/week. Decay: much smaller after 2005 in their own split. **Implied skew** (OTM put IV minus ATM
call IV): high skew underperforms by about 10.9%/yr (Xing, Zhang and Zhao 2010, JFQA 45:641). **Realized minus
implied volatility** (Bali and Hovakimian 2009, Mgmt Sci 55:1797). **Option-to-stock volume** (Johnson and So 2012, JFE
106:262): high O/S underperforms, 0.34%/week low-minus-high (summary). Stronger where shorting is costly, which ties it
to borrow fees (above). **Put/call volume:** Pan and Poteshman 2006 (RFS 19:871) use **non-public** open-buy volume.
Public aggregate P/C is weak. Data: FWD (Nasdaq chains, Alpaca chains, OCC daily volume since 2024-12). OSAP has
monthly deciles for CPVolSpread, SmileSlope, RIVolSpread, OptionVolume1/2, dVolCall/Put, skew1 (HAVE, survivor-free,
1996-2025). Ours: skew1 and dVolCall no edge (monthly decile). options-lean passed in part (calls-lean top fifth, 20
sessions; survivors, 2 years). options-skew, ivrank, unusual strikes and GEX forward entries are **running**.
**Proposed (#6): IV spread**, with an OSAP monthly history arm and a forward weekly arm. Unusual options volume as a
"directional tip" is folklore until the forward tests say otherwise.

### 2.7 Stocks: attention, news, seasonality

**Retail attention** (abnormal search volume; Da, Engelberg and Gao 2011, JF 66:1461). It predicts higher prices for 2
weeks and a reversal within a year: a short-lived pressure effect, not a buy-and-hold edge. Data: FWD (Wikipedia views
and news counts; Wikimedia and Google Trends REFUSED from this machine). Ours: attention-accel and news-press-events
forward entries are running; bet-trend-attention did not pass for bets.

**News sentiment.** High media pessimism predicts low next-day returns that reverse within a week (Tetlock 2007, JF
62:1139). Firm-specific negative-word share predicts earnings and returns (Tetlock, Saar-Tsechansky and Macskassy 2008).
Effects are days-long and cost-sensitive. Ours: headline-tone-v2 forward running; sentiment-agreement forward running.
Not proposed again.

**Seasonality.** Turn of month (Lakonishok and Smidt 1988, RFS 1:403): ours **did not pass** (t 7.3 before 1988, 3.2
in 1988-2005, -0.08 after 2006). Pre-holiday (Ariel 1990, JF 45:1611): ours **passed in part** (+0.27% before 2006,
+0.13% since). January small-cap (Keim 1983): passed in part (7.4% to 1.5%, decayed). Sell in May: no. Pre-FOMC drift
(Lucca and Moench 2015, JF 70:329): disappeared after 2015 (Kurov, Wolfe and Gilbert 2021, FRL 40). Ours: fomc-week did
not pass. Return seasonality (Heston and Sadka 2008, JFE 87:418): ours MomSeasonShort no edge; MomSeason (years 2-5)
untested, included in #9's pool. Nothing new proposed beyond #9.

### 2.8 Assets: futures, FX, rates

**Time-series momentum.** Sign of the 12-month excess return, vol-scaled, in 58 futures (Moskowitz, Ooi and Pedersen
2012, JFE 104:228). Challenge: asset-by-asset predictability is weak and not significant under bootstrap. A
historical-mean strategy matches TSMOM (Huang, Li, Wang and Zhou 2020, JFE 135:774). Ours: century-trend VOID;
ten-month-fresh-markets did not pass; walkforward-family did not pass; derisking-matched-risk did not pass; trend-agree
after unusual moves did not pass; breakout trendTemplate passed for futures (did not survive BH). **Not re-proposed.**
The vol-managed exposure test (#15) is a different claim.

**Carry (FX, rates, commodities, equity indexes).** Carry predicts returns in every asset class (Koijen, Moskowitz,
Pedersen and Vrugt 2018, JFE 127:197). FX carry: Lustig, Roussanov and Verdelhan 2011 (RFS 24:3731), with crash risk
(Brunnermeier, Nagel and Pedersen 2008). Decay: G10 carry was poor 2008-2020 (summary). Costs low with forwards or
ETFs. Data: HAVE (BIS policy rates WS_CBPOL; Yahoo FX; NY Fed and Treasury). Ours: worldbank-fx tested **macro growth
and inflation gaps, not carry**: did not pass. **Proposed (#17).**

**Commodity term structure (basis/backwardation).** Def: ln(F1/F2) annualized; long the most backwardated. Effect:
basis predicts commodity futures risk premiums, tied to inventories (Gorton, Hayashi and Rouwenhorst 2013, RevFin 17:35;
Szymanowska, de Roon, Nijman and van den Goorbergh 2014, JF 69:453). Replication: robust in Koijen et al. Data: GAP for
history (Yahoo "futures by contract month" is read, but only the current curve). Ours: untested. **Proposed (#18)**:
store the curve daily now; history only if expired-contract bars can be read.

**COT positioning (hedging pressure).** De Roon, Nijman and Veld 2000 (JF 55:1437) find hedging pressure predicts
futures returns. Gorton, Hayashi and Rouwenhorst find **no** predictive power of positions once inventories are
controlled. Data: HAVE (CFTC disaggregated and TFF via publicreporting.cftc.gov, history from 2006). Ours: untested.
**Proposed (#19), low prior.**

**Macro regime (curve, credit spreads, financial stress).** The yield-curve slope predicts recessions 2-6 quarters
ahead (Estrella and Mishkin 1998, REStat 80:45). The excess bond premium predicts activity (Gilchrist and Zakrajsek
2012, AER 102:1692). For **returns**: most equity-premium predictors fail out of sample. More than a third of 29 newer
variables lose in-sample significance, and about half of the survivors forecast poorly out of sample (Goyal, Welch and
Zafirov 2024, RFS 37:3490). Ours: history-lead-lag did not pass; combined-regime too few to tell. **Use regimes to
scale risk and ranges, not to call direction.** Proposed as #21 (stress-conditioned ranges) and #15 (vol-managed).

**International index value and momentum.** Value and momentum work in country indexes (Asness, Moskowitz and Pedersen
2013). Data: HAVE-ish (Yahoo country ETFs from about 2000; French developed ex-US cached). Ours: untested.
**Proposed (#25).**

### 2.9 Assets: crypto

**Coin momentum (cross-section).** A 3-factor model (market, size, momentum) prices crypto. Momentum is stronger among
larger coins, at 1-4 week horizons (Liu, Tsyvinski and Wu 2022, JF 77:1133; Liu and Tsyvinski 2021, RFS 34:2689).
Decay: post-2021 evidence thinner; costs modest on the top 20. Data: HAVE (Coinbase daily candles for 38 eligible coins,
2015+). Ours: indicator-direction (time series) no edge; explosive-assets "coins rises" passed in part (unusual-move
events, not a ranking); crypto-drivers composite no edge on direction. Cross-sectional weekly ranking is untested.
**Proposed (#3).**

**Crypto carry / funding / basis.** Def: annualized futures-spot basis or perpetual funding. Carry sometimes exceeds
40%/yr. **High carry predicts future crashes** and rises with the price of crash insurance (Schmeling, Schrimpf and
Todorov, BIS WP 1087 / Mgmt Sci). On perpetual mechanics, see He, Manela, Ross and von Wachter (2022, arXiv 2212.06888).
Data: HAVE-partial (Deribit funding history cached by H8; OKX funding about 3 months; Deribit dated futures basis read
now, history GAP). Ours: crypto-drivers (direction composite incl. funding) no edge; H8 crowded-long flush **too few**
(22 onsets). Tail-risk as the label is untested. **Proposed (#4).**

**Open interest changes, liquidations.** Practitioner lore ("OI up with price down = shorts piling in"). No
peer-reviewed out-of-sample evidence of a direction signal was found. OI is useful as a crowding input to #4. Data: FWD
(OKX, Kraken, Bitfinex, Deribit). **Context.**

**Exchange flows (netflows to exchanges).** Practitioner claims only; the data are paid (CryptoQuant, Glassnode). **GAP
and folklore-grade evidence.**

**Stablecoin supply.** Griffin and Shams 2020 (JF 75:1913) show 2017-18 Tether issuance timed with BTC support: a
manipulation finding, not a general buy signal. Ours: in the crypto-drivers composite (no edge). **Not proposed.**

**On-chain activity** (addresses, transactions, fees). Network-growth factors relate to crypto returns (Liu and
Tsyvinski 2021, RFS 34:2689; summary), mostly at weekly frequency and in-sample. Data: HAVE-partial (DefiLlama fees/TVL,
mempool, ultrasound). Ours: crypto-dev passed in part (90 days, developer activity). Not proposed beyond the running
crypto-dev forward test.

**BTC dominance / altseason, weekend effect, halving cycle.** No peer-reviewed predictive evidence. Ours: weekend too
few to tell (and no edge in the numbers); halvings n = 4. **Folklore.**

**Volume spikes.** Unusual volume precedes higher returns (Gervais, Kaniel and Mingelgrin 2001, JF 56:877: the
high-volume return premium). In crypto, volume interacts with reversal (Bianchi et al. 2022). Ours: explosive-h5 gap
volume did not pass; explosive v3 passed for move size, not direction. Covered.

### 2.10 Events and prediction markets

**Favourite-longshot bias.** Classic in racetrack betting (Thaler and Ziemba 1988; Snowberg and Wolfers 2010, JPE
118:723, misperception of small probabilities). Kalshi: prices fairly accurate but with a systematic FLB. Cheap
contracts win less often than priced; takers lose about 32% on average, makers about 10% (Bürgi, Deng and Whelan 2025,
CESifo WP 12122; 300k+ contracts). Polymarket: evidence is domain- and horizon-dependent. A 2026 thesis on 188,509
resolved markets finds prices compressed toward 0.5 (slope 1.112), with the bias growing at longer horizons (summary).
One preprint finds weather and entertainment prices **too extreme** (arXiv 2602.19520, summary). Ours:
kalshi-longshot-fills **did not pass** (lean present pre-period t 6.2, gone after: t -1.6); polymarket-cheap-yes and
polymarket-shrink did not pass; h9 maker buying at 91-99c **passed in part**. **Proposed (#8)** only in a new form:
category x horizon, slope fixed from the archive, scored forward.

**Late-money drift / line movement.** In racing, late odds moves carry information (Asch, Malkiel and Quandt 1982,
summary). For exchanges, ours: bet-trend-attention **did not pass** (price trend a day before close). **Folklore on
these exchanges** at day horizons. The sportsbook closing-line comparison (#1) is the useful form.

**Cross-venue lead/lag.** No academic study of Kalshi-Polymarket lead-lag was found. Ours: cross-venue-lead-lag and
h10 gap sightings **running**. Not re-proposed.

**Polls vs markets.** Poll-based projections beat winner-take-all market prices, and markets add nothing beyond polls
when both exist (Erikson and Wlezien 2008, POQ 72:190; 2012, Electoral Studies). Counter-evidence: Berg, Nelson and Rietz
2008 (IJF 24:285) for the Iowa markets. Data: GAP (no free, allowed polling-average source; Wikipedia REFUSED).
**Owner decision** (section 7).

**Weather model vs market.** Statistical post-processing of ensembles (EMOS; Gneiting et al. 2005, MWR 133:1098) gives
calibrated probabilities. NBM is NOAA's blended, bias-corrected product. Ours: weather-bias-correction **passed**
(log-loss t 7.68/7.54; station-specific). weather-corrected-pick-hit **did not pass** (likeliest range vs the market
favourite). weather-forward-nbm not yet run. **Proposed (#1 and #13)**: probability against price, plus an intraday
observed-high update.

**Sportsbook closing line vs exchange.** Sharp-book closing lines are the efficient benchmark (Levitt 2004, EJ 114:F223).
Betting where many bookmakers' average implied probability exceeds a soft book's price paid in simulation and live
(Kaunitz, Zhong and Kreiner 2017, arXiv 1710.02824; accounts were limited). Ours: devig-method **passed** (power method
beat proportional scaling on 154,370 matches; small gain); archive-same-question: neither exchange better;
nfl-game-model did not pass (market beats the model); sports-exchange-favourites descriptive, running. **Proposed (#5).**

**Fed futures vs Kalshi Fed markets.** Fed funds futures are the standard market measure of policy expectations
(Gürkaynak, Sack and Swanson 2007, JBES 25:201). Kalshi's median/mode had a perfect record the day before FOMC
decisions and is significantly better than futures. For CPI, Kalshi improves on the Bloomberg consensus (Diercks, Katz
and Wright 2026, FEDS 2026-010 / NBER w34702). **So "futures say the exchange is wrong" has a low prior.** Proposed as a
calibration comparison (#20) and a CPI nowcast check (#22), both expected to show no edge.

**FDA / PDUFA outcomes.** First-cycle approval of novel drugs: 85% in 2025, 74% in 2024 (practitioner and FDA
summaries). Price reaction to approval is often near zero because it is priced in (practitioner data, BiopharmaWatch;
no clean peer-reviewed event study found). Data: HAVE-partial (openFDA, ClinicalTrials.gov); GAP for a structured PDUFA
calendar. Kalshi/Polymarket FDA questions are few. **Context; n too small to test** (section 3, rank 30).

**Earnings beats priced in options.** See S-STRADDLE (#7).

---

## 3. Scores

E evidence after decay (0-3; cut to 1 when our clean test of a near design failed); D our data coverage (0-3);
H horizon fit for a retail user (0-3); B build cheapness (3 = caches/data already stored, 1 = new history source or
owner decision). Score = E x D x H x B (max 81).

| Rank | # | Signal | E | D | H | B | Score | Feeds |
|---|---|---|---|---|---|---|---|---|
| 1 | 1 | Weather bucket probability (NBM + station bias correction) against the Kalshi price | 3 | 3 | 3 | 2 | 54 | betsmodel |
| 2 | 2 | Sector-ETF / industry momentum | 2 | 3 | 3 | 3 | 54 | models4 flagship (monthly ranking) |
| 3 | 3 | Weekly momentum among the 20 largest coins | 2 | 3 | 3 | 3 | 54 | models4 (coins) |
| 4 | 4 | Crypto carry (funding/basis) to crash odds | 2 | 2 | 3 | 3 | 36 | models4 target 2 (big moves); Explosive coins |
| 5 | 5 | Devigged sportsbook consensus against the exchange price | 3 | 2 | 3 | 2 | 36 | betsmodel |
| 6 | 13 | Weather: observed running high (METAR) against the intraday price | 2 | 3 | 3 | 2 | 36 | betsmodel |
| 7 | 23 | Crypto threshold questions: Deribit-implied probability against the price | 2 | 3 | 3 | 2 | 36 | betsmodel |
| 8 | 17 | G10 currency carry | 2 | 3 | 2 | 3 | 36 | models4 (assets) |
| 9 | 21 | Stress/vol-regime-conditioned ranges | 2 | 3 | 2 | 3 | 36 | models4 target 2 |
| 10 | 9 | OSAP composite chosen on pre-2001 evidence, judged 2001-2025 | 1 | 3 | 3 | 3 | 27 | models4 flagship |
| 11 | 8 | Favourite-longshot by category x horizon (forward) | 1 | 3 | 3 | 3 | 27 | betsmodel |
| 12 | 12 | FINRA daily short-volume ratio | 1 | 3 | 3 | 3 | 27 | swing |
| 13 | 14 | Weekly within-industry reversal, liquid names | 1 | 3 | 3 | 3 | 27 | swing |
| 14 | 10 | Earnings-announcement premium | 2 | 2 | 3 | 2 | 24 | swing |
| 15 | 7 | Earnings move: realized against implied | 2 | 2 | 3 | 2 | 24 | swing / Catalysts (size) |
| 16 | 6 | Options IV spread (call minus put IV) | 2 | 2 | 3 | 2 | 24 | models4 / swing |
| 17 | 15 | Vol-managed market exposure | 1 | 3 | 2 | 3 | 18 | models4 (regime) |
| 18 | 20 | Fed futures / MPT against Kalshi Fed markets (calibration) | 1 | 3 | 2 | 3 | 18 | betsmodel |
| 19 | 16 | Option-implied borrow (expensive-to-short warning) | 2 | 2 | 2 | 2 | 16 | models4 / swing (risk) |
| 20 | 25 | Country-ETF value + momentum | 2 | 2 | 2 | 2 | 16 | models4 (assets) |
| 21 | 19 | COT hedging pressure | 1 | 3 | 2 | 2 | 12 | models4 (assets) |
| 22 | 11 | Opportunistic insider buying | 3 | 1 | 3 | 1 | 9 | models4 / swing |
| 23 | 22 | CPI nowcast against Kalshi CPI buckets | 1 | 2 | 2 | 2 | 8 | betsmodel |
| 24 | 24 | Dividend initiations | 1 | 2 | 2 | 2 | 8 | swing |
| 25 | 18 | Commodity term structure (basis) | 3 | 1 | 2 | 1 | 6 | models4 (assets) |

The # column is the proposal id in the JSON (`sig-01` ... `sig-25`), not the rank.
Insider buying and commodity basis rank low only because of data. Their evidence is the strongest of the stock and
commodity groups, so they are the first to move up if the owner unblocks the data (section 7, D1 and D3).

Outside the top 25 (catalogued, not proposed): 12-1 momentum, residual momentum, 52-week high, SUE drift, revisions,
single-factor value/quality/investment/accruals/issuance, low vol (all failed here); congress (5 failures); index
inclusion, turn of month, pre-FOMC (decayed); lockups, spin-offs, buyback announcements, 13F, ETF flows, retail flow,
exchange flows, borrow fees direct (data gaps); attention, news tone, options skew/unusual/IV rank/GEX, cross-venue
lead-lag (already running forward); FDA (n too small).

---

## 4. The top 25 test designs (summary; full entries in the JSON)

Shared rules for every proposal:
- **Register before outcome.** models4/betsmodel/swing append the entry to `research/register.json` first, with a
  register hash, before any script that reads an outcome runs. A design change after that is a new entry.
- **Point in time.** Every input is stamped with `known_at` (the phase-4 observations/facts tables). Daily stock
  inputs use the close of t, and entry is at the next open or close as stated. Filings use the filing time, not the
  period end. Bet inputs use quotes at the stated write time.
- **Costs.** Stocks: 0.5% round trip (the site's standard), 0.2% for SPDR/large ETFs, 1% under $5 or under $1M a day.
  Coins: 0.30% round trip on Coinbase-level liquidity. Futures/FX via ETFs: 0.10%. Kalshi: the published taker fee, 0.07 x contracts x P x (1-P) rounded up to the cent
  (`kalshiOrderFee` in src/lib/bets.ts), and `kalshiMakerFee` where maker fees apply. Polymarket: the fee schedule the site
  already reads (zero on most markets, else the published rate).
- **Validation.** Walk-forward with purge and embargo of the label horizon for overlapping labels. Two halves fixed in
  advance plus a "last 20%" decay check. Newey-West SE with lag = horizon (or Andrews' rule, whichever is larger).
- **Baseline.** Stocks: the same-date equal-weighted average of the universe and SPY. Assets: the asset class
  equal-weighted. Bets: the exchange's own price. Weather: climatology and the uncorrected forecast.
- **Multiple testing.** One family, `signals-2026-12-08`, of 25 entries. An entry passes only if its own bar is met
  AND its primary p-value survives Benjamini-Hochberg at q = 0.10 across the family's 25 primaries. Return tests also
  report the deflated Sharpe ratio (Bailey and López de Prado 2014) with the number of register-wide trials of that
  asset class.
- **Placebo.** Every entry runs its label shuffled within date (or questions shuffled within category). If more than
  7% of placebo paths reach |t| > 2, the entry is VOID, as the site already does.
- **Display.** Until passed: "Watching (untested)" or "context". After pass: the tab's tested-signal line with the
  after-cost figure and n. Never advice, sizes or orders.

| # | Name | Universe | Label / horizon | Pass bar (plus BH q 0.10 in family) | Power / n | Feeds |
|---|---|---|---|---|---|---|
| sig-01 | Weather probability vs price | Kalshi high-temp buckets, 7+ stations with passed corrections | Bucket outcome; write at 18:00 local the day before | Log-loss gain against the price > 0 by 2 SE in both halves, with n >= 400 settled station-days per half; EV after fees reported | Paired log-loss diff sd about 0.15, so 0.02 detectable at n about 450 | betsmodel |
| sig-02 | Industry momentum | French 49 industries 1927-2025 (judge); 11 SPDR sectors 1999-2026 (check) | Next-month return, top 5 industries (top 3 ETFs) minus all-industry EW | t >= 2 in both halves (1927-75, 1976-2025), after 0.2% x turnover; ETF arm same sign and not below -1 SE | sd about 3%/mo; 0.3%/mo gives t about 2.4 per half (power about 0.67) | models4 |
| sig-03 | Coin XS momentum | Top 20 coins by 30-day $ volume on the day, Coinbase | Next 7-day return of the top 5 by 28-day return minus the top-20 EW | t >= 2 in both halves of 2018-2025, after 0.30% x turnover; positive in the last 20% | Weekly sd about 6%; 0.6%/wk gives t about 2.2 per half of about 200 weeks | models4 |
| sig-04 | Crypto carry to crash | BTC, ETH (Deribit perp funding 2019+), SOL from 2022 | 1[min close within 14 days <= -15% from entry], daily | Top funding-decile hit rate minus base > 0 by 2 SE (block bootstrap, 14-day blocks) in both halves; Brier gain over base rate | Base about 12%; need about 120 independent 14-day windows per half | models4 target 2 |
| sig-05 | Sportsbook consensus vs exchange | Kalshi/Polymarket game-winner questions with >= 5 books on The Odds API | Outcome; write 60 min before start | Log-loss gain of power-devigged consensus over the exchange mid by 2 SE in both halves, n >= 600 per half | Paired diff sd about 0.08; 0.01 at n about 520 | betsmodel |
| sig-06 | IV spread | (A) OSAP CPVolSpread deciles 1996-2025; (B) forward: site stocks with both ATM legs on Nasdaq chains | (A) monthly VW top decile vs market; (B) 5-session return top minus bottom quintile | (A) as published-signals' USABLE bar; (B) t >= 2 after 0.5% x turnover over 80+ weeks and both halves | (B) weekly spread sd about 1.5%; 0.3%/wk needs about 100 weeks | models4 / swing |
| sig-07 | Earnings move: realized vs implied | Site stocks with listed options and a dated report | 1[abs(close T+1 / close T-1 - 1) > implied move at T-1 close] | Hit rate in the catalyst-size top third exceeds 50% by 2 SE in both halves; Brier vs 0.5 and vs implied-only | p about 0.45 vs 0.5; 0.07 gap needs about 400 reports per half | swing / Catalysts |
| sig-08 | FLB category x horizon | Kalshi archive categories (fixed from the 2024 archive), forward from ship date | Outcome; prices at 7d, 1d before close | Category-slope-corrected chance beats price on log loss by 2 SE, n >= 300 per category-horizon; maker-side EV reported | Per cell about 300 questions | betsmodel |
| sig-09 | Pre-2001-selected composite | OSAP 179 predictors' VW and EW deciles | Monthly; average of favoured-tenth returns over predictors with pre-2001 t >= 3 | USABLE: VW composite beats the VW market by 2 SE in both halves of 2001-2025 after 0.5% x stated turnover | Composite sd about 1.5%/mo vs market; 0.25% gives t about 2.0 per half | models4 |
| sig-10 | Earnings-announcement premium | Site stocks >= $1B with a confirmed date 10+ sessions ahead; Tiingo delisted names | Return from close T-5 to close T+1 minus same-date non-announcers | t >= 2 in both halves after 0.5% per trade | Per-event sd about 8%; 0.4% needs about 3,200 events per half | swing |
| sig-11 | Opportunistic insider buys | US stocks, Form 4 open-market purchases (code P), 2006+ | 21- and 63-session return from the first close after filing, minus same-date average | t >= 2 at 21 sessions in both halves, value-weighted, after 0.5% (1% under $5) | Published 0.8%/mo; per-month portfolio sd about 4%; t about 2.4 per half of 120 months | models4 / swing |
| sig-12 | Short-volume ratio | Site stocks >= $300M, FINRA CNMS daily 2021-05+ | 5-session return; top decile of ratio z (60-day own history) minus bottom | Bottom minus top > 0 by 2 SE in both halves after 0.5% x turnover | Weekly decile spread sd about 1.2%; 0.25% at about 100 weeks per half | swing |
| sig-13 | Weather intraday observed high | Same stations as sig-01; Kalshi intraday quotes | Bucket outcome; write at 14:00 and 16:00 local with the METAR running max | Log-loss gain against the price at the write by 2 SE in both halves | As sig-01 | betsmodel |
| sig-14 | Weekly industry-adjusted reversal | Site stocks >= $2B and $20M/day | Next 5-session return; bottom decile of last week's return minus its sector ETF, against all | t >= 2 in both halves AFTER 0.5% round trip; positive in the last 20% | Gross must exceed about 0.6%/wk; weekly sd about 1.5% | swing |
| sig-15 | Vol-managed exposure | French Mkt daily 1927-2025 (judge); SPY 1993+ (check) | Monthly; weight c / RV(prev month) vs a constant weight with the same full-sample vol | Sharpe difference > 0 by 2 SE (Ledoit-Wolf) in both halves, after 0.05% x weight change, with the weight capped at 1.5 | about 590 months per half | models4 regime |
| sig-16 | Option-implied borrow | Site stocks with ATM put-call pairs | 20-session return of high implied-borrow (top 5%) minus same-date average | Mean < 0 by 2 SE over 40+ non-overlapping blocks; as a warning line only | n about 40 monthly blocks | models4 / swing (risk) |
| sig-17 | G10 currency carry | 9 currencies vs USD (Yahoo spot) with BIS policy rates; 1999+ | Monthly excess return of the top 3 by rate gap minus the bottom 3 | t >= 2 in both halves; reported with crash months | sd about 2.5%/mo; 0.4% gives t about 2.0 per half of 160 months | models4 assets |
| sig-18 | Commodity basis | 20 Yahoo commodity futures with F1 and F2 stored daily (forward) plus any expired-contract history | Next-month return of the top 5 by ln(F1/F2) annualized minus EW of all | t >= 2 over 60+ months (forward) | Forward only: about 5 years for power about 0.6 | models4 assets |
| sig-19 | COT hedging pressure | 24 CFTC disaggregated commodities, 2006+ | Next-4-week futures return, low vs high producer-hedger net-short percentile | t >= 2 in both halves; also reported with basis control | About 480 weeks per half | models4 assets |
| sig-20 | Fed futures vs Kalshi | Kalshi FOMC questions, 2022+ | Outcome at the meeting | Futures-implied chance beats the Kalshi price on log loss by 2 SE; expected to fail | n about 30 meetings x buckets; likely too few | betsmodel |
| sig-21 | Stress-conditioned ranges | The xasset ranges that passed (weekly; stock, bond, commodity, crypto funds) | Weekly 80% range coverage | Coverage gap between high- and low-stress weeks closer to 0 after scaling, by 2 SE, both halves; interval score better | Hundreds of weeks per class | models4 target 2 |
| sig-22 | CPI nowcast vs Kalshi | Kalshi CPI MoM buckets | Released CPI bucket | Nowcast-based chance beats the price on log loss by 2 SE; expected to fail | About 36 releases: likely too few | betsmodel |
| sig-23 | Crypto threshold questions | Kalshi/Polymarket BTC/ETH "above X on date" | Settled outcome | Deribit risk-neutral P (with a VRP haircut fixed in advance) beats the price on log loss by 2 SE, n >= 300 per half | Paired diff sd about 0.1; 0.015 at about 350 | betsmodel |
| sig-24 | Dividend initiations | Site stocks; first dividend after 24+ months without one | 60- and 250-session return minus same-date average | t >= 2 at 250 sessions over both halves of 2004-2025 | Few hundred events; power low | swing |
| sig-25 | Country ETF value + momentum | about 20 iShares country ETFs, 2000+ | Monthly; top 5 by 12-1 return plus CAPE-free value proxy (5-year reversal) minus EW | t >= 2 in both halves after 0.2% x turnover | sd about 3%/mo; power low (about 0.4) | models4 assets |

**Which model each feeds.**
- **models4 flagship:** sig-02, sig-09 (monthly cross-section); sig-03, sig-17, sig-18, sig-19, sig-25 (asset rankings);
  sig-04, sig-15, sig-21 (target 2: move size and regime).
- **betsmodel family:** sig-01, sig-13 (weather); sig-05 (sports); sig-23 (crypto thresholds); sig-20, sig-22 (macro);
  sig-08 (longshot correction).
- **swing setup family:** sig-07, sig-10, sig-12, sig-14, sig-24; with models4: sig-06, sig-11, sig-16.

---

## 5. Folklore and failed replications (never promote these as buying signals)

| Claim | Why it stays off the site as a signal | Evidence |
|---|---|---|
| "Buy what Congress buys" | Five site tests failed (main -0.76% vs SPY at 60 sessions, t -2.02); the post-STOCK-Act research finds random-like picking | Belmont et al. 2022; Chen and Sacerdote 2026; our congress-* entries |
| Turn-of-month | Vanished after 2006 (t -0.08) | our turn-of-month |
| Pre-FOMC drift | Gone after 2015 | Kurov, Wolfe and Gilbert 2021; our fomc-week |
| S&P 500 inclusion pop | Under 1% in the last decade | Greenwood and Sammon 2025 |
| 52-week high / new highs | No edge; negative point estimates since 2001 | our High52, B7, B8 |
| Moving-average crossovers, RSI, MACD for direction | Fail data-snooping corrections; our indicator tests failed | Sullivan, Timmermann and White 1999; our indicator-direction, header readings |
| PEAD in large caps | Gone by about 2006 outside microcaps | Martineau 2022; our OSAP EarningsSurprise, pead-history |
| Low-volatility stocks as alpha | No long-only alpha since 2001 here | our lowvar-alpha, French variance/beta |
| Single-factor value/quality/accruals/issuance top tenths | None beat the market since 2001 after costs here; post-2005 net returns about 0 | Chen and Velikov 2023; our French rows, published-signals |
| "Dark pool prints = big buyers" | No peer-reviewed direction evidence | section 2.5 |
| Aggregate put/call ratio, VIX > 30, Fear & Greed as buy signals | Only VIX9D/VIX extreme fear passed (1 of 36 cells, about 0.4 expected by chance) | our sentiment-gauges |
| Days-to-cover / high short interest as "squeeze = up" | Squeeze scores pass for **size either way**, not direction | our h1, squeeze-rebuilt-placebo-v2 |
| Unusual options activity as a directional tip | Published effects use non-public open-buy volume; ours forward, unproven | Pan and Poteshman 2006; our forward entries |
| Max pain, gamma "magnets" as price targets | No peer-reviewed evidence of predictive power at the stock level | GEX range forward entry running |
| Crypto: BTC dominance rotation, weekend effect, halving cycle | No evidence; weekend no edge; halvings n = 4 | our history-crypto-weekend |
| Crypto: "stablecoin printing pumps BTC" | 2017-18 manipulation finding, not a general signal; our composite failed | Griffin and Shams 2020; our crypto-drivers |
| Crypto exchange netflows | Practitioner claims only; paid data | section 2.9 |
| Buying cheap longshots on Kalshi/Polymarket | Longshots are **overpriced**; ours failed three ways | Bürgi, Deng and Whelan 2025; our longshot/cheap-yes tests |
| Following a bet's price trend the day before close | Did not pass | our bet-trend-attention |
| Sell in May, January barometer, Santa rally, Super Bowl indicator | Sell in May failed here; the rest have no out-of-sample support | our history-seasonality |
| Time-series momentum asset by asset ("trend always works") | Weak under bootstrap; our trend tests void or failed | Huang et al. 2020; our century-trend, ten-month, walkforward |
| Survivor-only rule-sweep passes (wildest tenth, down 50%, long-run losers) | Survivorship flatters exactly these rules; do not promote until rerun on survivor-free data | rule-sweep data note |

---

## 6. Data gaps to fill (for feeds3 and the phase-4 store)

| Gap | Unblocks | Proposed source (allowed hosts only) | Note |
|---|---|---|---|
| Insider Form 4 history | sig-11 (strongest stock evidence) | SEC "Insider Transactions Data Sets" (quarterly bulk, 2006+) | sec.gov is REFUSED from this machine. Read only from the deployed collector or the GitHub Actions runner, and only if the owner agrees (D1). Never from here. |
| Survivor-free stock universe | sig-10, sig-12, sig-14, sig-24; reruns of rule-sweep passes | Tiingo (key on host, research use) | Already allowed for research. Make it the default for history tests. |
| Futures curve (F1, F2) daily store | sig-18 | Yahoo futures-by-contract-month (already read): write each day's curve into observations | History only if expired-contract bars exist. Otherwise forward from ship date. |
| Funding and basis history | sig-04, sig-23 | Deribit funding history (read), Deribit dated futures (read), OKX funding (read): store daily in observations | Only OKX's last about 3 months are available keyless. Start storing now. |
| Daily option-chain summaries | sig-06, sig-07, sig-16 | Nasdaq/Alpaca chains already read: keep ATM call/put IV, 25-delta skew, implied move, implied borrow per stock per day in facts | Today the chain is kept 2 days (retention). History must start now. |
| Sportsbook snapshots with timestamps | sig-05 | The Odds API (owner key), at 60 min and 10 min before start | Stay under 80% of quota (apiaudit line). |
| Kalshi intraday quotes on weather questions | sig-13 | Already in bet_ticks/bet_marks via the pacer | Confirm 14:00/16:00 local marks exist per station. |
| Category labels and fixed-horizon quotes for every settled question | sig-08 | bet_marks plus the Kalshi archive already cached | Category map frozen before scoring. |
| IPO dates (lockup context) | context line | api.nasdaq.com IPO calendar (host already read) | Context only. |
| Dividend events | sig-24 | Yahoo chart `events=div` (host already read) | Cache per ticker. |
| Polling averages | polls vs markets | No free allowed source found (Wikipedia REFUSED) | Owner decision D6. |
| 13F, ETF daily shares outstanding, retail flow (TAQ), exchange netflows, direct borrow fees | 13F crowding, ETF flows, retail flow, netflows, borrow | Paid or refused | Not pursued. |

---

## 7. Owner decisions

- **D1. Insider history source.** sig-11 needs Form 4 history. sec.gov refused this machine. May the deployed collector
  or the GitHub Actions runner read the SEC's quarterly insider data sets (polite pace, declared User-Agent)? If not,
  sig-11 stays forward-only from the per-symbol reader (years to reach power).
- **D2. Register the family.** Approve the 25 entries as one family (`signals-2026-12-08`, BH q = 0.10), appended by
  models4/betsmodel/swing before any outcome. Alternatively, approve a subset; the score table gives the order.
- **D3. Storage for history that only starts now.** Daily chain summaries (about 3,000 stocks x a few numbers),
  funding/basis, futures curves and sportsbook snapshots add perhaps 5-15 MB a month to Neon. "Data is kept" says yes;
  confirm.
- **D4. Retire long-only single-factor stock sorts from promotion.** After sig-09, if it fails, the site stops searching
  for a monthly long-only stock factor on free data and says so on What works. A pass would be the first.
- **D5. Short-side and warning lines.** sig-12, sig-14 and sig-16 are partly "avoid" or "expensive to short" signals.
  May a passed warning show as a risk line (never advice)?
- **D6. Polls.** No free, allowed polling-average source exists. Accept "no independent reference" for politics
  questions, or name a source.
- **D7. Odds API quota.** sig-05 needs two snapshots per game for the covered leagues. Confirm the key's plan covers it
  under 80%.

---

## 8. Sources

Replication and decay
- McLean and Pontiff 2016, "Does Academic Research Destroy Stock Return Predictability?", JF 71(1):5-32. https://econpapers.repec.org/RePEc:bla:jfinan:v:71:y:2016:i:1:p:5-32 (the 26%/58% figures are from the paper's abstract; the search returned only the published record)
- Hou, Xue and Zhang 2020, "Replicating Anomalies", RFS 33(5):2019-2133. https://ideas.repec.org/a/oup/rfinst/v33y2020i5p2019-2133..html ; NBER w23394 https://www.nber.org/papers/w23394
- Jensen, Kelly and Pedersen 2023, "Is There a Replication Crisis in Finance?", JF. https://nber.org/system/files/working_papers/w28432/w28432.pdf
- Chen and Zimmermann 2022, "Open Source Cross-Sectional Asset Pricing", CFR 11(2):207-264. https://www.federalreserve.gov/econres/feds/open-source-cross-sectional-asset-pricing.htm
- Chen and Velikov 2023, "Zeroing In on the Expected Returns of Anomalies", JFQA 58(3):968-1004. https://www.federalreserve.gov/econres/feds/zeroing-in-on-the-expected-returns-of-anomalies.htm
- Martineau 2022, "Rest in Peace Post-Earnings Announcement Drift", CFR 11(3-4):613-646. https://cfr.ivo-welch.info/published/papers/martineau2021rest.pdf
- Greenwood and Sammon 2025, "The Disappearing Index Effect", JF 80(2):657-698. https://www.nber.org/system/files/working_papers/w30748/w30748.pdf
- Kurov, Wolfe and Gilbert 2021, "The Disappearing Pre-FOMC Announcement Drift", FRL 40. https://www.skidmore.edu/economics/documents/KurovWolfeGilbert-TheDisappearingPre-FOMC-Announce-Drift-200914.pdf
- Goyal, Welch and Zafirov 2024, RFS 37(11):3490-3557. https://econpapers.repec.org/RePEc:oup:rfinst:v:37:y:2024:i:11:p:3490-3557.
- Huang, Li, Wang and Zhou 2020, "Time Series Momentum: Is It There?", JFE 135(3):774-794. https://econpapers.repec.org/RePEc:eee:jfinec:v:135:y:2020:i:3:p:774-794

Stocks
- Cohen, Malloy and Pomorski 2012, "Decoding Inside Information", JF 67(3):1009-1043. https://www.nber.org/papers/w16454
- Belmont, Sacerdote, Sehgal and Van Hoek 2022, JPubE 207. https://ideas.repec.org/a/eee/pubeco/v207y2022ics0047272722000044.html
- Chen and Sacerdote 2026, "Capital in the Capitol", NBER w35041. https://www.nber.org/papers/w35041 ; Wei and Zhou, NBER w34524 https://www.nber.org/papers/w34524
- Muravyev, Pearson and Pollet 2022, JF 77(3):1787-1828. https://ideas.repec.org/a/bla/jfinan/v77y2022i3p1787-1828.html
- Johnson and So 2012, JFE 106(2):262-286. https://econpapers.repec.org/RePEc:eee:jfinec:v:106:y:2012:i:2:p:262-286
- Gao, Xing and Zhang 2018, JFQA 53(6):2587-2617. https://ideas.repec.org/a/cup/jfinqa/v53y2018i06p2587-2617_00.html
- Boehmer, Jones, Zhang and Zhang 2021, "Tracking Retail Investor Activity", JF 76(5):2249-2305. https://ideas.repec.org/a/bla/jfinan/v76y2021i5p2249-2305.html
- Brown, Davies and Ringgenberg 2021, RevFin 25(4):937-972. https://ideas.repec.org/a/oup/revfin/v25y2021i4p937-972..html
- Others cited from the standard literature by journal reference (not re-fetched this round): Jegadeesh-Titman 1993;
  Moskowitz-Grinblatt 1999; Asness-Moskowitz-Pedersen 2013; Daniel-Moskowitz 2016; Blitz-Huij-Martens 2011;
  Jegadeesh 1990; Lehmann 1990; Da-Liu-Schaumburg 2014; George-Hwang 2004; Bali-Cakici-Whitelaw 2011; Ang et al. 2006;
  Frazzini-Pedersen 2014; Sullivan-Timmermann-White 1999; Bernard-Thomas 1989; Frazzini-Lamont 2007; Barber et al. 2013;
  Novy-Marx 2013; Fama-French 2015; Pontiff-Woodgate 2008; Ikenberry-Lakonishok-Vermaelen 1995; Michaely-Thaler-Womack
  1995; Boehme-Sorescu 2002; Cusatis-Miles-Woolridge 1993; Field-Hanka 2001; Desai et al. 2002; Engelberg-Reed-Ringgenberg
  2018; Drechsler-Drechsler 2014; Diether-Lee-Werner 2009; Cremers-Weinbaum 2010; Xing-Zhang-Zhao 2010;
  Bali-Hovakimian 2009; Pan-Poteshman 2006; Da-Engelberg-Gao 2011; Tetlock 2007; Lakonishok-Smidt 1988; Ariel 1990;
  Keim 1983; Lucca-Moench 2015; Heston-Sadka 2008; Gervais-Kaniel-Mingelgrin 2001; Brown-Howard-Lundblad 2022.

Assets
- Schmeling, Schrimpf and Todorov, "Crypto Carry", BIS WP 1087 / Management Science. https://www.bis.org/publ/work1087.htm
- Liu, Tsyvinski and Wu 2022, "Common Risk Factors in Cryptocurrency", JF 77(2):1133-1177. https://econpapers.repec.org/RePEc:bla:jfinan:v:77:y:2022:i:2:p:1133-1177
- Bianchi, Babiak and Dickerson 2022, JBF 142. https://wrap.warwick.ac.uk/165914/
- Gorton, Hayashi and Rouwenhorst 2013, "The Fundamentals of Commodity Futures Returns", RevFin 17(1):35-105. https://www.nber.org/papers/w13249
- By journal reference: Moskowitz-Ooi-Pedersen 2012; Koijen-Moskowitz-Pedersen-Vrugt 2018; Lustig-Roussanov-Verdelhan 2011;
  Brunnermeier-Nagel-Pedersen 2008; Szymanowska et al. 2014; de Roon-Nijman-Veld 2000; Estrella-Mishkin 1998;
  Gilchrist-Zakrajsek 2012; Moreira-Muir 2017 (JF 72:1611); Cederburg, O'Doherty, Wang and Yan 2020 (JFE 138:95, the
  out-of-sample critique of vol-managed portfolios); Liu-Tsyvinski 2021; Griffin-Shams 2020; He-Manela-Ross-von Wachter 2022.

Events
- Bürgi, Deng and Whelan 2025, "Makers and Takers: The Economics of the Kalshi Prediction Market", CESifo WP 12122. https://www.ifo.de/DocDL/cesifo1_wp12122.pdf ; VoxEU summary https://cepr.org/voxeu/columns/economics-kalshi-prediction-market
- Diercks, Katz and Wright 2026, "Kalshi and the Rise of Macro Markets", FEDS 2026-010 / NBER w34702. https://www.federalreserve.gov/econres/feds/files/2026010pap.pdf
- Polymarket calibration: arXiv 2602.19520 https://arxiv.org/pdf/2602.19520 ; Princeton thesis (summary) https://theses-dissertations.princeton.edu/entities/publication/d5708372-5ea3-4252-b669-7f9cee07387c ; weather FLB arXiv 2610.13593 https://arxiv.org/pdf/2610.13593
- Kaunitz, Zhong and Kreiner 2017, "Beating the bookies with their own numbers", arXiv 1710.02824. https://pdf.arxiv.org/pdf/1710.02824
- Erikson and Wlezien 2008, POQ 72(2):190-215. https://statmodeling.stat.columbia.edu/wp-content/uploads/2024/08/Erikson-and-Wlezien-POQ-2008.pdf
- FDA approval rates (practitioner summaries): https://www.raps.org/resource/fda-approving-most-new-drugs-and-biologics-during.html ; https://www.biopharmawatch.com/biotech-investing/what-is-a-pdufa-date
- By journal reference: Thaler-Ziemba 1988; Snowberg-Wolfers 2010; Levitt 2004; Gneiting et al. 2005; Gürkaynak-Sack-Swanson
  2007; Berg-Nelson-Rietz 2008; Bailey-López de Prado 2014 (deflated Sharpe).
