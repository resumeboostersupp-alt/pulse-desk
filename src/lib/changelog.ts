// What changed on the site, newest first. Add an entry here with every update
// that a visitor could notice: a new tab, a changed figure, a fixed bug.
// `kind` says what sort of change it was, so the page can be filtered.

export type ChangeKind = "model" | "feature" | "fix" | "data";
export type Change = { kind: ChangeKind; text: string };
export type Release = { date: string; title: string; changes: Change[] };

export const CHANGELOG: Release[] = [
  {
    date: "2026-12-07",
    title: "Real-time prices on more tabs, through one shared stream per browser tab",
    changes: [
      { kind: "feature", text: "The Live page, the top price strip, Under $10 and the model portfolio now take their streamed prices from the same shared stream as the rest of the site, instead of opening their own connections. Two pages or rows showing the same symbol share one subscription. Their behaviour is unchanged: pre-market, after-hours and overnight trades are labelled, and any price without a recent streamed trade is still filled by the 15-second poll and shows its age." },
      { kind: "feature", text: "Stocks, funds, futures and currencies stream from Yahoo at up to 200 symbols a connection; a second connection opens only when the first is full (at most six). Symbols past that are priced by the poll, and the header says how many. All coins on screen share one Coinbase connection." },
      { kind: "feature", text: "Streamed prices, marked Live while the trade is under a minute old, now also show on: the Explosive tab's stock rows and asset cards, the Under $10 flagged rows, the Screener (price under each symbol), the Commodities cards, Today's readings table, Holdings futures and currencies, and Kalshi and Polymarket questions that name a market plainly (Bitcoin, Ether, the S&P 500, the Nasdaq-100, the Dow, gold, WTI crude, EUR/USD, USD/JPY). On the prediction-market rows the price is context only and is not used in any pick or score." },
      { kind: "feature", text: "The price list beside the chart and the Stocks, Futures, Crypto and Currencies tables ask the stream only for the rows on screen (plus the open chart, SPY and Bitcoin), so a long list no longer subscribes to every symbol at once. Rows off screen keep the 15-second poll." },
      { kind: "fix", text: "Today tab, market strip: the Nasdaq 100, the 10-year note and the dollar were left to the 15-second poll once the stream followed only rows on screen, so before the open the Nasdaq 100 still showed Friday's 4:00 PM price. All five yardsticks now stream." },
    ],
  },
  {
    date: "2026-12-07",
    title: "Faster Explosive, Today and Under $10 tabs, and every currency pair and future in the context panels",
    changes: [
      { kind: "fix", text: "Explosive and Under $10 tabs, \"What's pushing this stock\": the list's readings are now stored by the site's collector every twenty minutes, so the panel loads with one database read instead of being assembled on each visit (which also asked Yahoo for the sector funds when the kept copy was old). Every stock row used to carry its own copy of the market-wide dates (Fed, CPI, jobs, auctions); each is now sent once, which makes the panel's download about a third of its old size. The readings, their sources and their dates are the same." },
      { kind: "fix", text: "Explosive tab, the forward tallies of the Explosive Moves program: read in two database reads instead of one per stored session; the breakout radar in two reads side by side instead of five one after another." },
      { kind: "fix", text: "Today tab and the drivers panel, macro readings: kept for half an hour in the site's store, so a page served by a newly started server no longer reads Yahoo and FRED again. Today's track record and the Under $10 lists read the store side by side instead of one query after another, and the Screener reads the board, the pre-market scan and the wider scan together." },
      { kind: "fix", text: "Futures and Currencies tabs, \"in context\" panels: they stopped at the first 80 markets of the price list, so 159 of the 239 currency pairs never appeared. Every market now reaches the table, 60 at a time, with \"Show 60 more\" and \"Show all\" buttons; futures come in their group order." },
    ],
  },
  {
    date: "2026-12-07",
    title: "Accuracy check of the figures on every tab: units, labels, signs and rounding corrected",
    changes: [
      { kind: "fix", text: "Coin pages, institutional card: the US spot ETF flows were treated as millions when the tracker gives dollars, so a $1.2 billion week read \"$-1234000000M\" and \"lost $1234000.00B\". They now read \"$-1.23B\" and \"lost $1.23B\"." },
      { kind: "fix", text: "Charts for coins: the yearly swing was scaled with the stock market's 252 trading days; coins trade every day, so it is now scaled with 365 (about 17% higher than before). The \"52w\" high and low lines, \"From 1-year high\" and the year percentile now cover 365 daily bars for coins and 260 for currencies. A chart with less than a year loaded says how many sessions or days it covers instead of \"52w\"." },
      { kind: "fix", text: "Stocks, Crypto and Chart pages: the 52-week high and low cards cover 365 days for a coin (they covered 252 bars, about 36 weeks). With less history than a year they are labelled with the number of sessions or days covered." },
      { kind: "fix", text: "Futures, Currencies and Commodities, CFTC tables (leveraged funds, hedge funds, managed money): the column headed \"Share of open interest\" is a net figure, long minus short, which can be negative (leveraged funds in 10-year notes were −39.5% on 2026-12-01). It is now headed \"Net, % of open interest\" and always shows + or −." },
      { kind: "fix", text: "Crypto tab, stablecoins in circulation: the one-day change was rounded to 0.1 and then shown to two decimals (+0.13% read +0.10%). It is now kept to 0.01." },
      { kind: "fix", text: "NFL game cards: the day's move beside each exchange's home-team chance was the stored side's move, which is sometimes the away team's, so its sign could be reversed. It is now the home team's move, and reads \"pts in a day\" (it is a one-day change, not since midnight)." },
      { kind: "fix", text: "NFL: the market-anchored figure's cap is now said as \"5 percentage points of win chance\", since \"points\" elsewhere on the page means points of margin." },
      { kind: "fix", text: "NFL props gap column: the gap was worked out from unrounded prices beside rounded ones (48¢ against 52% read \"+3\"). It is now the gap between the figures shown (\"+4\"). The Fed decision table's gap now carries its sign too." },
      { kind: "fix", text: "Chart swing, sentiment and squeeze percentiles read as ordinals (\"91st percentile\", not \"91th\")." },
      { kind: "fix", text: "Short squeeze watch, short-seller pain scenarios: the gain for a short opened at the average price was worked out against the close instead of the entry price. A fall from 5 to 4 now reads up 20% (was 25%), a rise from 50 to 100 down 100% (was 50%)." },
      { kind: "fix", text: "Explosive tab: the distance below the 52-week high read \"-12.0% below\"; it now reads \"12.0% below\", or \"at its 52-wk high\"." },
      { kind: "fix", text: "Stock pages, drivers panel: the squeeze setup score was said \"of 5\"; the score has six parts and runs 0 to 6." },
      { kind: "fix", text: "Picks: a stored close under the stop read \"−3.0% above the stop\"; it now reads \"3.0% below the stop\"." },
      { kind: "fix", text: "Under $10, growing revenue: when the year-ago quarter is published rounded (\"$3(m)\"), the change is now said as a range (\"up 3972% to 5329%\") instead of its most generous end (\"about 5329%\"). The Under $10 lists, the stock card and the portfolio's stale-figures check now count days from the New York date, not the UTC date that turns over at 7 or 8 p.m." },
    ],
  },
  {
    date: "2026-12-07",
    title: "Streaming prices on every chart and holding, one shared connection per feed, and a full option chain with greeks",
    changes: [
      { kind: "feature", text: "Prices on the board, every market page and Holdings now follow one shared stream per browser tab: one Yahoo connection for stocks, funds, futures and currencies, and one Coinbase connection for coins, instead of a connection per panel. A price asks for ticks only while it is on screen and stops when it scrolls away. While trades keep arriving it shows \"Live\" with a pulse; otherwise it shows how old the last trade is. Ticks before the open, after the close or overnight are labelled Pre-market, After hours or Overnight." },
      { kind: "feature", text: "The side panel now reads \"Live: N stocks, M coins streaming · last tick 1 s ago\". If a stream drops it says which one and that those prices fall back to the 15-second poll while it reconnects (with a growing wait)." },
      { kind: "feature", text: "Options tab and every stock page: a full option chain from Alpaca for each expiry in the next 120 days. It shows the strike ladder with bid, ask, last, volume, open interest, implied volatility, delta, gamma, theta and vega (each quote with its time), the at-the-money IV, put/call volume and open-interest ratios, the move the at-the-money straddle prices, an IV term-structure chart, and unusual activity (today's volume above yesterday's open interest). It refreshes every 15 seconds while it is on screen in market hours." },
      { kind: "data", text: "The chain uses Alpaca's free indicative feed. Alpaca calls it a derivative of the OPRA feed: its quotes are not the consolidated OPRA quote and its trades are 15 minutes late, so the chain is labelled that way and is never called real time. Open interest is the previous day's figure, from Alpaca's contracts list. All of it is display only: no pick, score or registered test uses it." },
    ],
  },
  {
    date: "2026-12-07",
    title: "Every US listing read daily, ADRs labelled, live prices in the directory, a wider nightly scan, and 147 more currency pairs and 48 more futures",
    changes: [
      { kind: "data", text: "Every US listing is now read once a day from Nasdaq Trader's two symbol files (the host the trading-halts reader already uses, under the same refusal rule): 13,270 listings on the 2026-12-04 files, 5,242 common stocks, 328 ADRs, 6,145 funds, 488 preferred shares, 409 warrants, 291 units, 119 rights and 248 notes. Test issues are left out. Until the first daily read is stored, the copy built from that read is used, and the page says which one it is showing." },
      { kind: "feature", text: "ADRs (a foreign company's shares held by a US bank) are now their own kind in the directory, the search box and the Sources tab, recognised from the security's name; four ADRs that stand for preferred shares (Itau Unibanco, Petrobras class A, Grupo Aval and Grupo Cibest) moved from \"preferred\" to \"ADR\"." },
      { kind: "feature", text: "The directory on the Stocks tab shows Yahoo's latest price, the day's change and the trade time for the rows on screen (at most 50 a read, again every minute while the page is open); a symbol Yahoo does not answer shows \"–\". The Sources tab has a new card with the counts by kind, the scans and the board's lists." },
      { kind: "feature", text: "A wider nightly scan: after the $1B+ scan has stored the close, the other 3,137 listed common stocks and ADRs are measured with the same four flags (large up or down day, 3-month high or low), 400 a collector run, so a full pass takes about 8 runs and no run gets longer. The Screener tab says how many of them were measured for the last session and lists the flagged ones at $1 or more. These flags have no tested record and feed nothing scored; the $1B+ scan, its tallies and every registered list are unchanged." },
      { kind: "data", text: "Currencies: 147 more pairs, every further G10 and emerging-market currency against the dollar and crosses against the euro, pound and yen that Yahoo answered with a current price on 2026-12-06 (a currency held at a fixed rate says so). Six that Yahoo did not answer or had not priced in over a week were left out." },
      { kind: "data", text: "Futures: 48 more front months that Yahoo answered as futures with a current print: micro and E-mini stock index contracts, the eleven S&P sector futures, the Nikkei, ultra 10-year and one-month SOFR, E-mini and micro energy and metals, aluminum, steel, four dairy contracts, more currency futures, and CME's micro bitcoin, micro ether, Solana and XRP futures. Contracts with no answer, only an alias, or an old print were left out." },
      { kind: "data", text: "Coins: every coin Coinbase trades against the dollar (399 online pairs on 2026-12-06) stays searchable with its own page and on the Crypto tab's exchange board. The four Coinbase pairs that trade only against USDC are fiat stablecoins (EURC, XSGD, AUDD, TGBP), so none was added." },
    ],
  },
  {
    date: "2026-12-07",
    title: "Economy, Politics, Weather and News: a release calendar, the Fed path, races grouped with price history, today's ladders against the thermometer, and headlines by company",
    changes: [
      { kind: "feature", text: "Economy: a calendar of the next 14 days of releases from the agencies' own schedules (the Fed's meeting table, BEA's release dates, the Census Bureau's calendar, the weekly jobless-claims rule), each with the Kalshi market that settles on it, its price, volume and read time. The Bureau of Labor Statistics' schedule page refuses this site, so a CPI or jobs release shows only when a listed market closes on it, and says so. Polymarket's economic questions are not read on this tab." },
      { kind: "data", text: "Economy: the last six prints of CPI, core CPI (both from a year earlier), the unemployment rate and payrolls (BLS data API), each with its change from the print before. No consensus forecast is read, so this is not a surprise against forecasts." },
      { kind: "feature", text: "Economy: the rate path fed funds futures price in for the next four Fed meetings (chained from the New York Fed's effective rate), and for the next decision the futures' hold/hike/cut split beside the Kalshi decision market's prices. Untested — shown as context, not used in any score. The tab also quotes the register's status for its outside-source picks (2026-12-02-outside-forward, our-pick-rule)." },
      { kind: "feature", text: "Politics: every listed Kalshi and Polymarket question grouped by race or topic (2028 race, Senate, House, governors, local, Congress and bills, the administration, courts, abroad), with volume, close date, the widest same-name gap with the other venue, the leading name's 30-day Polymarket price line and what it settles by. Kalshi price history is not read. Recent approval and generic-ballot polls from VoteHub with field dates and sample sizes. No politics pick has passed a test, so none is shown as one." },
      { kind: "feature", text: "Weather: for each station with a contract on today's climate day, the highest (or lowest) airport report so far with its time, the Weather Service's forecast, the crowd's and the site's chance per range, and which ranges today's observation has already ruled out or reached (with a one-degree margin, since the official climate report can differ from the airport report). The register's status of both weather forecasts is quoted beside it: the site's three-model pick lost its archive test and the Weather Service's own forecast is being scored forward." },
      { kind: "feature", text: "News: headlines grouped by the listed company or the market (oil, gold, bitcoin, the S&P 500, yields, the dollar) they name, each with the price move since it was published where a 15-minute Yahoo quote exists. Every headline is labelled \"Headline only — not checked\"; a move after a headline does not mean the story caused it." },
    ],
  },
  {
    date: "2026-12-07",
    title: "Today, Screener, Patterns, Volume spikes and Holdings: a since-the-close digest, a filterable screener table, tested records beside every pattern, spike follow-through and a holdings table",
    changes: [
      { kind: "feature", text: "Today now opens a \"since the close\" digest with a headline that says whether US stocks are in the pre-market, open, after hours, closed overnight, on a weekend or a holiday. Below it, one block each for index futures and world markets (each judged by its own market's hours), after-hours and pre-market movers, the squeeze watch, new entries on the Explosive board, Under $10 movers outside the session, coin driver strips, catalysts in the next two sessions, and the biggest day moves on Kalshi and Polymarket. Each block names its source and read time, quotes its test verdict as written, and links to its tab." },
      { kind: "feature", text: "Screener: one table of every flagged stock with the newer fields — after-hours move, squeeze score, how many independent drivers agree, days to cover, cash pile growing or shrinking, whether the company figures are behind a newer report, and the next company event. Filter on any of them, save filters as presets in this browser, sort any column, and download the rows shown as a CSV. Float shows \"–\": no free source the site reads has it." },
      { kind: "feature", text: "Patterns: every match now shows its pattern's tested record beside it (for example \"42 in 100 vs any day 41 in 100, verdict no edge\") and a three-month chart thumbnail." },
      { kind: "feature", text: "Volume spikes: each card says its volume against the 20 sessions before, the stock's next company event as a known reason, and what stored spikes of the same kind did over the next five sessions. That record starts from the site's own stored lists, shows a count until 30 are graded, and is labelled untested. Volume by time of day shows \"–\": minute bars are only stored for the indexes." },
      { kind: "feature", text: "Holdings: an \"At a glance\" table with each holding's latest price and whether its market is open, the day and week move, the distance to its ten-month line, gain since the price you typed, the next company event, and the squeeze, drivers, after-hours and cash pile readings where the site has them. Sort any column. Alerts on your own rules (below the line, a big day move, an event soon) are off until you turn them on." },
      { kind: "data", text: "The nightly volume-spike step now keeps each session's list (symbol and kind only) for about 400 days, so the follow-through record can grow. Nothing on these pages changes a registered list, test or verdict; none of it is advice." },
    ],
  },
  {
    date: "2026-12-07",
    title: "Futures, Currencies and Commodities: sessions, curves, positioning for every group, carry and central-bank days",
    changes: [
      { kind: "feature", text: "Futures tab: a new section lists every market by group (stock indexes, rates, energy, metals, grains, softs, livestock, currencies, crypto, world indexes, Treasury yields) with its session now (\"open\", or \"closed · reopens Sun 6 PM ET\" by its own exchange hours), the time of its last quote, the next contract against the front one (contango or backwardation, from Yahoo's contract-month quotes; \"–\" for indexes and yields, which have none), and CFTC positioning: leveraged funds for financial futures and managed money for commodities, with the week's change and where it sits in about three years of weeks, dated by the report's Tuesday." },
      { kind: "feature", text: "Futures tab: the Treasury curve from the Treasury's own daily file, with the 10-year less 2-year and 10-year less 3-month spreads, their month-ago and year-ago values, how many days in the past year each was inverted, and a one-year chart of both." },
      { kind: "feature", text: "Currencies tab: policy rates now come from each central bank's own data service for the dollar (the New York Fed's target range), euro, pound, Canadian dollar, Swiss franc, Norwegian and Swedish krona and Australian dollar; a carry table ranks each against the dollar (a rate older than the bank's latest announcement is flagged and left out of the ranking), with the bank's next announcement day copied from its own calendar (\"–\" where the calendar could not be read or ends). Each pair also shows 20- and 60-day realized volatility, and CFTC leveraged-fund positioning is shown for eight currency futures and the dollar index." },
      { kind: "feature", text: "Futures and currency market pages: a \"What moves this\" panel gathers these readings for the one market (session, curve, positioning, the month's past record for commodities, the Treasury curve and next Fed day for rate markets, both currencies' rates and meeting days for a pair). Commodity cards add a twelve-month chart of each calendar month's average past change." },
      { kind: "fix", text: "The Futures tab's VIX figure is now read from Yahoo Finance and the Fed's rate from the New York Fed, so the tabs no longer read Cboe's file host or FRED. USDA's WASDE schedule page refused the read on 2026-12-06, so the next release dates show \"–\" rather than dates from memory. All of this is context: none of it is used in any score, and none of it has been tested here as a signal." },
    ],
  },
  {
    date: "2026-12-07",
    title: "What's pushing this stock: twelve kinds of force on the Explosive and Under $10 tabs and every stock page, and the combined model tested on history",
    changes: [
      { kind: "feature", text: "What's pushing this stock: each stock page now has a panel of twelve cards (company figures, institutional flow, short squeeze, options, chart, the economy, the stock's sector, news, company events, share supply and trading, upcoming catalysts, and risk), each listing what is pushing up and what is pushing down, with its source and date and a tag saying whether that reading passed a test, showed no edge, or is untested. A card with nothing stored says so with a dash." },
      { kind: "feature", text: "The Explosive and Under $10 tabs now show a short drivers strip on every row (forces up, forces down, how many independent signals agree, the next catalyst) and a sortable drivers table below each list: tap a row for its twelve cards, and filter to squeeze stage 2 or more, a catalyst within 10 days, 3 or more independent signals agreeing, or no dilution seen (no offering filed in the last year and shares up less than 20%; the stored filings reader counts a year, so the brief's 90-day line is not available yet). Under $10 rows add dilution, trading halts, reverse splits and listing notices where stored. Coins show \"see crypto readings\"; engines that do not apply to a coin, future or currency say n/a. The lists themselves are unchanged." },
      { kind: "feature", text: "Independent signals: readings that moved together on history (a rank correlation of 0.5 or more, e.g. the 5-day and 20-day moves and distance above the 20-day average) count once, so \"3 independent signals agree\" means three groups, not three copies of one move. \"When the market may re-value this stock\" lists the next 30 days of earnings, ex-dividend, split, lock-up, Fed, CPI and jobs dates with their source." },
      { kind: "model", text: "The combined model tested on history before any result was seen (2026-12-07-drivers-ensemble-history): a walk-forward logistic model on 21 readings, 688,500 stock-dates of 3,791 stocks, predicting April 2023 to October 2026 (43 months). Verdict: no edge. At 1, 5, 10 and 30 sessions it was worse than simply using the base rate (Brier score 0.0018, 0.0015, 0.0019 and 0.0071 higher) and worse than 20-session momentum, in both halves, with calibration slopes near zero. So the panel shows each horizon's base rate (49, 51, 51 and 52 in 100 up) marked \"No tested edge\" instead of a model chance." },
      { kind: "model", text: "Its typical-range part did better: the 80% range for the next 1 and 5 sessions held 79.9% and 79.7% of the time, inside 76–84% in both halves, and the 10- and 30-session ranges (79.2% and 77.7%, misses skewed upward) were not; these figures are in the panel's method fold, and no per-stock range is drawn yet. A forward record (2026-12-07-drivers-ensemble-forward) now writes down the 5-session reading for every charted Explosive row after each close and grades it five sessions later." },
    ],
  },
  {
    date: "2026-12-07",
    title: "What's pushing this coin: the ten crypto price drivers on every coin page, and the owner's weights tested on eight years of history",
    changes: [
      { kind: "feature", text: "Every coin page now opens with \"What's pushing this coin\": ten cards (supply and demand, exchange and stablecoin flows, squeezes and liquidations, institutional buying, token supply, network use, macro, news, sentiment, liquidity), each with today's readings, where they come from and when they were read, what is pushing up and what is pushing down, and \"–\" with the reason when a figure is missing (exchange netflows, whale wallets, active addresses and unlocks are \"paid data only\"). New free data: money locked and fees per chain or protocol (DefiLlama), weekly code commits of each coin's main repository (GitHub), ether's supply after the burn (ultrasound.money), and each coin's 90-day correlation with the dollar and the Nasdaq." },
      { kind: "feature", text: "Also on each coin page: price against use (30- and 90-day change in fees, money locked and commits against the price, with whether the token actually captures that use: fee burn, buybacks, fee share or none, from a cited table) and the owner's favourite combination (network growth, falling exchange reserves, rising spot volume, funding not overheated, no big unlock, friendly macro), shown part by part for display only. A short driver strip now sits on the Crypto tab's coin rows and the Explosive tab's coin rows." },
      { kind: "model", text: "Tested before any result was seen (2026-12-07-crypto-drivers-history, 38 coins with two years of Coinbase history, 62,700 coin-days scored January 2021 to December 2026): neither the owner's weighted score nor a walk-forward model on the eleven drivers with a free long history told whether a coin would be higher 1, 7 or 30 days later better than the base rate or plain momentum (all six: no edge; the model did worse than the base rate at 7 and 30 days). So each coin page says \"No tested edge\" for the chance of a rise, and shows instead how often coins with a similar score went up over 7 days in the past (about 45 to 47 in 100; all coin-days 46 in 100)." },
      { kind: "model", text: "One part passed: the model's range for the next day (10% to 90%) held 79.0% of next-day moves, inside 75–85% in both halves, and beat a plain historical range. The 7- and 30-day ranges did not pass. A forward record (2026-12-07-crypto-drivers-forward) writes each coin's readings and frozen forecasts down every day before the outcome; it is judged on 2027-06-30." },
    ],
  },
  {
    date: "2026-12-07",
    title: "After hours and pre-market: what moved since the close, the overnight backdrop and the futures-implied open, tested on two years of history",
    changes: [
      { kind: "feature", text: "The Live tab's lead now shows, from the close to 20:00 and from 04:00 to the open (New York time), every stock on the site's lists that traded since the close: its last extended price, the move against the close, the move in units of its usual daily move, IEX volume against its usual (where read), how thin the reading is (\"3 trades on IEX\") and why, when known (earnings after the close or before the open, a trading halt). The table sorts and filters by list and size. Beside it: S&P 500, Nasdaq, Russell and Dow futures, bitcoin and ether since the close, the Asia and Europe indexes, and SPY and QQQ at their close moved by the futures (arithmetic, not a forecast)." },
      { kind: "feature", text: "The same reading shows as a chip on Explosive, Under $10 and Today's board rows (\"After hours +6.2% (3.1x usual move) · earnings after close\") and as a card on each stock page, until the next open. A new alert kind, \"after-hours mover\" (2.5 times the usual move or more), is off until you switch it on, and only covers starred stocks." },
      { kind: "model", text: "Tested before any result was seen (2026-12-07-after-hours-to-open-history, 265,524 stock-days on 596 stocks, February 2025 to December 2026): a big move by 20:00 was partly carried into the next open (about 32% of it on average) and the move by 09:25 more so (about 42%). But what happened after the open did not pass: in no size band, and neither with nor without earnings, did the 09:30-16:00 session reliably continue or reverse the move beyond the average stock and costs (verdict: did not pass). So the page says \"No tested edge\" for the session after the open and shows how often it went the same way in the past (about 47 to 52 in 100) as context only. Yahoo's extended-hours bars carry no volume, so a volume split could not be tested." },
      { kind: "model", text: "A forward record (2026-12-07-after-hours-forward) writes down each evening's 20:00 and each morning's 09:25 reading before the open and grades it after the close; nothing is judged until 120 sessions or the end of 2027." },
    ],
  },
  {
    date: "2026-12-07",
    title: "Crisper data: cross-checks, a cash-pile line, newer-quarter warnings, a wider Explosive list and bank figures",
    changes: [
      { kind: "data", text: "Two sources per number: once a day the site reads bitcoin, ether and solana from Coinbase, four currencies from the European Central Bank and (with its keys) five large stocks and funds from Alpaca, and compares each with the prices it shows. Any gap over 0.5% is listed on the Sources tab with both figures, and shows amber, never red, in the health check. Upcoming splits are checked too: once a split date has passed, the price history should be adjusted for it." },
      { kind: "data", text: "A day's move of more than 40% with no split, dividend or trading halt behind it is now held as \"unconfirmed\" on the price chart until a second read agrees, so a bad print is not taken for a real move." },
      { kind: "feature", text: "Is the cash pile growing? The Explosive tab, the Under $10 lists and each stock page now show cash plus short-term investments against the quarter before and a year earlier, with an arrow and the change, the net cash after debt, the runway when the company is burning cash, and the source and quarter date. Missing figures show \"–\"; the year-ago figure fills in as older quarters are kept." },
      { kind: "fix", text: "Out-of-date financials: when a company has reported a newer quarter than the one our source still shows, its figures now carry an amber label, \"Newer quarter reported YYYY-MM-DD, not yet in our source\", and the site re-reads it after each report until the new quarter appears. The health check counts how many are waiting." },
      { kind: "data", text: "Wider coverage: the Explosive list now takes in every US-listed common stock at $1 or more that traded at least $1 million that day, not only the site's own lists (Under $10 coverage is unchanged), and 52 more funds are tracked: sector, thematic, country and leveraged funds, the leveraged ones labelled as resetting daily." },
      { kind: "feature", text: "Banks on the Economy tab: the FDIC's latest bank failures, with assets and the estimated cost to the deposit fund, and the whole banking industry's deposits, loans, assets and quarterly profit against the quarter before and a year earlier. Untested context, in no score." },
      { kind: "fix", text: "Behind the scenes: every stored feed now has a written limit on how old it may get before the health check calls it stale (a test fails if a new feed has none), unit checks guard against percent and fraction, thousands and cents mix-ups and New York time slips, and the daily database check now also warns when the database grows more than 5% in a day or its memory hit rate drops under 99%." },
    ],
  },
  {
    date: "2026-12-07",
    title: "Catalysts on the price chart, model-against-market charts, tidier tabs, and NFL props with usage trends, matchups, weather and injuries on every line, and a short squeeze watch on the Explosive and Under $10 tabs, tested on history",
    changes: [
      { kind: "feature", text: "The price chart on each stock, coin, fund or currency page now flags the catalysts in the next 30 days: a stock's own earnings, ex-dividend, split and lock-up dates, and the Fed, CPI and jobs days for everything. The chart runs on into the next 30 days only when there is a flag to show; hover a flag for the date, the time and how sure the date is, or read the list under the chart. Turn them off with the Catalysts chip. Context only, not tested." },
      { kind: "feature", text: "The \"before expiry\" chip on the options flow table and each stock's Options flow card now shows the stock's next catalyst of any kind (earnings, ex-dividend, split, lock-up) from the catalysts store, and falls back to the earnings date where that store has nothing. The stock card also says what the next catalyst is and where the date came from." },
      { kind: "feature", text: "Model against market, as charts: on the NFL, Weather and Economy tabs and on the Tests tab, a calibration chart (how often the model's and the market's chances came true) and the running log-loss gap, model minus market, where below zero means the model was better. Each sits beside the registered verdict, quoted from its results file. The market was better for NFL games (by 0.025 log loss a game over 2018-2025) and for weather; no economic model has a scored record yet, so that tab shows the market's own calibration only." },
      { kind: "feature", text: "Polymarket's busiest markets: each now has a week's price chart with the outside view (how often questions priced in the same 10-cent band a day before close came true in the site's record, with its 95% range) and, when a market has closed, a marker at its result." },
      { kind: "fix", text: "Tidier tabs: wide tables (activity index, bet accuracy, jobless claims, calibration, options premium by stock, the weather pick check) now scroll sideways on a phone instead of spilling off the screen; times on the model portfolio, the exchange status, outside-source readings and the source check now carry their date when they are not from today; and a source that answers with nothing to list now says so instead of leaving a blank space." },
      { kind: "feature", text: "The NFL props tab now leads with this week's games (kickoff, weather, players out) and one sortable table of every player line: player, market, line, the exchange's price, the site's projection, the gap, a sportsbook's line where one was stored, the opponent's matchup rank and the player's usage trend, with chips for weather, injuries and teammates out." },
      { kind: "data", text: "Usage trends on every line and a player card on tap: snap share, target share, carry share, air-yard share and average depth of target, red-zone touches, and quarterbacks' pass and rush attempts, each for the last game, the last three and the season, with arrows and a six-week chart. From nflverse's weekly files the site already reads; no new source." },
      { kind: "data", text: "Defense against position: for each line's opponent, rushing yards, receiving yards, catches and touchdowns (passing yards for quarterbacks) given up per game to the player's position, its rank of 32, its last four games against the season, and its ratio to the league average." },
      { kind: "feature", text: "Kickoff weather chips (\"Wind 18 mph\", rain or snow chance, temperature; \"Indoors\" under a fixed or closed roof) from the NFL desk's existing stadium forecast, refreshed at most every 3 hours. Every usage, matchup, weather and injury figure is marked untested context and is used in no score." },
      { kind: "model", text: "The site's own props projection is now labelled \"Did not beat the market\" and is never shown as a pick; the sportsbook-line test and the fuller model gate are quoted with their current verdicts (both still running)." },
      { kind: "fix", text: "Option chain: the put/call open-interest ratio no longer goes blank because one newly listed contract has no open interest yet; it is shown when at least 80% of the contracts carry it." },
      { kind: "fix", text: "Percentile places now read as English ordinals (91st, 42nd, 63rd) instead of \"91th\" on the Futures, Explosive, squeeze and drivers readings." },
      { kind: "fix", text: "The Explosive tab opens much faster: its table shows the first 150 rows of the chosen order and filters, with buttons to show more or all. Before, it drew every row at once and took 10 seconds or more to appear." },
      { kind: "fix", text: "World stock indexes (Sydney, Tokyo, Amsterdam and 29 others), Treasury yields, the VIX and the futures that trade only part of the day (grains, coffee, sugar, cocoa, cotton, orange juice, cattle, hogs, lumber) are now judged by their own exchange's trading hours and breaks. Before, they were held to US futures hours, so an index whose exchange had closed hours earlier was flagged \"late\", and the daily health check stayed red." },
      { kind: "fix", text: "Coin pages: the dollar stablecoin supply change was shown 100 times too large (−70% for a 0.7% dip); it now reads in true percent. The 7-day volume figure and the Coinbase tape sample are now labelled as net (up-day minus down-day volume; net buying or selling), not as a share of buyers." },
      { kind: "fix", text: "The drivers strip's \"independent signals\" count now leaves out market-wide readings (bond yields, credit, the market's regime), which read the same for every stock and made every row look alike; they stay on the Macro and Regime cards as context." },
      { kind: "fix", text: "Faster and lighter: the Kalshi and Polymarket lists now re-read every 5 minutes while the tab is open (and when you come back to it), not every minute; the health check, list counts and categories read saved figures instead of counting every stored question each time; two new indexes speed up the outside-source lookups." },
      { kind: "fix", text: "The props record line no longer says our pick has the better record when the two are level; it now says they are level and which pick the page shows." },
      { kind: "model", text: "New forward test, registered before any outcome (2026-12-07-props-usage-matchup-forward): from week 14, every prop line is written down at least an hour before kickoff, and where the usage trend and the matchup rank agree, the exchange's price nudged toward that side is scored against the price itself. Nothing is judged until 400 agreeing lines have settled; it can only see a large edge." },
      { kind: "feature", text: "Short squeeze watch on the Explosive and Under $10 tabs, and a squeeze panel on every stock page: FINRA short interest (reported figures with their settlement date and the day this site first saw them), days to cover, the change since the report before, short interest as a share of shares outstanding where the SEC count is read, FINRA's daily short-sale volume (labelled as trading flow, not shorts held), the next catalyst, and five stage chips (accumulation, supply constraint, catalyst, initiation, acceleration). Under $10 rows also show shares outstanding, the share-count change over a year and recent offering papers, because dilution is the biggest risk for cheap stocks. Every row of both tabs' tables now carries squeeze chips. Float, borrow fee, utilization and fails-to-deliver show \"–\": float is not in any free source the site reads, Interactive Brokers' public borrow file could not be reached, utilization is paid data and the SEC refuses this site. High short interest is fuel, not a buy signal: most heavily shorted stocks don't squeeze." },
      { kind: "model", text: "Squeeze setups tested on nearly five years of history (March 2022 to October 2026) before any result was seen (2026-12-07-squeeze-setup-history, 322,641 stock-dates): a setup score (days to cover rank, short interest rising, close above its 20-day average, a 2x volume day in the last week, earnings within 10 sessions) gave better-calibrated chances than the base rate and days to cover alone for +25% within 10 sessions, +50% within 20 and −10% within 5, but NOT for +10% within 5 sessions. Verdict: passed in part (6 of 8). It predicts bigger moves both ways, not direction: in the top band +10% within 5 sessions came true 11 in 100 and −10% 10 in 100 (lowest band 7 and 6). The gains are small, and the top band did not beat the average after costs. Chances are shown as forecasts only for the three targets that passed; the rest show the band's past rate as description. The Explosive board's registered list does not change." },
      { kind: "feature", text: "Two new alert kinds for starred stocks, both off until switched on in the squeeze watch: \"squeeze watch\" (a stock joined the watch) and \"momentum confirmed\" (a watch stock up 10% in five sessions on heavy volume). A forward test of the watch list (2026-12-07-squeeze-watch-forward) was written down before any record and starts Monday." },
      { kind: "feature", text: "The Live tab now changes its lead with the clock: before the open it shows the biggest pre-market gaps (with the before-the-open scan's \"unusually large\" mark and each stock's next catalyst); in trading hours the biggest movers with relative volume where a list stores it; after the close the after-hours movers and tonight's and tomorrow morning's earnings; and when the market is shut the next session's dates, bitcoin and ether, and the prediction markets moving. Below it, \"What changed in the last 15 / 60 minutes\": the biggest moves this page has seen, new trading halts, new big or unusual calls, stocks joining the short-squeeze watch, economic releases as their time comes (actual and consensus show – because they are not read here) and the day's alerts. Also new: market internals (stocks up against down, live and for the last stored session, the share above their 50-day average, new 52-week highs and lows, VIX against VIX3M, put/call over the option chains read today, and each sector fund against SPY today and over five sessions), SPY and QQQ five-minute charts with VWAP and the day's release times marked, a live strip of the explosive and Under $10 lists sorted by today's move with each stock's squeeze-watch stage, and bitcoin and ether funding, open interest and forced closes. Each block says where its figures come from and how old they are; all of it is context, not a pick, and no list or test changed." },
      { kind: "feature", text: "The Kalshi and Polymarket tabs now lead with the markets themselves: the biggest movers over the day (and the hour, where Polymarket gives it) with their trading, markets opened in the last three days, what closes in the next 24 hours and the most traded, each with its source and the time its price was stored. The site's own picks appear only where a test passed; none has, so the box says \"Untested\" and lists what each test found." },
      { kind: "feature", text: "Each tab is cut into Politics, Economy, Weather, Sports, Crypto, Culture and Other, with counts, and filters for closing within a day, a spread of 3 cents or less, $1,000 or more traded a day, matched on the other exchange, and having a site model." },
      { kind: "feature", text: "Opening a market shows the Yes bid and ask, the spread before and after fees, the size at the best prices, the day's trading, open interest, time to close, who settles it with the rules, a week's price chart with the outside view, how often markets at its price came true (\"N in 100\", from the site's own records), and the same bet on the other exchange with the gap after fees (\"rules may differ\"). Kalshi markets add the order book's depth, the series' settled markets and the fee per order in cents; Polymarket markets add how much the ten largest holders own and the day's largest trades." },
      { kind: "feature", text: "Event view: every market of one event with a stacked chance bar and a sum check for one-winner fields (Yes asks adding up to under $1 after fees are flagged with the time they were seen, as they may be gone)." },
      { kind: "data", text: "Resolved in the last 7 days: each settled market with its price a day before close against the result, and a running Brier score for the exchange (descriptive). Polymarket also shows its own list of recently closed markets, read gently once an hour, and its largest trades of the day across every market, with a link to each trade's on-chain record (wallets left out)." },
      { kind: "fix", text: "Lighter on the database: the new board reads the stored list once every five minutes per server and never polls; every new query runs on an existing index. The refresh now also stores when each market opened, the hour's move and Kalshi's open interest (three new columns, nothing removed). Display only: nothing is a forecast, sizes a stake or places an order." },
      { kind: "feature", text: "Coin pages are now built for crypto, not stocks: no earnings, dividends or splits anywhere on a coin. Each coin page leads with buy and sell order flow: an hourly volume-delta chart (taker buying minus selling on OKX spot over the last week), how much is bid against offered within 1% and 2% of the price on Coinbase, a depth chart, the spread, and trades of $250k or more from Coinbase's latest tape (\"whale\" at $1M). Every figure carries its source and read time, and \"–\" when it is missing." },
      { kind: "feature", text: "A supply and demand card on every coin page: coins in circulation against the cap, Bitcoin's yearly new supply from the block reward, the dollar stablecoin supply's 7- and 30-day change, US spot Bitcoin fund flows, futures open interest, funding (with the H8 \"crowded longs\" line and its tested result), the futures premium, forced closes and OKX's long/short accounts. Token unlocks show \"–\" because only paid data has them." },
      { kind: "feature", text: "Tech and market catalysts for coins: network upgrades from a hand-checked, cited table (Ether's Glamsterdam fork on the Hoodi test network on Dec 15, and mainnet pencilled in for Jan 26, not yet locked), a Bitcoin halving countdown from the block height, Deribit quarterly and monthly expiries and CME futures expiries by rule, and the Fed and CPI days as market-wide. The coin's price chart flags these instead of stock dates, and gains panes for volume delta, funding, open interest and (Bitcoin) ETF flows, with the latest forced closes marked on the last bar. Stock charts are unchanged." },
      { kind: "feature", text: "The Explosive tab's Bitcoin and Ether rows show crypto readings beside the board's own: funding against the H8 line, the week's open-interest change, the last day's volume delta, the book imbalance and the next tech catalyst. Display only; the board's tilt and its registered test are unchanged." },
      { kind: "model", text: "New forward test, written down before any outcome (2026-12-07-crypto-orderflow-forward): from Monday each hour's taker buying against selling and the order book near the price are recorded for Bitcoin, Ether and Solana a few minutes after the hour, and checked 4 and 24 hours later against a coin flip and against the previous day's move. It is judged on March 7; until it passes, every order-flow figure is labelled untested context." },
    ],
  },
  {
    date: "2026-12-06",
    title: "Under $10 that stays up, a lighter database, 15 more free sources, a bets strategy view and the explosive-moves tests",
    changes: [
      { kind: "feature", text: "Upcoming catalysts for every stock: each stock row on the Under $10 lists, the explosive board, today's board and your holdings now shows its next catalyst, such as \"Earnings Thu after close · 4 days\", and a tap opens the next 30 days. Company dates (earnings, ex-dividend and pay dates, announced splits, IPO lock-up ends) sit beside market-wide ones (Fed decisions, CPI, jobs and PPI, GDP and PCE, options expiry, quad witching, index rebalances, holidays) and, for energy and farm names, EIA and USDA reports. Each says where it came from and whether it is confirmed or estimated; missing dates show as –." },
      { kind: "feature", text: "Each stock page has an Upcoming catalysts card near the top with a 30-day timeline, and Today has a \"Catalysts this week\" calendar filtered to your watchlist." },
      { kind: "model", text: "Catalysts tested on history (registered before the test ran, 2026-12-07-catalyst-range-coverage): in 2,920 earnings weeks of 44 large US stocks since 2009 the 80% weekly range held only 57% of the time, against 83% in other weeks, in both halves, with a clean placebo. Widening the range by each stock's usual earnings move brought it only to 71%, so that repair did not pass and no range or score changes. Catalysts are shown as context, and board and explosive rows carry an \"earnings inside the 20-session window · untested\" warning while a forward record (2026-12-07-catalyst-window-forward) checks whether those signals turn out differently." },
      { kind: "feature", text: "The Live tab now leads with what matters most: whether the market is open and how long until it opens or closes, a pulse strip (index futures, SPY, QQQ, DIA, IWM, VIX, the 10-year yield, the dollar, oil, gold, bitcoin, ether) with sparklines, today's catalysts with countdowns, movers among your watchlist and today's board, sector heat, the prediction markets that moved most in the last hour and headlines for your names. The full monitor of every market follows below." },
      { kind: "feature", text: "The Options tab now leads with \"Big and unusual calls today\": single contracts that traded at least 3x their open interest, carried an estimated premium of $250k or more ($1M+ marked whale), or burst out of a quiet short-dated strike, read from Nasdaq's delayed option chains for about 60 stocks a day. Each row shows volume, open interest, estimated premium, how far out of the money, days left, an earnings-before-expiry chip and a side guess that says \"bought-side likely\" only when the last trade printed at or above the ask (there is no trade tape). Filters for calls or puts, premium, expiry window and your watchlist. Untested, in no score." },
      { kind: "feature", text: "Next-morning check on flagged calls: open interest is updated overnight, so each flagged out-of-the-money call is re-read the next session and marked \"opened (confirmed next day)\" when open interest rose by at least half its volume, else \"likely closed/rolled\". A forward test of whether confirmed calls say anything about the stock over the next 20 sessions (2026-12-07-big-calls-forward) was written down before any record; it starts Monday." },
      { kind: "feature", text: "Each stock page has an Options flow card: the day's biggest contracts by estimated premium, the call and put premium split, open interest by strike around the price, max pain for the nearest expiry and the move the nearest straddle leaves room for. The Options tab also lists big BTC and ETH option trades from Deribit's public tape, where the taker's side is published." },
      { kind: "data", text: "Options data checks: OCC's daily volume file is now stored only when it looks complete (4,000 or more underlyings and rows at least 70% of the usual); a short file is tried again every 30 minutes and kept, marked partial, only after noon the next weekday. The Sources tab shows a daily options data-quality line with each source's freshness." },
      { kind: "feature", text: "A Commodities tab (under Markets): 24 commodities in five groups (energy, metals, grains and oilseeds, softs, livestock), each card leading with its price, day, week, month and year changes and its 52-week range." },
      { kind: "data", text: "Commodities: each card shows supply and demand with dates and sources. Energy: US crude, Cushing, gasoline and distillate stocks and refinery use against the same week in the five years before (EIA), and natural gas storage against EIA's 5-year average. Grains, cotton and sugar: USDA's latest US ending stocks, stocks-to-use, production and exports, with the change from last month's report. Cattle and hogs: USDA's beef and pork production. Gold: the 10-year real Treasury yield." },
      { kind: "data", text: "Commodities: the futures curve (the next listed contract months and whether the next is above or below the front), hedge-fund, producer and swap-dealer positions from the CFTC with each market's place in three years of weeks, how each calendar month has gone over the past ten years, and four spreads: the 3-2-1 refining margin, the soybean crush, gold/silver and soybeans/corn." },
      { kind: "feature", text: "Commodities: every figure is shown as untested context and is not used in any score. Missing figures show \"–\". Full tables (petroleum, gas storage by region, USDA balance sheets and meats, positioning for every market) and the method sit in closed sections at the foot of the tab." },
      { kind: "fix", text: "The daily health check no longer stays red over hosts that refuse this site for good (FRED's public files, Tennis Abstract, Cboe's file host). They are listed with the reason, never retried, and no longer hide new problems; a refusal from any other host still raises the alarm." },
      { kind: "feature", text: "New tab, Explosive stocks & assets (it replaces \"Before a sharp rise\"): stocks at any price, filterable by price band (under $10, $10-50, $50+) and sector, each row showing its fuel, spark and confirmation, business health (revenue growth, cash burn, runway), sentiment (options, media tone, attention), short interest and earnings; then coins, commodities and currencies with their supply and demand readings. Under $10 keeps its own coverage. A forward test of rows with all three parts (2026-12-06-explosive-board-forward) was written down before any record and starts Monday; until it is judged the list is context, not a promise." },
      { kind: "feature", text: "Sentiment, read as factors: each stock page has a Sentiment card, the Under $10 lists a Sentiment column and the Options tab a \"Sentiment today\" list. Options activity (calls-heavy, balanced or puts-heavy against every stock that day; the top fifth passed on history at 20 sessions, calls side only) and media (the tone of the company's recent headlines and its coverage against its own usual; untested) are shown side by side with short interest (untested), never added into a score. A forward test registered before any outcome asks whether good headlines add to heavy call buying; it starts with the 2026-12-07 session." },
      { kind: "feature", text: "Options lean scored on two years of daily options volume (registered before scoring): stocks whose options traded most toward calls (top fifth) beat the same-day average by 0.66% over the next 20 sessions (t 4.12, both halves positive, placebo clear). The 5-session version and the put side showed no edge. Survivors only, so the figure is likely flattered." },
      { kind: "feature", text: "Every tab now leads with its picks, stocks and markets. How each list is made, its tests, sources and caveats sit in a closed \"How this works\" section under it; every untested or not-yet-passed label stays visible." },
      { kind: "fix", text: "The bets lists load faster: which bets form one question is worked out once per exchange pass instead of on every list load, and a daily check now fails loudly if the database grows too large, slows down or fills with dead rows." },
      { kind: "fix", text: "Under $10 keeps its lists when the database does not answer: the page shows the last saved copy, saved three times each weekday, and says so. The stocks lead each section; how the lists work folds away beneath them." },
      { kind: "fix", text: "The database is woken far less. Open pages no longer nudge the collector, the timed pinger reaches the database only in two ten-minute windows an hour, and new indexes stop the bets table being read end to end on its most repeated lookups." },
      { kind: "fix", text: "A blank closing price at the source for a coin's finished day now reads as skipped coins, not a failed collector run. No older bar is used in its place." },
      { kind: "feature", text: "Fifteen more free sources, shown as untested context on nine tabs: BLS job openings, wages and prices and Treasury tax deposits on Economy; the Fed's dollar rates on Currencies; El Ni\u00f1o readings and the Drought Monitor on Weather; managed-money positions on Futures; market totals and open interest on Crypto; put/call ratios on Options; large Polymarket politics trades; ESPN QBR on NFL; the Reg SHO threshold list on Under $10." },
      { kind: "feature", text: "A strategy view on the bets tabs: a guide to the strategy families with what this site has tested, market-quality columns (spread, spread after fees, depth, volume, time to close, settlement source) with a quality filter, a log of every price gap seen, warning flags before scheduled releases, and related questions grouped. Nothing is sized or placed." },
      { kind: "feature", text: "Maker against taker on Kalshi history (registered 2026-12-06): makers buying at 91-99 cents made about 1.4 cents per dollar after fees and passed; the other three cells did not. The pass is narrow and uses the same archive as an earlier test that failed. Four forward tests start: cross-exchange lead and lag, large-trade imbalance, paper market making and how long price gaps last." },
      { kind: "model", text: "NFL: each matchup now leads with the betting market's win chance, a market-anchored figure and the gap between them. The figure starts from the market and moves it by small fixed amounts for a new starting quarterback, starters out, a short week or a bye, an early kickoff after crossing time zones eastward, and strong wind or likely rain or snow outdoors, never more than 5 points. It was written down as a test before any game was graded (2026-12-06-nfl-game-anchored-forward) and is judged from week 14 against the market by log loss and Brier. The closing line is very hard to beat and this is expected to lose or tie, so it is shown only as \"being tested\", never as a pick." },
      { kind: "feature", text: "NFL matchup cards show every variable as a chip: each side's quarterback, starters out, rest, travel and time zones, and kickoff weather, with \"–\" where a figure is missing. EPA per play, Elo and the line move are marked as untested context. The exchanges, the earlier model and the spread fold away under \"Other prices and ratings\", and the method sits in a closed section." },
      { kind: "feature", text: "Research: explosive moves. Four of the owner's hypotheses tested on history: heavily shorted stocks, the biggest one-day rise and high-volume gap-ups all fail here; crypto flushes after crowded longs are inconclusive on 22 events. Heavily shorted stocks with an earnings day and a heavy first five minutes, unusual calls, five-minute gap volume and crypto flushes now record forward. Shown on the Explosive tab." },
      { kind: "feature", text: "A new price chart on every stock, coin and fund page: candles with a volume pane coloured by up and down days, a log or linear scale, sixteen overlays (moving averages, Bollinger, Donchian, VWAP, Ichimoku cloud, pivots, Fibonacci, 52-week high and low, volume by price) and one lower pane at a time (RSI, Stochastic RSI, MACD, ATR, ADX, OBV), with a crosshair read-out of every value on screen. Splits and ex-dividend days are marked. A trend, swing and drawdown label sits above it, marked untested." },
      { kind: "model", text: "Seven chart indicators tested, written down before any result was read (registered 2026-12-06): RSI 14 extremes, the MACD histogram, the 200-day average, Bollinger %b, a Donchian breakout, ADX with trend and on-balance volume, alone and all together, on the 200 largest US stocks from 2012. None told the next five sessions' direction better than the base rate of up weeks on the final two years; the placebo check was clean. Each chip on the chart says so: \"tested: no edge\"." },
      { kind: "feature", text: "Where a tested range exists the chart draws it: the 12-month price range on stock pages, which held about 5 and 8 times in 10 on history. Nowhere else is a forecast cone drawn." },
      { kind: "feature", text: "Accuracy as charts: a calibration curve with 95% bars on the bets tests, a chart of how often each tested range held against what it said, and every registered test as one dot by day and verdict on the Tests page." },
    ],
  },
  {
    date: "2026-12-05",
    title: "Breakout detection, a deeper Under $10, options lean, an NFL desk, cleaner prices and more markets",
    changes: [
      { kind: "feature", text: "Breakout detection: an Explosion radar on the \"Before a sharp rise\" tab, a Breakout watchlist on the Screener and a breakout checklist on every stock, coin and futures page. Sixteen chart rules were tested on 3,898 stocks (2023-2026), 28 coins and 47 futures before being shown. Only the high tight flag on stocks (25.5% rose 50% within 60 sessions, against 7.0% for all stocks on the same days) and the trend template on futures passed, and neither beat the average return; the high tight flag also fell 40% far more often. Every other rule showed no edge. From 2026-12-07 every rule is also written down each session and graded later." },
      { kind: "feature", text: "Under $10: a breakout checklist for every listed stock in three gates (fuel: days to cover, short-sale share, call-heavy options, small market value; spark: recent 8-K, offering or listing notice; confirmation: volume surge and gap), each with its evidence grade and test status, under a box of base-rate warnings: heavily shorted stocks usually fall, extreme one-day winners lag the next month, and this checklist is itself a movers list." },
      { kind: "feature", text: "Under $10 also gains list-age and rank-change badges, phone cards, a running return bar for every flag still in its 20-session window with whether it has exploded yet, filed-fact warnings (listing notices, going-concern doubt, reverse splits, offerings, share growth, cash runway, insider buys), short-sale share over 5 days, days to cover, dollars traded, filters and sorting. An \"options busy\" mark now opens that row on the Options tab." },
      { kind: "feature", text: "Options lean: each stock page, Picks card and Under $10 row shows whether its listed options volume leans to calls or puts against its own usual. It is being tested on two years of OCC history and is used in no score; until a test passes it is shown in grey." },
      { kind: "feature", text: "NFL: weekly matchup cards with the betting market, Kalshi and Polymarket side by side, starting quarterbacks and changes, injuries, stadium weather, rest and travel and EPA ranks; team pages; a \"what moved this week\" panel; and props context. A free-data game model (Elo, EPA per play, rest, travel, quarterback changes) was tested on 2,219 games from 2018 to 2025 and the betting market was better (picks against the market lost 10.2% per bet on moneylines), so it is shown only as \"being tested\" and is written down before each game from week 14." },
      { kind: "feature", text: "More markets: 34 world stock indexes, four Treasury yields, 40 more currency pairs and every coin Coinbase trades against the dollar are now searchable and open as their own pages. Scored lists and tests are unchanged." },
      { kind: "fix", text: "Prices are checked before they are shown: one shared filter drops impossible bars (it removed three USD/Naira closes near 3 when the rate was about 300), and a live quote 5 times or a fifth of the last close is left out. A missing trade time no longer shows as 1970, the VIX card is dated, New York times are marked ET, and option chains for the expected move are re-read every 10 minutes in the session instead of hourly. Politics prices refresh every 10 minutes." },
      { kind: "feature", text: "Every tab was upgraded: Today's market strip, the Live watchlist and session pill, sortable boards with 5- and 20-day columns, a 52-week and moving-average grid on each asset page, quantities and values in Holdings, drawdowns and monthly returns in the $1K challenge, an \"if the month ended today\" preview in Portfolio, filters on Volume spikes, Screener, Patterns and NFL props, weather alerts, outlooks and tides, and Chicago Fed and New York Fed figures on Economy." },
      { kind: "feature", text: "The daily health check now judges every price feed's freshness against its market's hours, and the options and stored feeds' last writes." },
    ],
  },
  {
    date: "2026-12-05",
    title: "Private to the family, and a Claude connection",
    changes: [
      { kind: "feature", text: "Pulse Desk is now private to the family. Each person signs in with their own access code; removing a person or changing their code signs them out. Search engines are asked not to list the site." },
      { kind: "feature", text: "Family members can connect Claude to Pulse Desk (claude.ai connectors, the Desktop and phone apps, or Claude Code). Claude can read the desk's stored data: stocks, the Under $10 lists, screener and patterns, macro, boards, bets, weather, news, test results and feed health. It is read-only: it cannot trade, order or size anything, and it passes on each figure's test status." },
    ],
  },
  {
    date: "2026-12-05",
    title: "Every US listing, 30 new free sources, and the audit fixes for bets, markets and the collector",
    changes: [
      { kind: "feature", text: "Search now reaches every US-listed stock and fund, about 13,270 of them, and the Stocks tab has a searchable directory of them all. The board now carries 62 coins (was 18), 47 currencies (was 7) and 48 futures (was 14). Every scored list and test still uses the original markets." },
      { kind: "feature", text: "Each stock page gains four cards: the move the options market expects by the next monthly expiry, fundamentals and valuation from the company's SEC filings, insider purchases and sales (Form 4), and how much attention the company is getting. All are shown untested, in no score." },
      { kind: "feature", text: "Futures and Currencies tabs now show 1-day, 1-week, 1-month and 1-year changes, where each market sits in its 52-week range, Treasury yields, the VIX, large speculators' positions and central-bank policy rates. Holdings shows more per holding, and News is grouped by topic from more sources." },
      { kind: "feature", text: "Thirty new free sources, shown as context and used in no score: the settlement stations' official climate reports, today's running high and low, NOAA's daily archive, storm reports, space weather, earthquakes and FEMA declarations on Weather; New York Fed repo rates and holdings, Treasury cash, debt, deficit and auctions, Indeed job postings and the Dallas Fed weekly index on Macro; Bitcoin fund flows, network fees and hashrate, and funding and positioning from Deribit, Hyperliquid, OKX, Kraken and Bitfinex on Crypto; a week of prices for Polymarket's busiest markets; trending and new AI models, FDA approvals and recalls and CDC wastewater on News; NFL player usage from nflverse and station normals on Weather." },
      { kind: "feature", text: "Five more sources are built and switch on when their free key is set in Vercel: Census indicators (CENSUS_API_KEY), USDA crop progress (NASS_API_KEY), a film calendar (TMDB_API_KEY), college football (CFBD_API_KEY) and FINRA dark-pool volume (FINRA_CLIENT_ID and FINRA_CLIENT_SECRET)." },
      { kind: "fix", text: "Exchange bets are no longer voided because a market was missing from one reply, or because a read failed. A bet is voided only when the exchange says so, or 120 days after its real close with no result, and those are re-checked weekly. A failed read no longer voids Weather, Economy, Politics or Props rows either." },
      { kind: "fix", text: "The Economy and Politics pick score now counts only events where exactly one outcome can win; ladders such as \"Above 2.6%\" are no longer scored as picks. NFL picks are now the ones that stood an hour before kickoff, and the page no longer claims the bookmaker's pick is scored." },
      { kind: "fix", text: "The $1K challenge no longer marks the account at the wrong day's prices, adds every missed session to the yardstick, and pays dividends into cash instead of trailing its own yardstick by 2-3% a year. The Screener's 5-day grade no longer reads a stock split as a fall." },
      { kind: "fix", text: "Under $10 grades a stock that stops trading on its last close instead of dropping it, and its company figures fill in several times faster. The \"Before a sharp rise\" test keeps its own frozen list, so it cannot stop when the Under $10 list is rebuilt." },
      { kind: "fix", text: "Every closing-time rule now uses a New York market calendar with holidays and early closes, instead of fixed UTC hours that drifted with daylight saving. Coin entry levels are now set from the finished UTC day, not the running one." },
      { kind: "fix", text: "The collector now keeps to a time limit, cannot run twice at once, and marks a run failed when a step says it failed. Grading runs before the slower steps, so it is no longer the part cut off." },
      { kind: "fix", text: "The stock page header shows the live price, or \"\u2013\" before one is known, never 0.00. The Patterns tab no longer says Bitcoin is under its 50-day when it is not, reads only finished bars, and is worked out once per session instead of on every visit. The Bets list loads about twice as fast." },
      { kind: "feature", text: "A daily health check runs at 13:40 UTC, and a dot in the header shows its result. Weather, Economy, Politics, Props, NFL, News and the new panels show when their data was read." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Every tab now shows the data it was holding back, and 890 coins from Coinbase and Binance",
    changes: [
      { kind: "feature", text: "The Crypto tab now lists every coin Coinbase and Binance trade against the dollar, about 890 of them, side by side: price, 24-hour change, low, high, where the price sits in that range, money traded, number of trades and the gap between the two exchanges. It can be searched, sorted and filtered, and is re-read every two minutes. Facts from the exchanges, not a forecast." },
      { kind: "feature", text: "The Crypto tab also opens with the market's mood index for the last month and money moving in and out of the US bitcoin funds, fund by fund." },
      { kind: "feature", text: "\"Revenue jumped, price did not\" now reads 48 large companies instead of 8 and shows every one, flagged or not: revenue in dollars, the change on the quarter before and on a year earlier, the filing day, the price over 63 sessions and since the filing, and each company's last eight quarters. It says plainly that the flag is untested." },
      { kind: "fix", text: "Lists of stocks no longer jump: each row's \"on record\" lines used to vanish and come back whenever a live price changed. They now stay put." },
      { kind: "feature", text: "The Macro tab gains ten cards of facts: the next Fed decision, Treasury yields, the Cleveland Fed's inflation nowcast, the latest inflation and jobs figures, jobless claims, central-bank rates, what the UK rate market prices, mortgage rates, gas prices and airport traffic. Each names its source and is untested here." },
      { kind: "feature", text: "The bets pages now show what was stored but hidden: when each outside figure dates from and how it was worked out, bid and ask, each source's own miss beside the price's miss, volume traded, this site's own daily record of each question's prices, and the collector's last notes." },
      { kind: "feature", text: "The Tests tab now opens every test's full write-up (what passes, what kills it, the placebo, amendments) and every figure in its results file. The source watch shows its whole verdict and how long each source has been in its state." },
      { kind: "feature", text: "Weather shows the full forward record: by station, the placebo tally, the day-by-day log, and the history test by station and month. The Props page shows the stored sportsbook lines and the gate's counts." },
      { kind: "feature", text: "Setups, Portfolio, Screener, Plays, NFL, Economy, Politics and Record each show more of what they already held: the reasons and bands behind each setup, each half of history on its own, the whole stored scan with a lookup by symbol, all 40 names under the other rules, calibration by page, and how long each collector run took." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Every page of a stock, fund, future, currency or coin now shows all the site has on it",
    changes: [
      { kind: "feature", text: "Every coin's page now shows Coinbase and Binance side by side: last price, best bid and ask, the day's high and low, how much traded in 24 hours and 30 days, the number of trades, and the gap between the two exchanges. Both are read without a key when the page opens." },
      { kind: "feature", text: "A new block, \"What outside sources say\", on every Markets page. For coins: what futures traders pay to hold a bet, the move the options market expects and its chance of ending above today's price, money moving in and out of the US bitcoin funds, and the market's mood. For futures and currencies: the volatility index and Treasury readings where they apply. For everything: how futures traders are positioned (CFTC), short-sale volume (FINRA) and recent company filings (SEC). These sources were being read only for prediction-market questions; now they show on the asset's own page. They are facts and other markets' prices, not part of any rule here." },
      { kind: "feature", text: "Each stock's page now lists every price reading the tested rules use (returns over 1, 3, 6 and 12 months, distance from its high and low, against its 10-month average, months up, its usual swing, and how it compares with its sector), with where each sits among other stocks." },
      { kind: "feature", text: "The earnings block now shows analysts' forecasts for every coming quarter and year Nasdaq lists, with the highest and lowest forecast, the number of analysts and how many raised or cut in four weeks." },
      { kind: "feature", text: "Each stock's page now says which of this site's own lists name it: the Picks lists with its place, the model portfolio, and the latest Spikes list, each with that list's test verdict beside it." },
    ],
  },
  {
    date: "2026-12-02",
    title: "34 buy and sell rules tested, and a chance of beating earnings on every company",
    changes: [
      { kind: "model", text: "34 buy and sell rules, written down before any was run, were tested together on 23 years of month-end prices, with the pass bar set for the whole set so a rule cannot pass by being the luckiest of many. Four buy rules passed: the wildest tenth of stocks, stocks down 50% or more from their high, the weakest tenth over the two years before last, and strong stocks after a down month. No sell rule passed, so the site names no sell targets from rules. In every passing rule fewer than half the flagged stocks beat the average stock; a few very large winners carried the rest, and three of the four pick wild or fallen stocks, where failed companies missing from the history flatter the result most. The full table, passed or not, is at the foot of the Picks page." },
      { kind: "feature", text: "Each stock's page now says which of the passed rules flag it, with each rule's history and its flaw beside it." },
      { kind: "model", text: "Will a company beat analysts' profit forecast next quarter? Tested on 550 of the 600 largest companies, those with four reports on record: those that beat in all three earlier quarters beat again 91% of the time, those with none or one beat 49%. Four in five of all reports beat, so a beat is the usual result. The test has one quarter of outcomes; every chance shown is stored before the report and graded after it." },
      { kind: "feature", text: "Each company's page now shows the chance it beats at its next report, the expected date, analysts' forecast and how they have moved it in four weeks, and its last four results. It is worked out when the page opens. Funds, futures, currencies and coins say plainly that they have no earnings." },
    ],
  },
  {
    date: "2026-12-02",
    title: "A data audit: two fixes",
    changes: [
      { kind: "fix", text: "Under $10: short interest was missing from most cards because the reader kept only stocks worth $1 billion or more. It now keeps the Under $10 list's stocks as well, and re-reads the two latest reports to fill them in." },
      { kind: "fix", text: "Kalshi, Polymarket and Both exchanges: the \"Who to pick\" block took about 18 seconds to appear on every visit. It is now built once and kept for ten minutes. Its prices were already stored ones, and the block still states their time." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Every stock's recorded facts now sit beside its prediction",
    changes: [
      { kind: "feature", text: "Each stock's page, every stock on the Picks page and every business note on Under $10 now shows what the site has on record for that stock: any trading halt this week, the move the options market prices in, how many shares are sold short and how that changed, and what analysts and insiders did. These are facts beside the prediction, not part of it: none is used by any rule or ranking, and none has been tested as a sign of where the price goes." },
      { kind: "data", text: "Analysts' forecast changes and insiders' trades are now collected for the stocks on the Picks lists as well, about 40 more names, read a few at a time." },
    ],
  },
  {
    date: "2026-12-02",
    title: "A watch on every data source",
    changes: [
      { kind: "feature", text: "The site now keeps a record of whether each of its outside data sources is answering and for how long any has been down. Sources it cannot probe directly are judged by when their reader last stored anything. A daily job emails the owner when a source has been down, or a reader has stopped itself, for a day or more. The Tests page shows the watch's last verdict above the list of sources." },
      { kind: "fix", text: "A reader that stopped itself for good after one refusal now gets one more try a week later, so a single refusal cannot switch a source off for ever unnoticed." },
    ],
  },
  {
    date: "2026-12-02",
    title: "A 12-month price target on every stock, and Binance's price on crypto questions",
    changes: [
      { kind: "model", text: "Every stock's page now shows a 12-month price target with a likely range, a wider range and the reasons. The ranges come from the stock's own monthly swing. The test written down beforehand passed: across 380,830 stock-months the narrower range held the price a year later 49% and 47% of the time in the two halves of history (it says 50%), and the wider one 76% and 80% (it says 80%). The single target number is much less exact: it missed by 19% at the median and by more than 36% one time in four. Some years were far worse: for ranges set in 2007 the wider range held only 40% of the time." },
      { kind: "data", text: "Beside it, analysts' average target with its lowest and highest and how many analysts say buy, hold or sell, from Nasdaq. It is labelled as theirs and untested here; each one read is stored so it can be graded in a year." },
      { kind: "data", text: "Crypto questions that settle on Binance now show Binance's own price for the pair in the rules (last finished minute and the 24-hour range), from Binance's public market-data address, which needs no key. Context only: it gives no chance and changes no forecast." },
    ],
  },
  {
    date: "2026-12-02",
    title: "A Picks page, whose history test found no edge",
    changes: [
      { kind: "model", text: "Picks: a score re-learned each month from nine price readings ranks every stock, and the page lists the 20 it ranks highest and the 20 it ranks lowest. The test written down before any data was read found no edge for either list. On history the highest-ranked 20 returned 18.3% a year after costs against 17.2% for the average stock, with a worse worst fall (62% against 49%); 44% of picks trailed the average and 38% lost money. The lowest-ranked list did not trail the average either. The page says this first, and the list is headed \"What the model ranks highest\", not \"buy\"." },
      { kind: "feature", text: "Picks: from the next month-end the lists are written before the open, never edited, and graded a month later. Three pretend $100,000 accounts follow them (with stops, without stops, and the average stock). The forward record is judged once, at 36 graded months." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Three more free data sources: trading halts, short interest, analysts and insiders",
    changes: [
      { kind: "data", text: "Screener: a Trading halts section lists today's halts and pauses from Nasdaq Trader's public feed, with the reason for each and the time trading was set to restart." },
      { kind: "data", text: "Screener: a Shares sold short section reads FINRA's twice-monthly short interest report: the stocks that would take longest to buy back, and the biggest rises since the last report. The report is about two weeks old when it comes out." },
      { kind: "data", text: "Screener: a section on analysts' forecast changes and insiders' trades for the stocks the site already lists, from daily copies of Nasdaq's pages. None of the three is used by any rule or ranking yet; they are shown as facts only." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Business notes can be checked against the company's own SEC filings",
    changes: [
      { kind: "data", text: "Under $10: for each flagged stock, the revenue figure can now be compared with the company's own quarterly filing with the SEC. When the two match, the card says so and gives the filing date. When they disagree, or the usual source's figures look wrong, the SEC's figure is shown instead, with the reason. This is off until a contact address is set on the host, which the SEC asks of every automated reader; it needs no key." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Under $10: the business notes are checked before they are shown",
    changes: [
      { kind: "fix", text: "One company was described as having revenue up 1153% on a year ago. The source's figures for it were wrong: a quarter was missing and another was far out of line with the quarters around it. Figures like that are now caught, no growth figure is given, and the reason is shown. The growth lists carry the same caution." },
      { kind: "fix", text: "A company with no sales yet was shown as having no figures on file. It is now described from its cash: how much it holds, how much the business used in the latest quarter and over the last four, and how long the cash lasts at that rate." },
      { kind: "feature", text: "Each flagged stock now has a card: what the company does and its size, revenue in dollars beside the year-earlier figure, cash and cash use, the two newest headlines with links, and when the figures were filed and read. A single quarter of cash use is no longer turned into a runway when the business brought cash in over the year." },
    ],
  },
  {
    date: "2026-12-02",
    title: "A scan before the open each morning",
    changes: [
      { kind: "feature", text: "Screener: a new Before the open section. Each weekday from 8:00 a.m. New York time until the open, about every half hour, every stock's last pre-market trade is compared with its last close, and stocks that have moved at least 2.5 times their usual daily move are listed. The trades come from one exchange through Alpaca's free feed, so many stocks have no trade to read; the page says how many did. The after-close scan is unchanged: it can only run once a session has finished." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Alpaca's free market data is wired in, waiting for its keys",
    changes: [
      { kind: "data", text: "Options: the largest contracts and the implied move for the watch list can now be read from Alpaca's free option feed (15 minutes late, no open interest), once an hour in market hours. Cboe refuses this site, so this section has been empty; it fills once the two Alpaca keys are added on the host. The page says whether Alpaca is connected and whether its last read was accepted." },
      { kind: "data", text: "Live: when Yahoo gives no answer for a stock's price, the price is read from Alpaca instead (the last trade on the IEX exchange), and the page says how many prices came that way." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Three more registered results: exit rules, the portfolio re-run, and a forward test of the sharp-rise score",
    changes: [
      { kind: "model", text: "Exit rules on the sharp-rise picks (trailing stop, fixed stop, profit target, selling half): none did better than simply holding for 60 sessions, in either half of history. The full table is on the study page." },
      { kind: "model", text: "The model stock portfolio was run again on complete monthly prices, as its dated amendment required. The result is the same: no edge. It returned 29.6% a year against 18.4% for owning every stock, with a worst fall of 66% against 49%, but the gap was 1.59 and 1.97 standard errors in the two halves against the 2 needed in both. Both runs are shown side by side." },
      { kind: "feature", text: "The sharp-rise score is now tested forward: each week its top tenth is written down before the next session opens and scored 60 sessions later against every eligible stock. It is judged once, at 26 scored weeks or on 2028-01-31. It is a test, not a buy list." },
    ],
  },
  {
    date: "2026-12-02",
    title: "A full bug audit: 16 fixes",
    changes: [
      { kind: "fix", text: "Records: price levels for stocks, funds, futures and currencies were written again on Saturday and Sunday from Friday's prices, so Friday counted two or three times; that has stopped. Levels and the options test are no longer scored on a day that is still trading. Toncoin's levels were being built from the wrong token's history and are now left out. One delayed prediction-market question can no longer hold up the scoring of every other one, and the count of scored questions is now the true total." },
      { kind: "fix", text: "Pages: the What works and Today pages measured a fund's room against the wrong line and could disagree with the action board; all three now use the same level. A price shown out of market hours is called the last price, not live. A coin whose stream drops now falls back to a polled price instead of freezing. A question on the Kalshi and Polymarket pages is marked live only when its leading outcome has a live quote, and its closing time reads the same in the list and when opened. A partly failed refresh no longer makes markets vanish from the board. The price-alert box no longer crashes where the browser blocks storage." },
      { kind: "fix", text: "Behind the scenes: a dropped database connection can no longer end a collector run midway, the health check no longer reads as fine on one coin's price alone, and a cached note about a holding can no longer be set by one request for everyone else. Fourteen other reported problems were checked and found not to be bugs." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Four coins were showing the wrong prices",
    changes: [
      { kind: "fix", text: "TON, UNI, APT and SUI on the Crypto page read their prices and history from the wrong place: TON showed a different, nearly dead token, and the other three often had no price. All four now read the right coin. Toncoin's history comes from the exchange's own daily candles and goes back about a year, shorter than the other coins'. The live prices from the exchange were always correct; the daily history and anything computed from it for these four were not." },
    ],
  },
  {
    date: "2026-12-02",
    title: "A study of what comes before a sharp rise",
    changes: [
      { kind: "model", text: "New page under Find, Before a sharp rise. Thirty conditions were fixed in advance, searched on 2022 to 2024 and checked on 2025 to 2026. Thirteen repeated, and they mostly say one thing: the stock already swings hard, has fallen far, or trades at a low price. None of the 14 market-wide conditions (rates, the VIX, the dollar, oil, the month) repeated. A score built on the earlier years picked a top tenth that had a close 50% higher within 60 sessions 27.7% of the time against 8.0% for any stock. The same picks had a close 40% lower 18.3% of the time against 5.1%, and the typical pick ended no higher than the typical stock. So it finds stocks that move a lot, in both directions, not winners." },
      { kind: "data", text: "Known flaws, stated on the page: companies that failed are missing, prices are adjusted for later splits (which makes some past winners look cheaper than they were), and five years is one market cycle. The score is history only and is not shown on any stock until it has been tested forward." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Three tests of when to buy",
    changes: [
      { kind: "model", text: "Open or close: across 224 stocks, stock funds, bond funds, commodity funds, futures and currencies, buying at the open or at the close made no clear difference. Coins read as better at the open, but that rests on one coin (TON) whose price history looks wrong, so it is not a finding to use." },
      { kind: "model", text: "All at once or spread out: over 24 months, putting the money in at once ended ahead of spreading it over 3, 6 or 12 months in 45% to 72% of past starts. The lead held in both halves of history only for single stocks. Spreading did make the bad cases less bad for US stock funds, gold and commodities, and single stocks. Coins gave no answer." },
      { kind: "model", text: "After an earnings jump: buying at the close after a stock moved 5% or more on its report was no better than the average stock over the next 20 sessions, up or down (9,033 jumps and 8,336 falls over five years). No edge either way. All three cards are on the Tests page." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Portfolio: a model stock portfolio run with fake money",
    changes: [
      { kind: "feature", text: "The Portfolio page now opens with a model stock portfolio: the 20 stocks one fixed rule holds, when each was bought, how long it has been held, how close it is to being sold, and the next review date. On history a holding stayed about 9 months. A pretend $100,000 follows the holdings, shown at live prices beside the same money spread across every stock, with every fake trade and its reason. No real money is involved and the site places no trades." },
      { kind: "model", text: "The rule's test was written down first and it did not pass. Over 2001 to 2026 it returned 28.2% a year against 20.3% for owning every stock, but it was not ahead by enough in both halves of history (0.4 and 2.0 standard errors; 2 were needed in both), and its worst fall was 69% against 51%. So the list is what the rule holds, not a recommendation. About a quarter of the stocks in the saved price file had prices only every third month and were left out of both sides. It is now scored forward, month by month." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Under $10: is the business growing, and is the news good?",
    changes: [
      { kind: "feature", text: "The Under $10 page now reads each cheap company's last quarters and recent headlines. Three lists: growing revenue (up 25% on a year ago and rising in 3 of the last 4 quarters), early revenue (sales just starting or doubling, with cash for at least four more quarters), and either of those with headlines leaning positive. Each stock gets one plain sentence. Customer numbers are not in any free filing data, so revenue stands in for them. Figures are read for about 40 companies a pass, so the lists fill over days and weeks. Nothing here has passed a test: each list is judged forward, at 200 flagged stocks." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Options activity for every US stock",
    changes: [
      { kind: "feature", text: "New page, Options: each day's call and put volume for about 4,400 stocks, from the options clearing house's own daily file. It lists the most active, and stocks trading at least three times their own usual volume (that list fills once ten sessions are on record), with the lean between calls and puts. For a short watch list it adds the largest contracts and the move the options imply, 15 minutes delayed, if that source answers the server. This is end-of-day data, not live flow, and heavy call volume is often hedging, not a bet on a rise." },
      { kind: "data", text: "A forward test was registered first: after an unusual, one-sided options day, is the stock's next five sessions better or worse than the average stock's? Flags are written before outcomes and judged once at 300 per side." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Stocks under $10, and a Live page watching about 1,100 markets",
    changes: [
      { kind: "feature", text: "New page, Under $10: each session after the close, two fixed rules flag cheap stocks (a three-month high on three times the usual volume; the strongest 20-session risers). Each list sits beside its record. On five years of history the flags jumped 30% within 20 sessions about 20 times in 100, against 12 in 100 for any cheap stock, and fell 30% about 11 times in 100 against 6. So they move more both ways. History is flattered by companies that died and are missing; a forward record, written before outcomes, decides at 300 flags. A list with a record, not a recommendation." },
      { kind: "feature", text: "New page, Live: prices for the board, the 1,000 largest US stocks, futures, currencies and many more coins, streamed with no key. Each price is marked live (under a minute old), delayed or closed, with its age. Stock prices stream only while the market is open; the feeds are free and unofficial." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Continued testing: our models are now scored against the crowd every week",
    changes: [
      { kind: "model", text: "The mortgage-rate and gas-price models now sit a weekly exam. At a fixed hour each week, before the answer exists, the site writes down the crowd's prices and our chances for the same question, then scores both when it settles. The Model page shows the running score. Nothing is decided before 40 weeks; under 30 the test is void." },
      { kind: "data", text: "A forward weather log began: once a day, at a fixed hour, the Weather Service's own station forecast and two other forecasts each name tomorrow's range beside the crowd's favourite. The Weather page shows the count. It needs 300 station-days before it says anything." },
      { kind: "data", text: "Two props tests started collecting: a sportsbook's price for the same player line, and the exchange's prices six hours before each line closes, frozen for a fuller player model to be judged on. Both read 'running' until enough lines settle." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Two picks on every card: our own call, and the pick with the better record",
    changes: [
      { kind: "feature", text: "Every events card now shows both. Our pick stays our own call on how it ends, whatever the prices say. Under it, a new line names the pick with the better record on that page so far: ours only where the two have differed on at least 20 settled events and ours was right at least as often, and where our call has not lost a test against the crowd; otherwise the crowd's. It is recomputed as events settle and can change sides. The rule was written into the register before any page showed it." },
      { kind: "data", text: "Politics picks from an outside source are now written down daily with the source's chance for each outcome, so that page gets a score of its own as questions settle." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Our own forecasts for mortgage rates and gas, and a weather test the model lost",
    changes: [
      { kind: "model", text: "Two new models of this site's own now supply our pick on their Economy cards. Mortgage rates: last week's published rate plus the share of this week's Treasury move that has historically carried through (fitted on 209 weeks; on later weeks held back from the fit it clearly beat assuming no change). Weekly gas: today's national average carried forward by part of last week's retail and wholesale drift (fitted on 782 weeks). Both were frozen before any crowd price was scored, and neither has yet been compared with the crowd: that record starts now." },
      { kind: "model", text: "Lost: on 834 past station-days the weather forecast's likeliest range was right 273 times and the crowd's favourite 373, behind at every station and in every month. The Weather page says so above the picks. Our pick there is still our own forecast, because that is what the pick means." },
      { kind: "fix", text: "Two corrections written into the record. The mortgage test's weekly crowd reading moves from Tuesday to Wednesday, because Tuesday's Treasury close is not published in time. The gas test admits its fit was frozen three minutes after a count that read archived prices (no outcome was read), and drops its archive arm, which would have selected on the crowd's own price." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Our pick is our own call again, whatever the crowd is paying",
    changes: [
      { kind: "model", text: "The two picks now mean two different things. The crowd pick is what people are paying right now and moves with the prices. Our pick is this site's own call on how it ends: the weather forecast's likeliest range, the player model's side of each line, the outside source's call on Economy and Politics, and the average of the bookmakers on NFL games. This replaces this morning's rule, which copied the crowd wherever our own call had not proven itself." },
      { kind: "feature", text: "Where the site has no view of its own, the card says so and shows the crowd's pick, labelled as the crowd's. The score at the top of each page still counts how often each pick has been right; showing our own call is not a claim that it beats the crowd." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Five studies written down this morning are back: one passed, one failed, three could not be decided",
    changes: [
      { kind: "model", text: "Passed: on 154,374 past soccer matches, a different way of taking the bookmaker's cut out of the odds (the power method) gave very slightly better chances than plain scaling, so soccer odds now use it. The gain is tiny, under a tenth of one percent of the score, and German top-flight games went the other way." },
      { kind: "model", text: "Failed: weeks with a Fed rate announcement were not measurably bigger for two Treasury funds once recent swing is known, so bond funds keep one weekly range. The check was labelled 'likely too few to tell' before the data was read, so this is not proof that Fed weeks are no bigger." },
      { kind: "model", text: "Void, saying nothing either way: the earnings-week swing forecast (the earnings dates failed the trading-volume check, 57 report days in 100 against 90 needed); Polymarket's record read from the blockchain (the one public server allowed stopped answering after 500 of 57,527 questions, and it was not asked again); and a day-ahead range for a bet's own price (its scramble check also beat the yardstick, and it would have failed anyway: its 80-in-100 range caught 76). No range is shown on bet cards or for single stocks." },
    ],
  },
  {
    date: "2026-12-02",
    title: "The new sources now show on the cards, and the bookmakers' consensus is being scored",
    changes: [
      { kind: "data", text: "Eight keys are live: FRED, The Odds API, EIA, BEA, BLS, Alpha Vantage, CoinGecko and GNews. Macro series now come from FRED's official API." },
      { kind: "feature", text: "Each Economy and Politics card has a short list, 'What outside sources say': up to four figures about that question, each with its source named and linked, such as the official gas price, the latest GDP release or a central-bank nowcast." },
      { kind: "feature", text: "Each NFL game shows the bookmakers' consensus: the average of every listed book's winner line with each margin taken out, and how far the books are apart." },
      { kind: "model", text: "Whether any of this improves the picks is not known yet, and nothing here moves a pick. The bookmakers' consensus was admitted to the scored forward record by a dated amendment written before any of its reads was scored, so it will be compared with the crowd as games settle. The other new sources state figures, not chances; they feed the tests already written down (weekly gas uses EIA)." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Our pick now follows the crowd until a model has earned a say",
    changes: [
      { kind: "model", text: "On Weather, Props, Economy and Politics the pick shown as ours is now the crowd's, because nothing tested here has beaten the crowd on those pages: on weather, where the two differed, the crowd was right 5 times of 6 and our forecast none. Our model's own call is still shown beside it, for reference, and still scored. A model can move the pick only after passing a test written down before its data is read, and then only by a weight fitted on settled events." },
      { kind: "feature", text: "The score panel on each events page now counts the crowd's pick, our model's call, and the events where our pick deferred to the crowd. Deferring is counted as matching the crowd, never as a win." },
      { kind: "model", text: "Five tests were written down before any of their data is read, each a way a model could earn a say: whether the weather model's pick is right as often as the crowd's, mortgage rates from the week's Treasury move, a sportsbook's price for the same player line, a fuller player model mixed into the crowd's price, and weekly gas three days ahead. The plan behind them is in research/beat-the-crowd-plan-2026-12-02.md." },
    ],
  },
  {
    date: "2026-12-02",
    title: "A live check of every connection, and eleven sources ready for a free key",
    changes: [
      { kind: "feature", text: "The Model page now tests every outside source the site reads, about a hundred of them, and says which are connected, which are refusing and which are waiting for a key. Each source is asked once and the answer kept for half an hour." },
      { kind: "data", text: "Readers are in place for free sources that need a sign-up, each silent until its key is saved on the server: bookmakers' consensus lines (The Odds API), official energy prices (EIA), GDP and PCE releases (BEA), a larger daily allowance for jobs and inflation figures (BLS), bills in Congress and campaign fundraising (api.data.gov), companies' full record of beating earnings estimates (Alpha Vantage), coin market caps and dominance (CoinGecko), and headlines from the New York Times and GNews. The Model page lists each one with its sign-up page and what it adds." },
      { kind: "data", text: "Built and deliberately not switched on, because the provider's terms do not fit a site others can open: signed-in Kalshi access (its developer agreement bars storing or showing its data except for one's own trading), Finnhub (no sharing of its data), and Tiingo, which is kept for research scripts on the owner's computer only. Metaculus was built but its free token returns no community forecast, and The Guardian's key is left unused until its terms on text analysis are read." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Six new tests written down, in areas the site had never studied",
    changes: [
      { kind: "model", text: "A research run went through every kind of prediction the site makes and listed what had never been tested; a skeptic then tried to knock down each idea. Eight ideas were thrown out with reasons. Six tests were written into the register before any of their data was read: which way of removing a bookmaker's margin is most accurate; how far a stock moves in its earnings week; whether bond funds swing more in Fed-meeting weeks; Polymarket's record with outcomes read from the blockchain; a day-ahead range for a bet's own price; and whether thinly quoted bets are less accurate. The first five are running now. The sixth fills in as bets settle, and the time of day of each daily mark is now kept for it." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Seventeen more outside sources under each bet",
    changes: [
      { kind: "data", text: "New prices from real money elsewhere: Betfair Exchange and bookmaker-average odds for European league soccer (from football-data.co.uk, written about twice a week, and each read says how old it is), one sportsbook's current line for UFC, boxing, cricket, esports and soccer outside Europe's leagues, and Hyperliquid's outcome markets. New models: the New York Fed's growth nowcast and T-Rank for college basketball. New background figures on the questions that settle on them: AAA's national gas price, weekly jobless claims, Rotten Tomatoes scores, Netflix's weekly Top 10, Steam player counts, CDC case counts, poll averages, spot Bitcoin fund flows, prices and funding for eleven more coins, AI model release pages and usage share, and the crypto Fear and Greed index." },
      { kind: "model", text: "Only one of the new sources is scored in the paper-trade record: the sportsbook's current line, on the same terms as the lines already scored. The soccer file can be four days old and Hyperliquid tracks Polymarket too closely to be an independent view, so both are shown and logged but not scored. That rule was written into the register before any of them produced a figure." },
      { kind: "data", text: "Looked for and not added: upcoming tennis odds (no key-less source answers), RealClearPolling's approval average (it blocks automated readers), and four smaller prediction venues that were empty, unreachable or copies of Polymarket." },
    ],
  },
  {
    date: "2026-12-02",
    title: "A crowd pick and our pick on every events page",
    changes: [
      { kind: "feature", text: "The same two boxes now sit on Politics, Weather, NFL and NFL props. Politics: the price's favourite beside an outside source's (polls, another market) where one states a chance, else the crowd's. Weather: the range the crowd favours beside the range the corrected three-model forecast favours, with a reminder that the crowd has scored better where they differ. NFL props: each line reads as a pick (Yes or No, with its chance) for the crowd and for the model, bold where they differ. NFL games: the line's favourite; this site has no tested model of who wins a game, so our pick there is the crowd's and the card says so." },
      { kind: "feature", text: "Each release on the Economy page now shows two picks side by side. The crowd pick is what the prices favour: the favourite of a set of choices, or the middle value of a ladder. Our pick comes from a named outside source where one states a chance for that release (rate futures for a Fed decision, the Cleveland Fed's nowcast for inflation); where the two differ the card is outlined and says on which line. Where no source speaks, our pick is the crowd's and the card says so. The source's chance for each line is written down daily beside the crowd's, so the two can be scored against each other once the releases are out." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Kalshi is asked more gently, so its prices stay fresher",
    changes: [
      { kind: "fix", text: "Kalshi had been refusing this site's requests on and off, leaving its prices up to an hour old. Every request to Kalshi, from any part of the site, now takes its turn in one queue a fixed gap apart; two visitors asking the same thing within a few seconds share one answer; a refusal is no longer retried; and the collector reads at most ten Kalshi questions live per run where it had been allowed 150. After a refusal the site waits fifteen minutes, down from thirty." },
    ],
  },
  {
    date: "2026-12-02",
    title: "The exchange tabs audited and rebuilt, and one simple card for every market",
    changes: [
      { kind: "fix", text: "Every figure on thirty Polymarket questions was checked against Polymarket's own data at the same moment, and the faults found were fixed: the day's move shown for the wrong side of a two-sided bet, 'live' shown when no live quote had come back, a closing time that could differ between the list and the opened question, picks that could differ between the two on a tie, and questions above 98.5 dropped from search without a word. Stored prices are now marked as stored, with their time." },
      { kind: "feature", text: "Each exchange tab opens with a status line saying whether that exchange's prices are fresh, and why not when they are not. The health check now judges each exchange on its own, so one cannot hide behind the other." },
      { kind: "feature", text: "One board for where the market is wrong, in three parts kept apart: prices that contradict each other, with the dollars they lock in after fees and against what cash would earn; other markets that disagree, which is unproven; and how often the market has been wrong, with the biggest upsets this site has seen settle. New checks look for deadlines priced the wrong way round and for one-winner questions that add up to less than a dollar." },
      { kind: "model", text: "Four tests on entry and exit points. The odds that an order at a price level fills within a week did not hold up in any kind of market, so price levels with odds are no longer shown. Waiting for a lower price made no clear difference against buying now, which retires the earlier claim that waiting costs about 0.3%. Weekly ranges passed for foreign stock funds (EFA, EEM) and failed for US stock funds and single stocks." },
      { kind: "feature", text: "One simple card now answers four questions for any market: hold or not, how far it might move this week, where an order could sit, and what waiting costs, with everything tested about it one tap away." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Stock markets swing more after the rule turns out: a second test passes",
    changes: [
      { kind: "model", text: "Redesigned and written down again before any real result was read, the test passed: on 23 foreign stock markets never used for this, the month after a month-end close below the ten-month line had daily moves about 1.4 times as large as the month after a close above it, in both halves of the history. It is about the size of moves, not their direction: an out reading means bigger moves are likely, not that a fall is likely." },
      { kind: "feature", text: "An out reading on a stock fund you hold now carries that sentence. Bond, gold and commodity funds do not: the test did not cover them." },
      { kind: "model", text: "The corrected formula for the chance that a month's check turns a holding out did not pass. It was close to accurate but did not beat a plain table of past rates in the later half, so no forecast chance is shown; the past rate for the distance stays." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Weekly ranges on the funds that earned them, and how your holdings move together",
    changes: [
      { kind: "feature", text: "TLT, IEF, GLD, DBC and the major currency pairs now show this week's 80-in-100 range, issued live by exactly the tested recipe, with how often ranges like it held on later data. Stock funds say plainly that their ranges did not hold as often as stated, and show none." },
      { kind: "feature", text: "Holdings has a new panel on how what you hold moves together: which pair moves most alike and which least, by decade, over the last year, and in calm and stressed stretches." },
      { kind: "fix", text: "The Model page's list of tests is complete again and now separates passed, passed in part, did not pass, too few to tell, void and still running. The portfolio page's swing figure is relabelled as a description of the past 60 days, not a forecast." },
    ],
  },
  {
    date: "2026-12-02",
    title: "What is predictable across asset classes: how far, not which way",
    changes: [
      { kind: "model", text: "Eight tests written down beforehand. A forecast of how much a market will move over the next week beat two plain yardsticks in both halves for US stock funds, bond funds, commodity funds, coins, and long US and foreign stock histories. Monthly forecasts, foreign stock funds and currencies had too little history to tell." },
      { kind: "model", text: "Weekly 80-in-100 ranges built from those forecasts held about as often as stated on later data for bond funds (79 in 100), commodity funds (81) and currencies (81). Stock-fund ranges did not, and coins had too little history, so no range is shown for them." },
      { kind: "model", text: "How closely two asset classes move together next quarter is forecast better by blending last quarter with the long-run figure than by the long-run figure alone: found on 1988 to 2007 and found again on 2007 to 2026. It repeats a well-known result. No lead from one market to another was usable, the options market's swing figures were neither clearly better nor worse than the model, and tracking recent correlations did not improve a portfolio's swing forecast." },
      { kind: "model", text: "Two tests on foreign stock indexes stopped at their own safety checks before reading any result and decide nothing; they need to be corrected and written down again." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Both exchanges' trade history tested: nothing confirmed mispriced, and Kalshi's first accuracy record",
    changes: [
      { kind: "model", text: "Three tests on years of recorded trades, with every rule frozen and hashed before any outcome was read. A search for mispriced kinds of bet on Kalshi, tested on later data at the price buyers actually paid and after fees, confirmed none. On 3,182 games listed on both exchanges, neither was the better forecast and the prices were usually within a point of each other." },
      { kind: "data", text: "Kalshi now has an accuracy record by kind of question and how far ahead, on about 171,000 past bets. It is a record, not a test. Polymarket's part of the archive failed the data check fixed beforehand and was not scored." },
    ],
  },
  {
    date: "2026-12-02",
    title: "The platform rebuilt around its prediction model",
    changes: [
      { kind: "model", text: "One prediction engine now decides every pick, its chance and how far to trust it, for both the prediction box and the picks board. Each pick carries one of four fixed labels: well supported, contested, price only, or thin or stale. The chance is still the exchange's price; no blend is invented." },
      { kind: "model", text: "Every figure any outside source states is now written down and later scored against the outcome and the price, so each source earns a track record. This is measurement, not a registered test, and says 'not yet enough to say' below 100 settled questions." },
      { kind: "feature", text: "A Model page: how a prediction is made, how accurate the price has been, every registered test with its verdict, each source's record, the forward paper record, and what data is missing." },
      { kind: "data", text: "Thirteen more sources, 45 in all: the post counter that 'how many posts' questions settle on, box office, music charts, App Store ranks, NFL lines with their historical win rates, independent basketball, baseball and fight models, Formula 1 standings, the Bank of England's market-implied rate path, official figures for other countries, release dates and the Fed's meeting calendar, and company earnings dates." },
      { kind: "fix", text: "Fed questions whose rules give no decision date now take it from the Fed's published calendar, which restores their futures-implied chance. The collector fetches heavy sources once per run, asks each reader only about questions it could match, and reads more questions per run. Holdings opens on the first card, and outside sources are grouped under markets, models and background." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Fifteen more open sources beside each bet",
    changes: [
      { kind: "data", text: "New beside each question, where it applies: the chance the options market itself puts on a coin price level (read from Deribit's option prices), soccer, tennis and hockey ratings, central-bank rates outside the US, Treasury yields and mortgage rates, TSA counts, earthquake, hurricane and launch feeds, the AI-model leaderboard, thirty years of same-date temperatures, and on Polymarket how much money stands behind the price and who holds it." },
      { kind: "model", text: "Only the options-chain reading joins the forward record, since it is a market's own price for the same level and date; on 102 live questions it sat within 1.6 points of the exchange on average. Ratings, base rates and background are shown as context and labelled as such. Recorded as a dated amendment." },
    ],
  },
  {
    date: "2026-12-02",
    title: "The first correction to pass its test: station-corrected temperature forecasts",
    changes: [
      { kind: "model", text: "A per-station, per-season correction to the weather models' forecast high passed the test written down beforehand: on 17,454 settled Kalshi daily-high contracts it beat the uncorrected forecast in both halves, and beat the same corrections carried to the wrong city. It did not beat the market's own price, so it is shown beside the price, not in place of it." },
      { kind: "feature", text: "Daily-high questions two and three days ahead now show the corrected forecast and the chance it puts on each temperature range. It stays out of the forward record until a further amendment admits it." },
      { kind: "fix", text: "Chicago's daily high was being read at O'Hare. The contracts settle on Midway: O'Hare agreed with the settled outcomes only 55% of the time, Midway every time. The weather pages now use Midway." },
    ],
  },
  {
    date: "2026-12-02",
    title: "A simpler dashboard, sturdier exchange pages, and Kalshi's own trade history tested",
    changes: [
      { kind: "feature", text: "The dashboard is redesigned for phones first: a bottom bar for Today, Kalshi, Polymarket and Holdings, one headline answer at the top of each page, the pick and its chance first in every row, and a light theme that follows the device. Caveats are folded away, not removed." },
      { kind: "fix", text: "The Kalshi and Polymarket pages now hold up when an exchange refuses or answers oddly: stored quotes are labelled as stored with their age, a refused or partial answer can no longer record a wrong result or empty a list, bad prices from an exchange are dropped, and failed panels say so with a retry." },
      { kind: "model", text: "72 million recorded Kalshi trades were tested by a rule written down beforehand. Cheap 'yes' bets did not come true less often than priced, and resting 'no' orders on favourites lost money before May 2025 and made a little after, unsteadily. Both fail; the site does not claim either pays." },
    ],
  },
  {
    date: "2026-12-02",
    title: "An audit of every outside figure: seventeen kinds of fault fixed",
    changes: [
      { kind: "fix", text: "Every outside reader was run over 1,256 live questions and each figure re-derived by hand. Faults fixed include: a Fed figure of 84 where 95 was right, 'will it touch' questions priced with the wrong method, a full-game win chance set against a spread, same-day temperatures that ignored readings already taken, and yes-or-no markets elsewhere matched to the wrong team. A reader that cannot be sure now says nothing." },
      { kind: "model", text: "The forward record now admits only figures comparable to the exchange's price: play money, ESPN's rating model, raw weather-model shares and the plain bell curve on the S&P are kept out. Marks written before the audit are not scored. Recorded as a dated amendment before any bet settled." },
      { kind: "fix", text: "Several sentences on the exchange tabs that later tests had overtaken were corrected, and every typed-in figure now reads from its results file." },
    ],
  },
  {
    date: "2026-12-02",
    title: "Who to pick, and where the market may be wrong, at the top of the Kalshi and Polymarket tabs",
    changes: [
      { kind: "feature", text: "Each exchange tab now opens with two lists. 'Who to pick' names the favourite on the most traded questions closing within a month, with its chance, what a dollar returns if it is right, whether the quote is firm, and whether any outside source agrees or disagrees. Press a pick for the full prediction." },
      { kind: "feature", text: "'Where the market may be wrong' lists bets an outside source puts at least 5 points better than the asking price after fees, biggest upside first. It is labelled unproven until the forward record shows a source beats the price." },
    ],
  },
  {
    date: "2026-12-02",
    title: "A forward record of where outside sources disagree with the price",
    changes: [
      { kind: "feature", text: "The Kalshi and Polymarket tabs now list every bet where an outside source (options, futures, bookmakers, weather models, other forecasting sites) implies a chance at least 5 points better than the asking price after fees." },
      { kind: "model", text: "Each such gap is written down as a paper trade at the price that could be bought and scored when the bet settles. The rule was fixed before the first mark was written. A source counts as usable only after 100 separate questions and a result three standard errors above zero; until then the record decides nothing." },
    ],
  },
  {
    date: "2026-12-01",
    title: "A century of market history was searched for buy and sell rules: none was shown to work",
    changes: [
      { kind: "model", text: "Three tests written down before any result was computed. The ten-month rule on 20 foreign stock markets, a commodity basket from 1938 and long Treasuries from 1951 was not shown to beat simply holding less. Two yearly rules on fifteen countries from 1872 decided nothing. Choosing each year among 34 fixed rules by their past record did not beat holding the same asset at the same swing." },
      { kind: "fix", text: "The Today board's badges now read 'Rule: in' and 'Rule: out', and an out reading on a holding no longer says 'this is a sell': it is the rule's reading, not a forecast of a fall. Each fund card says what the new tests found for its kind of market." },
    ],
  },
  {
    date: "2026-12-01",
    title: "Six ways to buy and sell were tested: none passed",
    changes: [
      { kind: "model", text: "Six tests written down in advance were run on up to a century of data: a worked-out chance that the next check sells, what follows a close below the line, selling at a 20% gain or after a year, selling mid-month on a deep break, buying early or late in an uptrend, and holding less when swings are large. None passed; three had too few cases to tell. The ten-month rule's month-end check stays the only sell reading." },
      { kind: "feature", text: "Each fund holding now lists those six tests and what each found, and shows how often, in the past, a price this far above the level was turned to sell at the month-end check." },
    ],
  },
  {
    date: "2026-12-01",
    title: "Seventeen more open sources, shown beside each bet and holding",
    changes: [
      { kind: "data", text: "Each Kalshi and Polymarket question now has a 'What outside sources say' box. Depending on the question it shows the options market's expected swing (Cboe, Deribit), what Fed funds futures price in, the Cleveland Fed inflation estimate, GDPNow, the latest official figures, the same question on PredictIt, Smarkets and Manifold, ESPN's model and the bookmakers' line, the Weather Service forecast and model runs, election polls, company filings and technology news. Where a source implies a chance for an outcome it is set beside the exchange's price." },
      { kind: "data", text: "The media box now draws on Bing News and CNBC as well as Google News. Holdings show futures positioning, short-sale volume and recent filings as background." },
      { kind: "model", text: "None of these sources changes a prediction. Each is matched to a question by its words and may be answering a slightly different one, and none has been tested against the exchange's price here." },
    ],
  },
  {
    date: "2026-12-01",
    title: "What the media is saying under each bet, a sell reading on every holding, and three stock tests that did not pass",
    changes: [
      { kind: "feature", text: "Each Kalshi and Polymarket question now shows what news outlets printed about it in the last two weeks: which outcome headlines name most, how many make a call, and the headlines themselves. It is reading beside the prediction, not part of it." },
      { kind: "feature", text: "Each holding now carries a 'When to sell' reading from the ten-month rule: whether the rule holds it, the exact level its next month-end close must beat, and the day of that check. Holdings outside the nine funds the rule was scored on say plainly that no tested rule covers them." },
      { kind: "model", text: "Three stock tests written down in advance were run and none passed: the turn-of-the-month effect has faded since 2006; low-volatility stocks earned no extra return for their risk; and the ten-month rule's smaller falls could not be told apart from simply holding less stock. The Today board's wording about that rule is corrected to match." },
      { kind: "model", text: "The accuracy audit of Polymarket is in: 7,081 settled bets chosen without regard to how heavily they traded. The price a day ahead was accurate in every tenth of its range, and neither correction beat it, so the prediction stays the exchange's price. The earlier finding that cheap 'yes' bets come true more often than priced did not survive: it came from how those samples were chosen. Each Polymarket prediction now states how often its price band came true. Kalshi refused the read part-way and was not asked again." },
    ],
  },
  {
    date: "2026-12-01",
    title: "A stated prediction on every Kalshi and Polymarket question, with what went into it",
    changes: [
      { kind: "feature", text: "Open any question and the first thing shown is the prediction: what will happen, the chance, and the range the true figure could sit in. Under it, each thing taken into account: the live price and how far apart buyers and sellers are, what the other exchange says about the same bet, whether the question's outcomes add to 100, and how often this site's written-down predictions at that level of sureness have come true." },
      { kind: "model", text: "Tested, written down first: where only one outcome can win, does scaling the outcomes' prices to add to 100 predict better than the raw prices? On 339 settled Polymarket questions it did not (0.2 and 0.7 standard errors in the two halves; two were needed in both). The prices already added to 100.9 on average. So the prediction shown is the exchange's price, unadjusted." },
      { kind: "data", text: "Picking the strongest asset classes was already tested and is not repeated: holding the top three of nine funds by their past year's gain showed no edge in either half, and none of 195 pairings of an economic state with a market held in both halves. The one rule that passed, holding a fund only while it is above its ten-month average, is still what Today shows." },
    ],
  },
  {
    date: "2026-12-01",
    title: "Prices that are provably wrong: what each gap is really worth, and a record of how long gaps last",
    changes: [
      { kind: "feature", text: "Every gap between Kalshi and Polymarket now shows what it is worth after everything: both exchanges' own fee rates, buying down both order books a pair at a time until a pair stops paying, and what the same money would earn in Treasury bills until the bet closes. Type the dollars you would put in and every row is recalculated for that amount." },
      { kind: "fix", text: "Polymarket's fee was not being taken off. It now charges up to five cents on the dollar of price times one less price on most questions, and that is read from each listing. A gap this list had shown as paying (bids on the 2027 NBA champion adding to more than 100) is eaten by it." },
      { kind: "fix", text: "Pairs whose two sets of rules name different last dates are set aside and never counted. \"Before 2028\" on one exchange and a year later on the other share every word of the question, but an event between the two dates would lose both sides. Both sets of rules can be read under each pair." },
      { kind: "feature", text: "The comparison now runs about every quarter of an hour and writes down which gaps are open, so the page says how long each has been open and how long the ones that closed had lasted. You can switch on a browser alert for new gaps above a dollar figure; it works only while the site is open in a tab." },
      { kind: "data", text: "At the first check with all of this in, about 35 of 59 matched pairs still paid something after both fees, and one beat cash, by twenty cents. The largest, $404 on about $261,500 tied up until November 2028, would earn about $20,700 in Treasury bills instead. Not in any figure: the seconds between two orders, moving money onto Polymarket and back, and tax." },
    ],
  },
  {
    date: "2026-12-01",
    title: "Can anything predict Kalshi and Polymarket bets better than the price? Four tests",
    changes: [
      { kind: "model", text: "Tested, written down first: three corrections to the price a day before a bet closes (move it toward 50; fix each price band by what came true; add how much was traded), learned on earlier Polymarket bets and judged on later ones. None beat the price in both later periods." },
      { kind: "model", text: "The first table leaned: bets priced 90 or more came true less often than priced. I guessed that was an effect of bets that close early. It was not. So the shrink toward 50 was frozen and tried on 1,158 earlier bets it was not learned from. It did not pass, and the lean at the top did not repeat." },
      { kind: "model", text: "One lean did point the same way in all three samples: \"yes\" bets priced 2 to 20 came true more often than priced (9.4 said, 14.5 came true in the third). Tested as its own claim it missed the bar, 1.7 and 2.2 standard errors where two were needed in both halves, and is recorded as a fail." },
      { kind: "feature", text: "Because that lean was measured at the middle of the quote, which nobody can buy at, the site now keeps a forward tally of buying cheap \"yes\" at the real asking price, from 2 December, on each exchange. It is shown as it fills and decides nothing until 300 bets have settled." },
      { kind: "data", text: "Kalshi could not be tested: the heavier read its settled lists need was refused by the exchange and not asked again. The calibration tables for both Polymarket samples are on the exchange tabs." },
    ],
  },
  {
    date: "2026-12-01",
    title: "Do news and trends show which bets are mispriced? The trend does not",
    changes: [
      { kind: "model", text: "Tested, written down first: on Kalshi and Polymarket, does a price that has been moving keep moving, so that siding with the move pays? On 214 settled Polymarket bets that moved two points or more in the days before closing, siding with the move made about a cent a share, well inside chance. On Kalshi too few bets had quotes on both days to read." },
      { kind: "data", text: "News tone and public attention could not be tested. The free news-tone archive and Wikipedia's page-view counts both refused requests and were not asked again. Nothing is claimed about sentiment either way." },
      { kind: "feature", text: "An over-100 question now shows how much money has to be put in to collect its gap, which is the whole field bet against at once." },
    ],
  },
  {
    date: "2026-12-01",
    title: "A third kind of provably wrong price: ladders that contradict themselves",
    changes: [
      { kind: "feature", text: "The list of prices that are provably wrong now checks ladders, such as \"above 90, above 100, above 110\" or \"by March, by June\". The easier outcome happens whenever the harder one does, so it can never be worth less. Where it is priced lower, the pair is listed with the gap, what is left after the fee and how many pairs stand at those prices, asked of the exchange again when the list is opened." },
      { kind: "data", text: "On the first full pass, about 3,400 ladders on Kalshi and 190 on Polymarket were checked and seven contradicted themselves, each by one or two cents." },
    ],
  },
  {
    date: "2026-12-01",
    title: "Kalshi and Polymarket tabs made simpler",
    changes: [
      { kind: "feature", text: "Each question is now one line: what is asked, the outcome the crowd prices highest, its chance and how far it moved today. Costs, sizes, the chart, the rules and the link to the exchange are in the panel that opens when you press it." },
      { kind: "feature", text: "The top of the page is a title and one line saying when the prices were asked of the exchange. Four orders are shown as tabs (most traded, biggest moves, closing soon, watching) and the other three are under \"More\". Search has its own line and the less used filters are folded away." },
      { kind: "feature", text: "The tests and extra lists are folded into one section at the bottom, and open by themselves when you follow the link to the prices that disagree." },
    ],
  },
  {
    date: "2026-12-01",
    title: "Kalshi and Polymarket tabs rebuilt",
    changes: [
      { kind: "feature", text: "Open any question for a full panel, asked of the exchange at that moment: every outcome with what \"yes\" and \"no\" cost, how many shares stand at each price, the move over the day, a month of the leader's price, the rules it settles on, and the same bet's price on the other exchange where it is listed there too." },
      { kind: "feature", text: "A cost calculator in that panel: put in a stake and a side and it shows the shares it buys, what it pays if right and loses if wrong, the fee, the break-even rate, and whether enough shares stand at that price to fill it." },
      { kind: "feature", text: "New order: biggest moves today, from the exchanges' own day-ago figures. Every question now shows how far its leader moved over the day." },
      { kind: "feature", text: "Orders are tabs across the top of the list, subjects are one-tap chips, and the list comes straight after the headline figures. The tests and extra lists moved below it, with a button at the top that jumps to the prices that disagree." },
      { kind: "feature", text: "Star any question to keep it under Watching. The list is kept in your browser only." },
      { kind: "feature", text: "While the tab is open, the list and its live prices are re-read every minute, and a dot shows when the prices were last asked of the exchange." },
    ],
  },
  {
    date: "2026-12-01",
    title: "NFL: injured reserve, next week's games, shares that add up; settled questions moved aside",
    changes: [
      { kind: "fix", text: "NFL: players on injured reserve, suspended or on the practice squad were still projected, because the game-day injury list leaves them out. A player lost for the season could be shown as his team's top receiver. Each team's roster is now read as well, and those players are removed and named as missing." },
      { kind: "fix", text: "NFL: the tab kept showing last week's finished games for a day or two after the week ended. Once every game on the slate is final it moves on to the next week. Within a week, games still to be played come before finished ones." },
      { kind: "fix", text: "NFL: a player's share of his position's work used a different total for each player, so one team's shares could add to more than 100%. There is now one total per team and position, over the players expected to play." },
      { kind: "fix", text: "NFL: the point spread is read from the closing line that names the home side, so an away favourite cannot be read the wrong way round." },
      { kind: "fix", text: "Kalshi and Polymarket: a game that had finished but not yet been settled sat at the top of the most-traded list at 99 in 100. Questions that are all but settled are now set aside, with a tick box to show them." },
    ],
  },
  {
    date: "2026-12-01",
    title: "Exchange lists were going stale; live prices; eight short-horizon stock signals tested",
    changes: [
      { kind: "fix", text: "The Kalshi and Polymarket lists were refreshed only by a job that its host was running about every nine hours, so prices could be half a day old with nothing saying so. They now refresh every half hour on the same quarter-hourly nudge as everything else." },
      { kind: "feature", text: "The prices beside the questions on the Kalshi, Polymarket and both-exchanges tabs are now asked of the exchanges at the moment the page opens, and the page says when. The stored list still decides which questions are shown and in what order." },
      { kind: "data", text: "The site's health check now fails if the exchange lists have not been read for two hours, which raises the same alarm as a stalled collector." },
      { kind: "model", text: "Tested, written down first: eight published signals for catching a stock just before it rises (nearness to a 52-week high, trend across many horizons, strength after removing the market, big industry peers moving first, customers' shares rising, call options getting dearer, options skew, same month last year). Held one month, on complete data since 2001. None beat the market in both halves. A random-choice check on the measure came back clean." },
      { kind: "feature", text: "What works shows all eight with their figures and the size of edge each could have detected." },
    ],
  },
  {
    date: "2026-12-01",
    title: "Today opens with what to do; the phone menu is grouped",
    changes: [
      { kind: "feature", text: "Today now opens with a \"What to do now\" board: each of the nine funds with what the tested rule says (hold, or stay in cash), its last close, its line, a bar showing how far it is from the line, and the price that would change the reading. Funds within 2% of their line are called out before the month-end check." },
      { kind: "feature", text: "Under the board, three plain statements of where everything else stands: no tested buy or sell point for single stocks, the live list of exchange prices that disagree, and your own holdings against their lines." },
      { kind: "feature", text: "On a phone the 28 pages were one long sideways strip. They are now two short rows: six groups, then the pages in the group you are in." },
      { kind: "fix", text: "The past-year strongest-tenth list, which did not hold on complete data, was the second thing on Today. It now sits below the readings that did." },
      { kind: "data", text: "The NFL season file is refreshed through all of week 12." },
    ],
  },
  {
    date: "2026-11-30",
    title: "The list of prices that disagree is checked live",
    changes: [
      { kind: "feature", text: "Opening \"prices that disagree\" now asks Kalshi and Polymarket again, at that moment, for every pair listed. Each row shows what \"yes\" and \"no\" cost now, the gap left after Kalshi's fee, how many pairs stand at exactly those prices, and how many dollars that locks in. Pairs whose gap has closed say so. A \"Check again now\" button repeats it." },
      { kind: "data", text: "The figure from the last stored refresh stays beside the live one, so it is plain how much of an hours-old gap is still there." },
    ],
  },
  {
    date: "2026-11-30",
    title: "Audit of the exchange lists, NFL, politics sources and news",
    changes: [
      { kind: "data", text: "Kalshi and Polymarket, checked against the exchanges: of 100 stored bets on each, read a quarter of an hour earlier at most, 93 on Kalshi and 99 on Polymarket were within 2 cents of the live quote, the rest had moved or closed since. No outcome name and no link was wrong." },
      { kind: "fix", text: "NFL props: only the first 600 contracts per statistic were read, about six games' worth. On a full Sunday that left games out and could give a player the wrong line. All of them are read now." },
      { kind: "fix", text: "NFL: a finished game said \"No betting line posted\" when the line had only been taken down after the final, and said its projections were from before kickoff when they are rebuilt with today's injury list. Both lines now say what is true." },
      { kind: "fix", text: "Company news: one word in one headline could colour the reading \"Positive lean\" (\"upgrade\" in a story about upgrading a product). It now takes two more hits one way than the other." },
      { kind: "fix", text: "Headlines: dates showed as \"Mon, 30\" with no month or time; the box was titled \"World and market headlines\" though it is the BBC's business feed in the BBC's order; links carried a garbled tracking code; an empty feed showed an empty box. All fixed." },
      { kind: "fix", text: "Sources said PredictIt feeds the Politics tab. It does not: that tab shows Kalshi and Polymarket only. The line is removed." },
    ],
  },
  {
    date: "2026-11-30",
    title: "Correction: the pullback entry did not pass",
    changes: [
      { kind: "fix", text: "Withdrawn: the claim that buying a fund at a 10-day low inside an uptrend beat buying on any uptrend day. The measure was faulty. It compared pullback days with the other days of the same month, which are by construction days that came before a fall. On made-up prices with no memory it reported an edge every time. It was caught when a repeat on fresh data came back far stronger than the original." },
      { kind: "model", text: "Measured properly, every pullback day counted once against all uptrend days: 1.8 and 0.9 standard errors in the two halves, where two were needed in both. On three samples the first test never read (the same funds before 2008, twelve other funds, the S&P 500 from 1950 to 1992) it did not repeat on any. There is no tested entry day, and the \"Pullback entry day?\" column is removed." },
      { kind: "model", text: "The corrected measure is now code with a permanent test: it must find nothing in random prices. The fault, the correction and the pass rule were written down before any sample was re-scored." },
      { kind: "data", text: "New read-only check that asks Kalshi and Polymarket again for a sample of the bets just stored and sets the stored bid, ask, outcome name and link beside theirs." },
    ],
  },
  {
    date: "2026-11-30",
    title: "Kalshi links fixed, a list of prices that disagree, and the first timing rule to pass",
    changes: [
      { kind: "fix", text: "\"Open on Kalshi\" opened the wrong page. The link pointed at the whole series, so every college basketball game opened whichever game Kalshi lists first. Each link now ends in that event's own code." },
      { kind: "feature", text: "New add-on list on the Kalshi, Polymarket and both-exchanges tabs: prices that disagree. It finds the same bet listed on both exchanges where \"yes\" on one and \"no\" on the other cost less than the dollar the pair must pay, and one-winner questions whose bids add to more than 100. Each row shows the gap, what is left after Kalshi's fee and how long the money is tied up." },
      { kind: "model", text: "Tested on history, written down first: backing the favourite a day before a bet closes. On 413 settled Kalshi bets and 650 on Polymarket, no band of sureness paid in both halves. On Kalshi favourites bought at the asking price lost 9 cents a share overall. The result is on each exchange tab." },
      { kind: "model", text: "Three timing tests on the nine funds, written down first. Reported as passed, since withdrawn (see the correction above): buying on a day a fund closes at a 10-day low while above its 200-day average. Did not pass: checking the trend daily, and a 10% trailing stop. Both traded more and earned less than the month-end check." },
      { kind: "fix", text: "Polymarket: a game's side bets (totals, spreads) were all titled with the game's name; each now carries its own. A ladder of price levels was shown as a one-winner field; only questions the exchange marks as one-winner are now." },
    ],
  },
  {
    date: "2026-11-30",
    title: "Add-on list: likely outcomes that pay the most",
    changes: [
      { kind: "feature", text: "Each exchange tab has a third add-on list, \"Likely, and paying the most\": outcomes the crowd puts at 60, 70, 80 or 90 in 100 or better, ordered by what a share returns if it wins after paying the asking price, with solid trading required." },
      { kind: "feature", text: "Every question now shows the return if right and how often it must be right to break even." },
      { kind: "fix", text: "Where an outcome had no two-sided quote, its last traded price was shown even when it could be bought for far less now. One showed 87 in 100 while on offer at 40¢. The last trade is now held inside whichever side of the quote exists, and the ranked lists need a real two-sided quote on the outcome they name." },
      { kind: "model", text: "The list says plainly what it is: the largest payout at a chosen level of sureness, not a list of good bets. At a fair price wins and losses cancel and the trading gap and fee tip it slightly against the buyer. It would pay only if these outcomes win more often than priced, which is what the tab's grade measures as bets settle." },
    ],
  },
  {
    date: "2026-11-30",
    title: "Data audit and the first findings of the price-drivers study",
    changes: [
      { kind: "fix", text: "Weather: a range whose bid and ask were far apart was left off the page. On a day close to settling that removed the two likeliest ranges for Chicago and left a 1% long shot named as most likely. Wide-quoted ranges are now shown, marked \"about\", and are still kept out of the graded record." },
      { kind: "fix", text: "Macro: the saved copy of the Federal Reserve data was two days old, so the page showed VIX at 26.8 and its \"25 or more\" state as on, when the latest close was 23.8. The copy is refreshed, and a job now refreshes it every weekday morning." },
      { kind: "data", text: "Checked against the source and found correct: Treasury spreads, the 10-year yield, the Baa spread and jobless claims on the Macro tab; the live Bitcoin price; the Kalshi economic ladders; and the Kalshi listing and price for every 2028 nomination candidate checked." },
      { kind: "fix", text: "From the study: green and red on a chart's status strip are now kept for the nine broad funds the trend rule was tested on. For a single stock, coin or future the same reading is shown as a description with plain lights, and the reason is given." },
      { kind: "fix", text: "From the study: \"Opportunities\" and \"winners list\" are renamed \"Past-year strongest tenth (not confirmed)\". \"No buy\" and \"get-in flag\" are gone from the Patterns page. The Macro tab is \"Macro tests\". The fund rule's heading now carries its cost beside its benefit." },
      { kind: "feature", text: "What works now includes the study's plain-language account of what moves prices and eleven common beliefs the evidence does not support, each with what was actually found." },
      { kind: "model", text: "The study's conclusion, adopted as the rule for this site: the economy is used to describe the present and, only after a registered test, to forecast risk. It is not used to forecast direction, where 0 of 79 scored macro tests held." },
    ],
  },
  {
    date: "2026-11-30",
    title: "Exchange bets are shown as questions with their most likely outcome",
    changes: [
      { kind: "fix", text: "The sureness ranking listed long-shot candidates one by one, so \"John Kennedy\" appeared at number one for the 2028 Republican nomination when the sure thing was that he would not be the nominee. The name and price were exactly as Kalshi lists them; the presentation was misleading." },
      { kind: "feature", text: "Bets are now gathered into questions. Where one of several outcomes will win, the outcomes are shown together with the front-runner first: that nomination now reads J.D. Vance 32 in 100, then Marco Rubio and Ron DeSantis, with the rest counted. A question counts as a field when the exchange flags it or when its outcome prices add up to about one." },
      { kind: "fix", text: "A bet between two named sides, such as a match, now names the likelier side instead of saying yes or no, and repeated titles are gone." },
      { kind: "fix", text: "The sureness ranking no longer fills with single rungs of a ladder or stray names that are nearly certain not to happen. It keeps fields, questions that stand alone, and rungs the crowd expects to come true." },
      { kind: "data", text: "Volume is now labelled as trading in the 24 hours before the last refresh, which is what it is." },
    ],
  },
  {
    date: "2026-11-30",
    title: "Bets from both exchanges are now written down and graded",
    changes: [
      { kind: "data", text: "Once a day the price of each exchange's 3,000 most traded bets that close within six weeks is written down. When a bet settles, the result is looked up and stored beside it. A written price is never edited." },
      { kind: "feature", text: "Each exchange tab shows the record of its own \"most sure to win\" ranking: for settled bets, how often the likelier side won against what the price said, and what a share of it made or lost on average, in five bands of sureness. It fills in as bets settle." },
      { kind: "model", text: "Each bet counts once, at the last price written down at least a day before it closed, so a long-running bet is not counted many times." },
      { kind: "feature", text: "Every bet on every list now shows its likelier side and how likely the crowd makes it, with what a share costs, pays and can lose. Ranking by sureness and its grade are an extra panel on each exchange tab, opened on request." },
      { kind: "feature", text: "The sureness ranking only includes bets with solid trading today: at least 500 contracts on Kalshi or $5,000 on Polymarket, adjustable from any trading up to heavy. Thin volume does not put a payout at risk, since both exchanges pay every winning share, but it makes the shown price good for only a few shares." },
    ],
  },
  {
    date: "2026-11-30",
    title: "Kalshi and Polymarket tabs",
    changes: [
      { kind: "feature", text: "Kalshi and Polymarket each have their own tab listing all their stored open bets, beside the combined list." },
      { kind: "feature", text: "Each exchange tab opens ranked by how sure the outcome is: the likelier side of every bet, how likely the crowd makes it, what a share of that side costs, what it pays if right and what it loses if wrong. The ranking is the market's judgement, not a forecast by this site, and the page explains why a near-certain bet is not the same as a good one." },
      { kind: "feature", text: "A new order, \"Cheapest to trade\": bets where buying and selling are closest together and somebody traded today. Those are the prices that can be trusted most and cost least to get in and out of." },
      { kind: "model", text: "The Kalshi tab shows how prices have turned out on 1,007 settled weather contracts, by price range. Long shots priced at 2.4¢ on average settled yes 1.5% of the time, and bets priced near 19¢ settled yes 19% of the time: the price was close to the truth across the range. That is why the page names the price as the best choice and does not mark sides." },
    ],
  },
  {
    date: "2026-11-30",
    title: "The closing test for stock picking",
    changes: [
      { kind: "model", text: "Second item of the research plan. Eight published stock signals that are not sorts on price or accounting ratios were tested on complete data from 2001 to 2025: earnings surprises, the reaction to earnings, revenue surprises, earnings streaks, change in taxes, low short interest, financial strength and analyst revisions, plus all eight together." },
      { kind: "model", text: "For the first time the test was registered first: the list, the yardstick, the cost and the pass rule were committed to the repository before any return was downloaded." },
      { kind: "model", text: "Result: none passed in a form a small account could use. Weighted by company size, no signal reached two standard errors in both halves, even before costs. Low short interest and all eight together passed only with every stock counted equally, which means small companies; the combined version stopped passing at a cost of half a percent a round trip." },
      { kind: "model", text: "That makes 23 well-known ways of picking stocks that have failed on complete data since 2001. The site has stopped looking for a stock-picking rule in free data. Each row now also says the smallest edge the test could have shown, so a fail reads as \"no edge above that size\" and not as proof of none." },
      { kind: "data", text: "New source: Open Source Asset Pricing, release 2026.10." },
    ],
  },
  {
    date: "2026-11-30",
    title: "Every open bet on Kalshi and Polymarket",
    changes: [
      { kind: "feature", text: "All bets tab: every quoted market on Kalshi and the most traded events on Polymarket in one list. Search by word, filter by exchange, subject and price range, and sort by trading today, trading ever, closing soonest or likelihood. Each bet shows the price, what it means in plain odds, what a yes share costs to buy and fetches to sell, and a link to the exchange." },
      { kind: "data", text: "The collector now stores the two exchanges' open markets every four hours. The site only reads them; it cannot place a bet." },
      { kind: "model", text: "The page gives the price itself as the pick on each bet, because that is what scoring found: the price beat this site's weather forecast and matched its NFL model, and nothing tested says which prices are wrong." },
    ],
  },
  {
    date: "2026-11-30",
    title: "The challenge account changes to the rule that passed",
    changes: [
      { kind: "model", text: "First item of the research plan: the stock winners rule was run on complete data among the biggest fifth of companies only, weighted by size, the nearest match to this site's own list. Since 2001 it beat that group's average by +0.16% then +0.13% a month, which is no edge (0.7 and 0.5 standard errors)." },
      { kind: "fix", text: "The pretend $1,000 account was following that list. At its next monthly re-set it changes to the one rule here that passed on data with nothing missing: nine broad funds in equal amounts, each held only while above its ten-month average, the rest in cash. Its benchmark changes with it, to all nine funds always held. The journal records the change." },
      { kind: "fix", text: "The fund readings left out the newest session even after the market had closed, so a month-end reading could be taken a day early. The newest session is now left out only while it is unfinished." },
    ],
  },
  {
    date: "2026-11-30",
    title: "Stock splits no longer distort the challenge or the list's grade",
    changes: [
      { kind: "fix", text: "The $1K challenge valued each holding as shares times the stored closing price. A two-for-one split halves the price, so the holding would have shown a loss of half. The account now compares the stored price with the day's own return, and when they disagree by more than 30% it adjusts the share count so the value follows the real move. The journal records each adjustment." },
      { kind: "fix", text: "A holding with no price on a given day, because it was acquired, delisted or missed by the scan, was valued at what was paid for it. It is now carried at the last price it was valued at, and the page says how many holdings are in that state." },
      { kind: "fix", text: "The monthly grade of the winners list compared closing prices stored on two different days, with the same split problem, and silently left out any stock without a price on the last day. It now reads each stock's move from one freshly fetched, split-adjusted series, counts a stock whose prices stopped early at its last price, and records how many names were missing or carried." },
      { kind: "data", text: "Found by the research review. No grade had been issued and no holding had split yet, so no published figure was wrong." },
    ],
  },
  {
    date: "2026-11-30",
    title: "Platform upgrade: alarms, a Today page that leads with readings, and a watchlist with lights",
    changes: [
      { kind: "feature", text: "Today now opens with where things stand: how many of the nine funds the uptrend rule holds and which is closest to its exit line, how many of your holdings are above trend, and the last session's heavy-volume days." },
      { kind: "feature", text: "Everything you hold or watch is listed on Today with two lights each: above or below its ten-month line at the live price, and on or off the winners list." },
      { kind: "feature", text: "When a held or watched market changes state between visits, for example crossing its trend line or dropping off the list, Today says so at the top." },
      { kind: "feature", text: "An alarm. A health check at /api/health says whether the collector has run in the last 50 minutes, its last run finished every step, prices are fresh, a stock session was stored in the last five days and the ranking is current. A scheduled job asks twice an hour, runs the collector itself if the answer is no, and fails if that does not cure it, which sends an email from GitHub." },
      { kind: "feature", text: "On a phone, the chart and its reading now come before the long price list." },
      { kind: "feature", text: "Screener, Patterns and Macro moved to their own menu group, \"Tested, nothing held\", so the pages with something to act on come first." },
      { kind: "fix", text: "What works showed yearly figures as twelve times the average month. They are now compounded and over one common span, with idle money in Treasury bills: 8.7% a year for 60/40, 6.4% for always holding the nine funds, 5.3% for the uptrend rule." },
      { kind: "model", text: "On that common span a plain 60/40 mix earned about as much per unit of swing as the uptrend rule (0.90 against 0.84). The rule's worst fall was 9% against 25%. The page now says both." },
    ],
  },
  {
    date: "2026-11-30",
    title: "Where it stands now, on every chart",
    changes: [
      { kind: "feature", text: "Every chart now opens with one reading: \"In an uptrend\", \"Below its trend line\", and whether the stock is on the winners list and inside its window. Three lights sit under it for trend, winners list and how to place the order, with the live price beside the trend line. \"Why?\" opens the record behind each." },
      { kind: "model", text: "The trend light uses the ten-month average, which was scored on 60 stocks since 1970: holding only while above it cut the worst fall from 50% to 24%, for about six percentage points a year less in return. It is read live against the line as it stood at the last month-end." },
      { kind: "fix", text: "The reading does not call any stock a buy. No rule here has passed a test that would support that, and the strip says so." },
    ],
  },
  {
    date: "2026-11-30",
    title: "The fund uptrend rule, stress-tested",
    changes: [
      { kind: "model", text: "The one rule here that holds funds was read six different ways (four averages, two look-backs) on nine funds since 2008. Every reading cut the worst fall in both halves, from 34% when always holding to between 6% and 11%. None earned more than always holding. The protection belongs to the idea, not to one setting." },
      { kind: "model", text: "Idle money is now counted as earning the Treasury-bill rate instead of nothing, and returns are compounded. The setting in use returned 5.3% a year on that basis, 4.9% with idle money earning nothing, against 6.4% for always holding all nine." },
      { kind: "feature", text: "The stress-test table is on the What works tab." },
      { kind: "fix", text: "Debug pass: all 24 tabs walked with no errors or broken values; 157 tests, the type check and the production build pass; the two code-lint errors are cleared." },
    ],
  },
  {
    date: "2026-11-30",
    title: "What works, and the crowd's price as the best estimate",
    changes: [
      { kind: "feature", text: "What works tab: the three things on this site that passed a test, and what each says today. It lists nine broad funds with whether the uptrend rule holds each one, the price line where it would be sold, how much room there is above that line, and the weights under two versions of the rule." },
      { kind: "model", text: "Tested whether this site's weather forecast adds anything to the prediction-market price. The best mix was learned on the older half of a month of settled contracts and judged on the newer half: it scored worse than the crowd alone (0.087 against 0.085). Pushing the crowd's price toward 50% was worse too." },
      { kind: "model", text: "The same test on NFL player contracts: mixing in 5% of this site's model made no measurable difference (0.1515 against 0.1518). The Weather and NFL props pages now name the crowd's price as the best single estimate and give these figures." },
    ],
  },
  {
    date: "2026-11-30",
    title: "The challenge runs itself and is measured against a benchmark",
    changes: [
      { kind: "feature", text: "The $1K challenge now carries a benchmark: the same $1,000 in every scanned stock held equally, marked each session beside the account. The page says how far ahead or behind the account is. Beating that line after costs is the test of whether the platform can pick stocks." },
      { kind: "feature", text: "A journal on the challenge page records what the account did and when: opening, each monthly re-set with how many names were sold, bought and kept, and the cost." },
      { kind: "fix", text: "The winners list was re-ranked only after the first close of a new month, a day late, so the account would have bought a day late too. It now re-ranks as soon as a month has ended, and the account re-sets on the collector's next run." },
      { kind: "fix", text: "The ranking decided which month was unfinished by dropping the newest bar in the feed. On the first of a month, before any trading, that dropped the month that had just finished. It now goes by the calendar." },
    ],
  },
  {
    date: "2026-11-30",
    title: "Accuracy audit of wording and figures",
    changes: [
      { kind: "fix", text: "The gain on each candidate was labelled \"12 months\". It is the eleven months ending a month before the ranking, with the latest month left out on purpose. Micron's +376% is that figure; its plain twelve-month gain was +296%. The label now names the real stretch." },
      { kind: "fix", text: "Pages still spoke of the winners rule as tested and held up after it failed the complete-data check. Holdings, the challenge, the buy window and the exit and narrowing tables now say their figures come from this site's survivor-only history. A Holdings card for a listed stock reads \"On the list\" instead of a green \"Hold\"." },
      { kind: "fix", text: "The table of rules scored on this site's history now says its yearly figures are twelve times the average month, which runs above the compounded rate." },
      { kind: "data", text: "Checked against the source: live prices and day changes for four large stocks matched to the cent and to 0.03 of a percentage point; four candidates' gains re-computed exactly; the pretend account's holdings add up to its stated value." },
    ],
  },
  {
    date: "2026-11-30",
    title: "Bitcoin's range, widened where it was failing",
    changes: [
      { kind: "model", text: "The live record had the 80% range holding only 8 of 18 closes. Reading the logged windows back showed the range was about 28 basis points either side while moves in the US trading day ran 30 to 60. A 21-day replay confirmed it: the range held 70.8% of closes during the US stock session against 80% overall." },
      { kind: "model", text: "Three changes, scored together in that replay: weekdays and weekends now get their own hourly widths; each hour's width is set by how far four moves in five actually reach, not by the average squared move; and the estimate in use learns from every window, where before it ignored the newest 40%. US-session coverage rose from 70.8% to 76.2%, with 80.0% overall, 84.4% on Mondays and 81.6% on weekends." },
      { kind: "model", text: "Tried and not kept: taking the weekly rhythm out of the day's figure, a shorter memory of 6 or 12 hours, and half-hour widths. A first guess that Mondays were the problem was wrong; Mondays held 83%." },
      { kind: "fix", text: "The session figure is still a little short of 80%, so the live record is the thing to watch. The collector's caller can now read back logged estimates to check a record against its backtest." },
    ],
  },
  {
    date: "2026-11-30",
    title: "Fifteen stock rules on complete data",
    changes: [
      { kind: "model", text: "The rest of the Kenneth French library was added: fourteen more ways of picking stocks, each on every US-listed stock including the ones that failed. They cover last month's losers, five-year losers, small companies, steady stocks, low market sensitivity, cheapness on book value, earnings, cash flow and dividends, profitability, cautious investment, low accruals and low share issuance." },
      { kind: "model", text: "Since 2001, none of the fifteen rules beat the average stock by two standard errors in both halves. Over each rule's whole record, three did: the past year's winners, last month's losers and cheapness on book value. All three earned most of it decades ago." },
      { kind: "feature", text: "Opportunities shows the full table, rule by rule, for both spans, with the last five years and the size-weighted verdicts." },
      { kind: "data", text: "Fourteen more tables from the Kenneth French data library." },
    ],
  },
  {
    date: "2026-11-30",
    title: "Volume spikes",
    changes: [
      { kind: "feature", text: "Volume spikes tab: after each session, the stocks that moved at least twice their usual amount on at least three times their usual volume, heaviest first, each with how often days like it held and a button that shows the company's recent headlines." },
      { kind: "model", text: "Heavy-volume days were scored on 391 large stocks over ten years. Most big moves kept at least half their ground a week later (about four in five on heavy volume). But among moves of the same size, heavy volume made no difference to whether the move held, and neither did closing near the day's high." },
      { kind: "model", text: "No kind of heavy-volume day was followed by a further move in the same direction in both halves, so buying after a jump earned nothing extra. Nothing scored here tells a lasting move from a fake one on the day." },
      { kind: "data", text: "Daily volume, highs and lows are now read for the day's biggest movers." },
    ],
  },
  {
    date: "2026-11-30",
    title: "The winners rule, checked on complete data, is not confirmed",
    changes: [
      { kind: "model", text: "The winners rule was re-tested on Kenneth French's data library, which covers every US-listed stock including the ones that failed. From 2001 on, the top tenth beat the average by only +0.09% then +0.08% a month there, which is no edge. This site's own history had shown +0.7% a month. Most of that came from the failed companies it is missing." },
      { kind: "model", text: "Over the whole record back to 1927 the rule does hold on complete data (+0.51% then +0.39% a month), so it is a real effect that has been weak for 25 years." },
      { kind: "fix", text: "Every page that called the rule proven now calls it a lead: the Opportunities badge and summary, the Today strip, each chart's recommendation, Holdings cards, and the $1K challenge, which now shows the complete-data rate of about 12% a year next to its backtest." },
      { kind: "feature", text: "Sources tab: every data source the site uses and what for, and the free sources it does not use yet, with what each would add." },
      { kind: "data", text: "New source: the Kenneth French data library, for returns that include failed companies." },
    ],
  },
  {
    date: "2026-11-30",
    title: "Buy window and every variable checked",
    changes: [
      { kind: "feature", text: "Opportunities shows a buy window: the list's edge was scored only for the first month after it forms, so the page says how many days are left, when it is the last day, and when the list has gone stale." },
      { kind: "feature", text: "The candidates now open on the strongest half of the list, ordered strongest first. That half is the one narrowing that beat the whole list in both halves of history, and each of its names is marked." },
      { kind: "feature", text: "A list of every variable that was scored for picking or timing a stock, with what the test showed and whether the page uses it, shows it as a marker, or dropped it. It also names what this site has no data on." },
    ],
  },
  {
    date: "2026-11-30",
    title: "The $1,000 challenge",
    changes: [
      { kind: "feature", text: "$1K challenge tab: a pretend $1,000 account, run by the collector with no one choosing trades, that holds the strongest half of this month's winners list in equal shares and aims at $1,000,000. Every trade is charged 0.1%. Its value is marked each session." },
      { kind: "model", text: "The rule was run from 2001 in four widths. The strongest twentieth beat the whole winners list in both halves and turned $1,000 into about $2.2 million after costs, passing a million in late 2024, with a worst fall of 60%. Narrower versions scored higher, fell up to 72% and did not clear the bar. Every figure is flattered by missing failed companies; the page says so and shows a sober case of 72 years at 10% a year." },
    ],
  },
  {
    date: "2026-11-30",
    title: "Holdings, hold periods and a steadier Bitcoin estimate",
    changes: [
      { kind: "model", text: "Stocks that drop off the winners list were followed for the next month: they did about what the average stock did (+0.30% then +0.04% a month, neither clear of zero). Holdings now words an exit as \"the edge is gone\", not as a call that the stock will fall." },
      { kind: "model", text: "The past year's weakest tenth was scored too. It looks strong only because failed companies are missing from the history, and it did not clear the bar. The Opportunities page shows it as a warning about the data." },
      { kind: "feature", text: "Holdings tab: add what you hold and each position is read as hold, exit, caution or no rule, with sell levels, a stop and target, add levels and the reasons. The list stays in your browser." },
      { kind: "feature", text: "\"I hold this\" button on every chart." },
      { kind: "feature", text: "This changelog." },
      { kind: "model", text: "How long to hold: five exit rules were scored on 25 years. Only selling a winners-list name when it drops off at a monthly check kept the edge; names typically stayed two months. Every longer hold lost it." },
      { kind: "model", text: "The winners' edge was followed month by month after a list forms. It clears the bar only in the first month and is gone within a year." },
      { kind: "model", text: "Six ways of narrowing the winners list were scored against the list itself. Being a six-month winner too passed in both halves but added little in the last five years, so it is shown as a marker, not a reason." },
      { kind: "model", text: "Bitcoin's 80% range now follows New York time. Its widening for busy hours had sat an hour early since US clocks changed on November 1." },
      { kind: "model", text: "Bitcoin's side probability five minutes into a window ran about three points too sure (72.1% quoted, 68.7% won). It is now pulled toward 50% by a factor learned on older windows: 68.9% quoted, 68.7% won." },
      { kind: "feature", text: "Opportunities shows how long each candidate has been on the list and which names dropped off this month." },
      { kind: "fix", text: "The collector's nudge address answered a timed pinger with the site's page instead of running. It now runs on a GET as well as a POST, and each run records what set it off." },
      { kind: "data", text: "The collector now runs every 15 minutes from an outside pinger, so price points and Bitcoin windows are logged around the clock." },
    ],
  },
];
