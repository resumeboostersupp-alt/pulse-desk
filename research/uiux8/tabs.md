# uiux8: every tab and sub-tab, round 1 of 30

Owner, 2026-12-24: "Think about the ui/ux of each tab". One section per page in src/lib/nav.ts (49) and per sub-tab in src/lib/page-views.ts (205), plus the market page's six kinds. Each later round takes the next ~5 lowest-scoring tabs for a deeper redesign and re-scores what it touched with before/after shots; this file is kept current each round.

**Evidence.** Measures: live check 51662443716 (build dfd25842, 2026-12-24 20:47 UTC, 261 addresses x 2 widths, report.json). First screens: the live check's key shots and shots (today, markets-stock, bets-opportunities, kalshi-bet-panel, screener, site-status, track-record-scorecard, weather-pick at 1440 and 375) and local renders of the shell (no outside host, every server answer refused). A sub-tab with no shot is described from its measures and its source, and says so.

**Scores (1-5).** Clarity and trust cues are the reviewer's, per tab (from the shots, the page's own words and its How-to-read lines). Hierarchy, consistency and phone are computed from the live check so they can be re-run each round: hierarchy 5 minus one each for >6,000 words in the first render, >15,000, data settled after 4 s, a phone's first content after 1.5 s; consistency 5 minus one each for >5% empty cells, >10%, wide layout shift >0.05, a bare 'Loading…'/'Reading…' that names nothing; phone 5 minus one each for a page >6,000 px, >12,000 px, >15% of taps under 44 px, >30%, phone layout shift >0.05. A tab's computed scores are the mean over its sub-tabs (Everything included). Overall = mean of the five.


## Summary

49 pages, 205 sub-tabs (plus Everything on each of 40 pages, and the market page's six kinds). Overall score spread: 3.56 to 4.8 (median 4.2).

### The ten lowest, with their main problem

| # | Page | Overall | C / H / Cons / P / T | Main problem (fix 1) |
|---|---|---|---|---|
| 1 | Explosive stocks & assets (?tab=exploder) | 3.56 | 2 / 3.8 / 4.2 / 4.8 / 3 | Research: mount closed folds lazily (36,083 words) |
| 2 | Today (?tab=today) | 3.74 | 3 / 4.7 / 5 / 3 / 3 | Give untested calls the one Untested badge and a quieter colour than a tested reading (display only) |
| 3 | Today's board (part of Buying windows: "Today's board") (?tab=board) | 3.76 | 2 / 4 / 4 / 4.8 / 4 | Scoreboard: fold rules with no graded row into one line (as tabs43 did for sentiment) |
| 4 | Market page (?tab=markets) | 3.76 | 2 / 3.9 / 5 / 3.9 / 4 | One verdict on the first screen: the header badge; the Signal card's large badge only when the header is out of view (or smaller) |
| 5 | Under $10 (?tab=cheap) | 3.8 | 2 / 4.8 / 4.6 / 4.6 / 3 | Price: cap each list at 10 rows with 'show all' (12,847 px) |
| 6 | Politicians' trades (?tab=congress) | 3.8 | 4 / 4 / 5 / 2 / 4 | Confirm taps live |
| 7 | Undervalued (?tab=undervalued) | 3.8 | 3 / 5 / 4 / 4 / 3 | Untested badge beside BUY |
| 8 | News (?tab=events) | 3.88 | 3 / 4.8 / 4.8 / 2.8 / 4 | Confirm taps live |
| 9 | Crypto prices (part of Crypto prices: "Prices and flows") (?tab=crypto) | 3.94 | 3 / 4.7 / 4.3 / 4.7 / 3 | Crypto › Prices and Everything: hold the board's place (0.088 / 0.077 wide shift) |
| 10 | Options flow & chains (?tab=options) | 3.94 | 2 / 4.2 / 4.7 / 4.8 / 4 | Unusual: window the prints table (23,418 words) |

### Every page, lowest first

exploder 3.56, today 3.74, board 3.76, markets 3.76, cheap 3.8, congress 3.8, undervalued 3.8, events 3.88, crypto 3.94, options 3.94, bets 3.98, catalysts 4, picks 4.06, deals 4.08, screener 4.08, nfl 4.12, sports 4.12, kalshi 4.14, props 4.14, buy 4.16, polymarket 4.16, portfolio 4.16, commodities 4.18, cryptodev 4.2, live 4.2, futures 4.24, works 4.24, strategic 4.26, macro 4.32, model 4.32, sources 4.32, equity 4.34, swing 4.36, windows 4.36, spikes 4.4, weather 4.4, dividends 4.42, politics 4.42, challenge 4.44, report 4.44, econ 4.48, fx 4.56, record 4.56, setups 4.56, plays 4.72, changelog 4.8, desk 4.8, glossary 4.8, holdings 4.8

### Next rounds (the ~5 lowest each round, re-scored with before/after shots)

- Round 2: exploder, today, board, markets, cheap
- Round 3: congress, undervalued, events, crypto, options
- Round 4: bets, catalysts, picks, deals, screener
- Round 5: nfl, sports, kalshi, props, buy
- Round 6: polymarket, portfolio, commodities, cryptodev, live

### What changed this round (uiux8)

Shell-wide (every page): the breadcrumb names a part as its part row does and never repeats a name; the browser tab names the page and sub-tab first; the market clock's detail moved past 1680 px so the breadcrumb fits at 1440; the daily check's chip names itself; How to read is one line on a phone. Per tab: Bets (bet panel verdict on a phone), Market page (the Marketstack quota line plain in Simple), Economy (no 'Economy › Economy'), Crypto prices and Swing setups (no repeated family name). Scores above are the live check's, before this round deploys; the next round re-scores these from the first live check after the merge.


## Start here


### Today · ?tab=today · overall 3.74

1. **Who and the question.** Anyone opening the site: what changed since the last close, and does the one tested rule hold anything? (How-to-read: "This page sums up what changed since the last close and what the site's one tested rule holds.")
2. **First screen.** first content 314 ms wide / 1261 ms phone; data settled 2.4 s; 3,350 words in the first render; phone page 11,804 px; layout shift 0.002 wide / 0.031 phone; phone taps under 44 px: 21 of 116. First sections read: The rule holds 2 of 9 funds, 7 in cash. Loading line on a phone: "Reading the lists…" at 2305 ms.
3. **Main actions.** Read the lead; open a starred market (1 tap); switch sub-tab (1 tap). The tested rule's card is the first card, below the How-to-read row and the first-visit guide.
4. **Confusing words, dead ends.** Untested 'LEANS UP strong' calls sit in bold green badges in the Signals today card, with 'Rule not tested yet' in small grey under each: the strongest-looking thing on the page is untested. 'Indicator rule', 'judged by 2027-06-30' unexplained in place.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4.7, consistency 5, phone 3, trust 3. **Top fixes:** (1) Give untested calls the one Untested badge and a quieter colour than a tested reading (display only) · (2) Move the first-visit guide under the lead so the headline answer is the first thing read · (3) Phone: 11,027 px on Now; fold 'Around the desk' cards by default

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 3,350 w · 11,804 px · 21/116 small | 4 / 5 / 3 | – |
| Start here | What the tested rule says now, open buying windows, what to buy and bet on | 3,292 w · 11,027 px · 21/104 small | 4 / 5 / 3 | – |
| Since the close | Since the last close: futures and world markets, after-hours movers, squeeze watch, new explosive entries, coin drivers, catalysts, biggest bet moves | 2,922 w · 10,768 px · 26/104 small | 5 / 5 / 3 | – |
| Where things stand | Where things stand: your holdings, watchlist and the model's readings | 1,874 w · 6,516 px · 20/72 small | 5 / 5 / 3 | – |
| Around the desk | Track record, Bitcoin this 15 minutes, your watchlist, biggest moves, unusual days, next games, macro states, coming up | 1,966 w · 8,351 px · 20/91 small | 5 / 5 / 3 | – |
| More from the site | Catalysts this week, politicians' newest buys, strongest tenth, outside readings, sentiment gauges, weather and rates | 1,878 w · 6,436 px · 20/73 small | 5 / 5 / 3 | – |

### What to buy and bet on · ?tab=buy · overall 4.16

1. **Who and the question.** Someone who wants one list: which bets, stocks and coins rank highest today, and how far to trust each? (How-to-read: "This page ranks each market's top rows by the best model the site has.")
2. **First screen.** first content 395 ms wide / 906 ms phone; data settled 1.9 s; 5,482 words in the first render; phone page 8,317 px; layout shift 0.003 wide / 0 phone; phone taps under 44 px: 1 of 39. First sections read: Best bets right now. Loading line on a phone: "Loading What to buy and bet on…" at 1416 ms.
3. **Main actions.** Scan the ranked lists (0 taps); open a row (1 tap); sub-tabs Bets / Stocks / Coins / Record.
4. **Confusing words, dead ends.** 'Best bets right now' over untested rankings; record badges ('Not tested yet: 10 written, 0 with a result yet') long; the rank number '#1' reads like a recommendation.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4.8, consistency 5, phone 4, trust 4. **Top fixes:** (1) One headline per list saying what the rank is and is not (no edge shown yet) in the list's header, not in each row · (2) Record badge shortened to the shared Untested badge with the count on hover · (3) Coins sub-tab: 6 small taps on a phone

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 5,482 w · 8,317 px · 1/39 small | 5 / 5 / 4 | – |
| Bets | Best bets right now, each with its reason; bets where an outside reference beats the price after fees | 5,444 w · 8,051 px · 1/37 small | 5 / 5 / 4 | – |
| Stocks | Big movers to watch and the stocks to own (monthly) | 3,101 w · 6,398 px · 12/42 small | 4 / 5 / 3 | – |
| Coins | Coins ranked for a big move, either way (the coin test did not pass) | 866 w · 2,600 px · 6/31 small | 5 / 5 / 4 | – |
| Records and what is next | Each list's record, and the lists that are coming next | 947 w · 3,242 px · 0/21 small | 5 / 5 / 5 | – |

### Today's board (part of Buying windows: "Today's board") · ?tab=board · overall 3.76

1. **Who and the question.** A returning reader: every rule's flags today, side by side, and each rule's scoreboard. (How-to-read: "This page shows today's scored calls side by side.")
2. **First screen.** first content 328 ms wide / 1053 ms phone; data settled 1.9 s; 21,829 words in the first render; phone page 6,256 px; layout shift 0.002 wide / 0 phone; phone taps under 44 px: 0 of 45; empty cells 12.2%. First sections read: none captured. Loading line on a phone: "Today's boardEvery rule's flags today, with each rule's scoreboardLoad" at 1053 ms.
3. **Main actions.** Read the grid; switch sub-tabs; the scoreboard is 15,364 words in the first render.
4. **Confusing words, dead ends.** 12.4% empty cells (the scoreboard's '–' for rules with no record yet); rule names are register ids in places.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 2, hierarchy 4, consistency 4, phone 4.8, trust 4. **Top fixes:** (1) Scoreboard: fold rules with no graded row into one line (as tabs43 did for sentiment) · (2) First render under 15,000 words: Everything mounts the scoreboard closed · (3) Say on the grid's header which rules passed (badge) before the flags

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 21,829 w · 6,256 px · 0/45 small | 3 / 3 / 4 | 21,829 words, 12% empty |
| Signals today | The signals that passed a test and what each names today | 4,238 w · 2,485 px · 0/28 small | 5 / 5 / 5 | – |
| Today's events | Today's events and alerts | 2,348 w · 2,730 px · 0/31 small | 5 / 5 / 5 | – |
| Scoreboard | Every rule's scoreboard | 15,364 w · 3,001 px · 0/39 small | 3 / 3 / 5 | 15,364 words, 12% empty |

## Look up a market


### Market page · ?tab=markets · overall 3.76

1. **Who and the question.** Someone looking up one stock, coin, future or currency: what is it doing and what does the site say about it? (How-to-read: "This page shows everything the site holds on one stock, coin, future or currency.")
2. **First screen.** first content 268 ms wide / 305 ms phone; data settled 4.6 s; 16,467 words in the first render; phone page 12,962 px; layout shift 0.031 wide / 0.03 phone; phone taps under 44 px: 17 of 258. First sections read: Key figures. Loading line on a phone: "Loading history…" at 1334 ms.
3. **Main actions.** Search or pick from the left list (1-2 taps); the market's own tabs (?mt=) for the rest.
4. **Confusing words, dead ends.** Three verdicts compete on the first screen: the header's NOT A BUY + Watch, the Signal card's big NOT A BUY again, and 'Model rating: HOLD — no reliable call'. An operational Marketstack line ('the live share of today (194) is spent') sat on every stock page (fixed this round in Simple). Stock page 16,467 words and 12,962 px on a phone.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 2, hierarchy 3.9, consistency 5, phone 3.9, trust 4. **Top fixes:** (1) One verdict on the first screen: the header badge; the Signal card's large badge only when the header is out of view (or smaller) · (2) Phone: price and change before the Simple/Detailed row and the signals strip · (3) Stock page under the 12,000 px phone budget: fold Catalysts (2,224 px) by default

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| stock | A stock page | 16,467 w · 12,962 px · 17/258 small | 2 / 5 / 3 | 16,467 words, 12,962 px phone, data 4.6 s |
| fund | A fund page | 10,917 w · 9,818 px · 15/244 small | 4 / 5 / 4 | – |
| coin | A coin page | 7,203 w · 7,877 px · 3/224 small | 4 / 5 / 4 | – |
| future | A future page | 3,428 w · 6,539 px · 2/224 small | 4 / 5 / 4 | – |
| currency | A currency page | 3,206 w · 6,405 px · 2/222 small | 5 / 5 / 4 | – |
| index | A index page | 3,209 w · 6,726 px · 2/222 small | 5 / 5 / 4 | – |
| markets | A markets page | 10,918 w · 9,818 px · 15/244 small | 3 / 5 / 4 | – |

### Stock prices · ?tab=equity · overall 4.34

1. **Who and the question.** Someone checking stock prices: where is every listed stock trading and what moved? (How-to-read: "This page lists live stock prices and the day's dated events.")
2. **First screen.** first content 224 ms wide / 278 ms phone; data settled 2.4 s; 4,219 words in the first render; phone page 7,774 px; layout shift 0.003 wide / 0.001 phone; phone taps under 44 px: 16 of 319; empty cells 5.7%. First sections read: Stocks at a glance. Loading line on a phone: "Loading What people are saying…" at 820 ms.
3. **Main actions.** Sort/filter the price list (1 tap); open a row (1 tap); sub-tabs Prices, Sentiment, Catalysts, Directory, Dark pool.
4. **Confusing words, dead ends.** KPI row and the price list are clear; the Directory sub-tab jumped 0.284 wide (tabs43 fixed it; not yet live). 8% empty cells on Prices.
5. **States.** bare loading word (names nothing) on equity/directory; stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 4, hierarchy 5, consistency 4, phone 4.7, trust 4. **Top fixes:** (1) Re-measure Directory after tabs43 deploys · (2) Prices: hide a column empty on every row at a phone width · (3) Sentiment: 6.1% empty cells: fold names with no reading (tabs43's crypto pattern)

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 4,219 w · 7,774 px · 16/319 small | 5 / 4 / 4 | 6% empty |
| Prices | Live stock prices: the whole list, sortable | 1,048 w · 2,630 px · 6/72 small | 5 / 4 / 5 | 8% empty |
| Sentiment | What the experts and the media are saying about each name: scores, change, disagreement, coverage spikes | 1,185 w · 2,953 px · 1/135 small | 5 / 4 / 5 | 6% empty |
| Catalysts | Upcoming earnings and events, more stock readings, and the likely laggards | 669 w · 2,576 px · 9/44 small | 5 / 4 / 4 | shift 0.06 |
| Every listed name | Every US-listed stock, ADR and fund | 1,438 w · 1,643 px · 0/142 small | 5 / 3 / 5 | shift 0.284, bare 'Loading…' |
| Dark pool | Dark-pool volume by stock (FINRA) | 326 w · 1,643 px · 0/31 small | 5 / 5 / 5 | – |

### Crypto prices (part of Crypto prices: "Prices and flows") · ?tab=crypto · overall 3.94

1. **Who and the question.** Someone following coins: prices, flows and derivatives. (How-to-read: "This page lists coin prices with fund flows and futures readings.")
2. **First screen.** first content 234 ms wide / 275 ms phone; data settled 2.4 s; 10,975 words in the first render; phone page 3,475 px; layout shift 0.077 wide / 0.001 phone; phone taps under 44 px: 6 of 277. First sections read: Crypto at a glance. Loading line on a phone: "Reading today's LEANS UP and NOT A BUY…" at 836 ms.
3. **Main actions.** Sort the coin board; open a coin; sub-tabs.
4. **Confusing words, dead ends.** Everything: 0.077 wide layout shift; 'LEANS UP' readings from an untested rule beside prices. Sentiment sub-tab 33.8% empty cells (tabs43 folds them; not yet live).
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4.7, consistency 4.3, phone 4.7, trust 3. **Top fixes:** (1) Crypto › Prices and Everything: hold the board's place (0.088 / 0.077 wide shift) · (2) Coins: 36 small taps on a phone (tabs43 fixed; confirm live) · (3) Name the coin rule's test state once in the KPI row

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 10,975 w · 3,475 px · 6/277 small | 4 / 4 / 5 | shift 0.077 |
| Prices | Live coin prices: the whole list, sortable | 10,932 w · 2,933 px · 6/260 small | 4 / 4 / 5 | shift 0.088 |
| Sentiment | What the experts and the media are saying about each name: scores, change, disagreement, coverage spikes | 572 w · 2,926 px · 0/68 small | 5 / 3 / 5 | 34% empty |
| Big movers and mood | Coins ranked for a big move (the test did not pass), crypto mood, fund flows, Bitcoin this 15 minutes | 2,868 w · 4,030 px · 0/56 small | 5 / 5 / 5 | – |
| Developers | Crypto developer activity at a glance | 444 w · 2,748 px · 0/35 small | 5 / 5 / 5 | – |
| Every coin | Every coin on Coinbase and Binance | 827 w · 2,087 px · 36/84 small | 5 / 5 / 3 | 36 small taps |
| Network and derivatives | More crypto readings: network, derivatives, the whole market | 1,511 w · 2,903 px · 0/37 small | 5 / 4 / 5 | shift 0.072 |

### Futures prices · ?tab=futures · overall 4.24

1. **Who and the question.** Someone following futures: indexes, rates, energy, metals, crops. (How-to-read: "This page lists futures prices for indexes, rates, energy, metals and crops.")
2. **First screen.** first content 917 ms wide / 1104 ms phone; data settled 4.5 s; 2,489 words in the first render; phone page 9,495 px; layout shift 0.003 wide / 0.001 phone; phone taps under 44 px: 6 of 214; empty cells 4.8%. First sections read: Futures at a glance. Loading line on a phone: "Futures pricesIndexes, rates, energy, metals, crops; positioningLoadin" at 421 ms.
3. **Main actions.** Sort; open a contract; sub-tabs.
4. **Confusing words, dead ends.** Context sub-tab 8.9% empty (rose from 7.6%); 'positioning' and 'carry' unexplained where they first appear; data settles 4.5 s on Everything.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4.8, consistency 4.7, phone 4.7, trust 4. **Top fixes:** (1) Context: say why a row is empty (no report yet) instead of '–' · (2) Glossary links on 'carry', 'basis', 'positioning' · (3) Everything: data under 4 s

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 2,489 w · 9,495 px · 6/214 small | 4 / 5 / 4 | data 4.5 s |
| Prices | Live futures prices: the whole list, sortable | 2,392 w · 9,098 px · 6/203 small | 5 / 5 / 4 | – |
| Sentiment | What the experts and the media are saying about each name: scores, change, disagreement, coverage spikes | 521 w · 1,643 px · 0/80 small | 5 / 4 / 5 | 5% empty |
| Big movers | Futures ranked for a big move (the test did not pass) | 2,466 w · 1,643 px · 0/43 small | 5 / 5 / 5 | – |
| Context and the economy | Futures in context; futures and the economy | 3,224 w · 4,650 px · 0/48 small | 5 / 4 / 5 | 9% empty |
| Crops and positioning | More futures readings: crops, positioning | 638 w · 2,548 px · 0/32 small | 5 / 5 / 5 | – |

### Commodities (part of Commodities: "Prices and supply") · ?tab=commodities · overall 4.18

1. **Who and the question.** Someone following raw materials: cash prices, supply and possible shortages. (How-to-read: "This page shows cash prices and supply news for oil, metals, grains and livestock.")
2. **First screen.** first content 339 ms wide / 229 ms phone; data settled 1.9 s; 1,187 words in the first render; phone page 6,793 px; layout shift 0.003 wide / 0.001 phone; phone taps under 44 px: 26 of 69; empty cells 3.3%. First sections read: none captured. Loading line on a phone: "Loading Commodities…" at 775 ms.
3. **Main actions.** Sub-tabs Overview, Cards, Shortages, Shock, Weather, Lanes, World, Movers, Sources (9 sub-tabs).
4. **Confusing words, dead ends.** Nine sub-tabs is the longest row on the site; Lanes shifts 0.11 wide; Overview and Everything have 26 small phone taps (desk.tsx movers grid).
5. **States.** bare loading word (names nothing) on commodities/cards; stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4.9, consistency 4.8, phone 4.2, trust 4. **Top fixes:** (1) Merge Weather and World into Overview (thin: 343 and 283 words) · (2) Lanes: hold the transits table's place (0.11) · (3) Movers grid taps 44 px (tabs track item 2)

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 1,187 w · 6,793 px · 26/69 small | 5 / 5 / 2 | 26 small taps |
| Overview | Every commodity on one table: price, curve, stocks, positioning; the next releases; spreads and ratios | 1,058 w · 5,911 px · 26/61 small | 5 / 5 / 3 | 26 small taps |
| By commodity | One card per commodity, by group: energy, metals, grains, softs, livestock | 5,586 w · 11,375 px · 0/43 small | 5 / 4 / 4 | bare 'Loading…' |
| Potential shortages | Which commodities read tight: stocks, the futures curve, price, positioning and supply shocks, ranked, each with its figure and date; then the companies tied to each and how their shares have moved with it | 6,290 w · 9,108 px · 12/83 small | 4 / 5 / 4 | – |
| Supply-shock watch | What the news says about supply this week, by commodity | 988 w · 3,116 px · 9/40 small | 5 / 5 / 4 | – |
| Weather and crops | Drought, El Niño, crop condition and progress (USDA) | 343 w · 1,602 px · 0/25 small | 5 / 5 / 5 | – |
| Shipping chokepoints | Shipping chokepoints (IMF PortWatch): a card and chart for each sea lane | 1,445 w · 4,554 px · 0/26 small | 5 / 4 / 5 | shift 0.11 |
| World prices | World Bank and FAO monthly prices | 283 w · 2,352 px · 0/25 small | 5 / 5 / 5 | – |
| Most likely to move | Commodities ranked for a big move (the test did not pass) | 2,390 w · 1,645 px · 0/42 small | 5 / 5 / 5 | – |
| Method and sources | How each figure is worked out, every source and what is not read | 1,916 w · 1,392 px · 0/32 small | 5 / 5 / 5 | – |

### Currencies · ?tab=fx · overall 4.56

1. **Who and the question.** Someone following currencies and the central-bank days that move them. (How-to-read: "This page lists currency pairs and the central-bank dates that move them.")
2. **First screen.** first content 841 ms wide / 730 ms phone; data settled 3.4 s; 3,294 words in the first render; phone page 3,925 px; layout shift 0.002 wide / 0.032 phone; phone taps under 44 px: 6 of 293. First sections read: Currencies at a glance. Loading line on a phone: "CurrenciesCurrency pairs, live; carry and central-bank daysLoading thi" at 206 ms.
3. **Main actions.** Sort; open a pair; sub-tabs.
4. **Confusing words, dead ends.** Clear; 'carry' is jargon on the first screen.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 4, hierarchy 5, consistency 5, phone 4.8, trust 4. **Top fixes:** (1) Glossary link on 'carry' · (2) Context: 7,853 px on a phone · (3) Movers: reuse the futures header words (they share a card title)

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 3,294 w · 3,925 px · 6/293 small | 5 / 5 / 5 | – |
| Prices | Live currency prices: the whole list, sortable | 3,235 w · 3,590 px · 6/283 small | 5 / 5 / 5 | – |
| Sentiment | What the experts and the media are saying about each name: scores, change, disagreement, coverage spikes | 277 w · 1,564 px · 0/39 small | 5 / 5 / 5 | – |
| Big movers | Currencies ranked for a big move (the test did not pass) | 1,709 w · 1,564 px · 0/36 small | 5 / 5 / 5 | – |
| Context, carry and central banks | Currencies in context, central banks and carry, more readings | 2,759 w · 7,853 px · 0/53 small | 5 / 5 / 4 | – |

### Strategic materials (part of Commodities: "Strategic materials") · ?tab=strategic · overall 4.26

1. **Who and the question.** Someone tracking US-backed mines and materials. (How-to-read: "This page tracks mines and materials the US government is backing.")
2. **First screen.** first content 390 ms wide / 267 ms phone; data settled 1.9 s; 2,293 words in the first render; phone page 11,387 px; layout shift 0.014 wide / 0.002 phone; phone taps under 44 px: 1 of 70; empty cells 6.3%. First sections read: none captured. Loading line on a phone: "Loading Strategic materials…" at 770 ms.
3. **Main actions.** Read the companies table; sub-tabs Companies, Materials, Actions.
4. **Confusing words, dead ends.** Everything 11,387 px on a phone; 8.3% empty cells on Companies.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 5, consistency 4.5, phone 4.8, trust 4. **Top fixes:** (1) Companies: fold empty columns on a phone · (2) Everything: fold Actions · (3) A line saying none of this is a signal

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 2,293 w · 11,387 px · 1/70 small | 5 / 4 / 4 | 6% empty |
| Companies | The mines and companies the US government is backing, sortable | 859 w · 1,735 px · 0/62 small | 5 / 4 / 5 | 8% empty |
| By material | The same list by material | 754 w · 3,609 px · 0/23 small | 5 / 5 / 5 | – |
| Federal actions and method | Federal actions, and how this list was made | 942 w · 1,936 px · 1/30 small | 5 / 5 / 5 | – |

### Live movers · ?tab=live · overall 4.2

1. **Who and the question.** Someone watching the market now: movers, halts, after hours. (How-to-read: "This page shows what is moving right now, trading halts and after-hours moves.")
2. **First screen.** first content 222 ms wide / 191 ms phone; data settled 3.8 s; 2,228 words in the first render; phone page 8,731 px; layout shift 0.003 wide / 0.001 phone; phone taps under 44 px: 0 of 50; empty cells 2.9%. First sections read: none captured. Loading line on a phone: "Reading the first of 1001 stocks' prices…" at 1718 ms.
3. **Main actions.** Read Now; sub-tabs Tape, Movers, News, Monitor.
4. **Confusing words, dead ends.** Data settles 3.7-3.9 s on every sub-tab (the slowest family); bare 'Loading…' on Tape and News.
5. **States.** bare loading word (names nothing) on live/tape, live/news, live/monitor; stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4.7, consistency 4.5, phone 4.8, trust 4. **Top fixes:** (1) Say what is being read ('Reading the tape…') instead of 'Loading…' · (2) Movers first on a phone (the question the page answers) · (3) Closed market: one line at the top saying the page shows the last session

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 2,228 w · 8,731 px · 0/50 small | 4 / 5 / 4 | – |
| Right now | The session lead and what changed in the last 15 minutes | 2,119 w · 4,909 px · 0/46 small | 4 / 5 / 5 | – |
| Internals, charts and strips | Breadth, the fear curve, put/call and rotation; SPY and QQQ today with VWAP; Explosive and Under $10 names moving now; Bitcoin and ether funding, open interest and forced closes | 1,306 w · 5,161 px · 2/28 small | 5 / 4 / 5 | bare 'Loading…' |
| Movers and sectors | Today's catalysts, movers that matter, today's trading halts, sector heat | 514 w · 3,531 px · 0/36 small | 5 / 5 / 5 | – |
| Bets, headlines, the week | Prediction markets moving most, headlines for your names, catalysts this week | 730 w · 3,339 px · 6/47 small | 5 / 4 / 5 | bare 'Loading…' |
| Every market, live | Every market we watch, live: the full price grid; forced closes on OKX | 780 w · 5,626 px · 0/37 small | 5 / 4 / 5 | bare 'Loading…' |

## Find stocks


### Buying windows (part of Buying windows: "Open windows") · ?tab=windows · overall 4.36

1. **Who and the question.** Someone who wants only tested signals: which passed a test and are open now? (How-to-read: "This page lists stocks where a signal that passed a test fired recently.")
2. **First screen.** first content 198 ms wide / 227 ms phone; data settled 2.7 s; 5,326 words in the first render; phone page 9,121 px; layout shift 0.002 wide / 0 phone; phone taps under 44 px: 0 of 64. First sections read: Nothing has earned a place yet. Loading line on a phone: "Loading the open buying windows…" at 734 ms.
3. **Main actions.** Read the open list; open a row; Record and Method sub-tabs.
4. **Confusing words, dead ends.** Everything's first card says 'Nothing has earned a place yet' while Today's lead card shows 'Open buying windows: A signal fired for ABTC…': two answers to one question on two pages.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 5, consistency 5, phone 4.8, trust 4. **Top fixes:** (1) Say the same thing on Today and here (which windows count as open) · (2) Open sub-tab: 141 taps; group by signal · (3) Method: link each rule to its test

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 5,326 w · 9,121 px · 0/64 small | 5 / 5 / 4 | – |
| Open windows | Every open buying window: list, cards or timeline, with filters | 4,308 w · 3,653 px · 0/141 small | 5 / 5 / 5 | – |
| Has this worked? | Has this worked so far? The page's own record | 1,050 w · 3,718 px · 0/27 small | 5 / 5 / 5 | – |
| Inputs and method | Past windows, every input and its test, how windows are made | 1,887 w · 3,127 px · 0/31 small | 5 / 5 / 5 | – |

### Screener · ?tab=screener · overall 4.08

1. **Who and the question.** Someone filtering stocks by readings. (How-to-read: "This page filters every instrument by the readings you choose.")
2. **First screen.** first content 270 ms wide / 220 ms phone; data settled 1.8 s; 3,923 words in the first render; phone page 7,819 px; layout shift 0.003 wide / 0 phone; phone taps under 44 px: 0 of 55. First sections read: none captured. Loading line on a phone: "Loading today's best buys…" at 729 ms.
3. **Main actions.** Pick a sub-tab (9) then filter; the intro card and two folds come before the sub-tab bar (at ~680 px on a phone).
4. **Confusing words, dead ends.** Backdrop today and Signals strip both before the page's own header; 'Best buys' names an untested ranking.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4.8, consistency 5, phone 4.6, trust 3. **Top fixes:** (1) Sub-tab bar above the intro card's count line on a phone · (2) Unusual: 17,089 words; window the table · (3) One Untested badge on 'Best buys'

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 3,923 w · 7,819 px · 0/55 small | 5 / 5 / 4 | – |
| Best buys | Today's BUYs ranked by registered evidence: a rule whose test passed first, then BUYs under a forward test with more readings agreeing, each with its record and liquidity; then the agreement list | 3,790 w · 6,953 px · 0/46 small | 5 / 5 / 4 | – |
| Every stock | Every US stock with a stored price: size, exchange, price, close date, moves, volume, BUY / NOT A BUY | 2,476 w · 4,781 px · 0/64 small | 5 / 5 / 5 | – |
| Screen everything | Screen every instrument: filters, sort, columns | 2,009 w · 3,438 px · 0/60 small | 5 / 5 / 5 | – |
| Unusual moves and scans | Scans today (new and dropped BUYs, stocks moving now, before the open and after hours, whether every scan ran on time), then the last close's unusual moves and the wider scan | 17,089 w · 9,228 px · 15/208 small | 3 / 5 / 4 | 17,089 words |
| Breakout watchlist | The breakout watchlist | 545 w · 2,850 px · 0/53 small | 5 / 5 / 5 | – |
| Before the open and halts | Before the open: pre-market movers; today's trading halts | 2,882 w · 8,192 px · 0/28 small | 5 / 5 / 4 | – |
| Shares sold short | Shares sold short: short interest and short volume | 1,000 w · 5,745 px · 0/26 small | 5 / 5 / 5 | – |
| Analysts and insiders | Analysts' forecasts and insiders' trades | 529 w · 1,792 px · 0/25 small | 5 / 5 / 5 | – |
| Scan history | Everything the scan stored | 1,722 w · 1,505 px · 0/27 small | 5 / 5 / 5 | – |

### Under $10 · ?tab=cheap · overall 3.8

1. **Who and the question.** Someone looking at stocks under $10 and what moves them. (How-to-read: "This page covers stocks under $10 and what tends to move them.")
2. **First screen.** first content 158 ms wide / 167 ms phone; data settled 1.7 s; 1,516 words in the first render; phone page 5,470 px; layout shift 0.003 wide / 0 phone; phone taps under 44 px: 0 of 48. First sections read: none captured. Loading line on a phone: "Loading Today's 10…" at 672 ms.
3. **Main actions.** Nine sub-tabs; Price lists 12,847 px on a phone (over budget).
4. **Confusing words, dead ends.** Many lists with similar names (Today, Growing, Price, Movers, Wide); bare 'Loading…' on Growing, News, Wide.
5. **States.** bare loading word (names nothing) on cheap/growing, cheap/news, cheap/wide; stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 2, hierarchy 4.8, consistency 4.6, phone 4.6, trust 3. **Top fixes:** (1) Price: cap each list at 10 rows with 'show all' (12,847 px) · (2) Rename sub-tabs by question (wording pass, same meaning) · (3) One Untested line per list

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 1,516 w · 5,470 px · 0/48 small | 5 / 5 / 5 | – |
| Today's 10 | Today's 10 under $10: the strongest 20-day runs by the one Under $10 rule whose pass survives the whole-register correction, with each name's risks and trading cost | 1,487 w · 4,974 px · 0/33 small | 5 / 5 / 5 | – |
| Growing revenue | Under $10: is the business growing? The growing-revenue list and the early-revenue list (cash to get there), every company on one line | 2,354 w · 9,496 px · 0/128 small | 5 / 4 / 4 | bare 'Loading…' |
| With good news | Either of those lists, with good news; the flipped check list; what the experts and the media are saying about every name under $10 | 2,408 w · 5,964 px · 1/181 small | 5 / 4 / 5 | bare 'Loading…' |
| Price flags | Stocks under $10: which ones tend to jump. Breakout on heavy volume, strongest 20-session run, the business behind today's flags | 7,467 w · 12,847 px · 0/83 small | 4 / 5 / 2 | 12,847 px phone |
| Most likely to move | Under $10: most likely to move big | 3,222 w · 1,421 px · 0/39 small | 5 / 5 / 5 | – |
| What's pushing them | What's pushing these stocks | 2,940 w · 1,421 px · 0/114 small | 5 / 4 / 5 | 5% empty |
| Squeeze watch | Short squeeze watch | 8,765 w · 1,421 px · 0/160 small | 4 / 5 / 5 | – |
| All stocks under $10 | Every US stock under $10 with its growth card: a wider list than the tested ones, sortable, with CSV | 2,104 w · 4,032 px · 0/104 small | 5 / 4 / 5 | bare 'Loading…' |
| More readings and trials | More readings on cheap stocks; late-stage drug trials finishing soon | 1,584 w · 2,272 px · 1/41 small | 5 / 5 / 5 | – |

### Explosive stocks & assets · ?tab=exploder · overall 3.56

1. **Who and the question.** Someone looking for big moves either way. (How-to-read: "This page lists stocks and coins the model thinks may move a lot soon.")
2. **First screen.** first content 365 ms wide / 227 ms phone; data settled 2.4 s; 13,068 words in the first render; phone page 9,663 px; layout shift 0.004 wide / 0 phone; phone taps under 44 px: 0 of 134. First sections read: Stocks: most likely to move big. Loading line on a phone: "Loading…" at 1246 ms.
3. **Main actions.** Seven sub-tabs; Research is 36,083 words (the site's heaviest first render).
4. **Confusing words, dead ends.** Research, Drivers, Board, Top over 11,000 words each; Squeeze has a column empty in all 17 rows.
5. **States.** bare loading word (names nothing) on exploder/all, exploder/top; stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 2, hierarchy 3.8, consistency 4.2, phone 4.8, trust 3. **Top fixes:** (1) Research: mount closed folds lazily (36,083 words) · (2) Squeeze: hide the always-empty 'Short % of shares' column · (3) Board: 30 small taps on a phone

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 13,068 w · 9,663 px · 0/134 small | 4 / 4 / 4 | bare 'Loading…' |
| Most likely to move | Today's 10 with reasons, risks and whether each trades; then every scored stock | 12,966 w · 9,023 px · 0/114 small | 4 / 4 / 4 | bare 'Loading…' |
| Explosive board | Explosive stocks & assets: today's flags, and this week's stock list | 13,338 w · 2,234 px · 30/315 small | 4 / 5 / 5 | – |
| Coins and other assets | Coins and other assets: going up or down? Their big-move lists | 11,805 w · 2,234 px · 0/64 small | 3 / 5 / 5 | – |
| What's pushing them | What's pushing these stocks | 15,366 w · 1,515 px · 0/116 small | 3 / 4 / 5 | 15,366 words, 10% empty |
| Squeeze watch | Short squeeze watch | 3,078 w · 1,515 px · 0/73 small | 5 / 3 / 5 | 12% empty |
| Breakout rules | What trips the breakout rules today | 8,019 w · 1,515 px · 0/174 small | 4 / 5 / 5 | – |
| Research and trials | Research behind this tab; late-stage drug trials finishing soon | 36,083 w · 2,374 px · 1/46 small | 3 / 4 / 5 | 36,083 words, 9% empty |

### Catalysts · ?tab=catalysts · overall 4

1. **Who and the question.** Someone checking dated company events ahead and what each kind did before. (How-to-read: "This page lists dated company events ahead, such as earnings and trial completions, and what past events of each kind did.")
2. **First screen.** first content 167 ms wide / 413 ms phone; data settled 2.7 s; 13,790 words in the first render; phone page 2,034 px; layout shift 0.003 wide / 0.001 phone; phone taps under 44 px: 0 of 80. First sections read: none captured. Loading line on a phone: "Loading…" at 1484 ms.
3. **Main actions.** Scroll the calendar; open a row.
4. **Confusing words, dead ends.** 13,790 words first render; bare 'Loading…'.
5. **States.** bare loading word (names nothing) on catalysts; stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4, consistency 4, phone 5, trust 4. **Top fixes:** (1) Window the calendar · (2) Name what is loading · (3) Group by week with sticky week headers

### Volume spikes · ?tab=spikes · overall 4.4

1. **Who and the question.** Someone looking for unusually heavy trading. (How-to-read: "This page shows stocks that traded far more shares than usual.")
2. **First screen.** first content 388 ms wide / 312 ms phone; data settled 1.4 s; 827 words in the first render; phone page 1,366 px; layout shift 0.045 wide / 0.011 phone; phone taps under 44 px: 0 of 26. First sections read: none captured. Loading line on a phone: "Volume spikesWhich stocks traded far more than usual at the last close" at 312 ms.
3. **Main actions.** Today, Previous, Research sub-tabs.
4. **Confusing words, dead ends.** Previous has 84 words (nearly empty) with no empty-state sentence; Everything shifts 0.045.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 5, consistency 5, phone 5, trust 4. **Top fixes:** (1) Previous: a one-line empty state saying when it fills · (2) Hold Everything's place · (3) Link each spike to its market page

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 827 w · 1,366 px · 0/26 small | 5 / 5 / 5 | – |
| Heavy-volume days | Stocks that traded far more than usual at the last close | 183 w · 1,320 px · 0/25 small | 5 / 5 / 5 | – |
| One session on | The previous list, one session on | 84 w · 1,320 px · 0/25 small | 5 / 5 / 5 | – |
| Research | What stored spikes went on to do, and whether a spike holds or is a fake | 728 w · 1,320 px · 0/26 small | 5 / 5 / 5 | – |

### Swing setups (part of Swing setups: "Rankings and setups") · ?tab=swing · overall 4.36

1. **Who and the question.** Someone looking at few-day trades: ranking, setups, bands, families. (How-to-read: "This page ranks stocks for trades lasting a few days to a few weeks.")
2. **First screen.** first content 432 ms wide / 236 ms phone; data settled 2.0 s; 1,767 words in the first render; phone page 5,705 px; layout shift 0.041 wide / 0 phone; phone taps under 44 px: 0 of 60. First sections read: Swing candidates by the combined model (did not pass its test). Loading line on a phone: "Loading the ranking…" at 745 ms.
3. **Main actions.** Six sub-tabs; Record has 1,441 controls on one sub-tab.
4. **Confusing words, dead ends.** 'None today' empty state on Setups is the only empty state the live check found: good wording, but the page has six sub-tabs of untested lists.
5. **States.** empty-state text found on swing/setups; stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4.9, consistency 4.9, phone 5, trust 4. **Top fixes:** (1) Record: 1,441 controls; paginate · (2) Ranking and Everything: 0.04 shift · (3) A family-level note (like Model lists) that none passed

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 1,767 w · 5,705 px · 0/60 small | 5 / 5 / 5 | – |
| Ranking | The swing desk at a glance and the candidates by the combined model | 1,656 w · 4,987 px · 0/53 small | 5 / 5 / 5 | – |
| Setups firing | Today's setups, the five scored setups, candidates that passed a test, and the untested watch list | 1,670 w · 3,034 px · 0/28 small | 5 / 5 / 5 | – |
| Tightest bands | Stocks with the narrowest Bollinger bands against their own past year: quiet prices, no direction | 1,490 w · 2,882 px · 0/88 small | 5 / 4 / 5 | 6% empty |
| Strategy families | The twelve strategy families, each as an exact rule with its record after costs | 915 w · 3,345 px · 0/27 small | 5 / 5 / 5 | – |
| Record | How the ranking has done on history, and the track record of every candidate | 9,722 w · 3,216 px · 0/1441 small | 4 / 5 / 5 | – |
| Risk and what was left out | Reference stops and risk; registered tests not yet run and families left out | 690 w · 1,320 px · 0/29 small | 5 / 5 / 5 | – |

### Small-company deals · ?tab=deals · overall 4.08

1. **Who and the question.** Someone looking at small-company deals and their pluses and minuses. (How-to-read: "This page lists deals that small companies priced $0.01 to $5 reported to the SEC.")
2. **First screen.** first content 429 ms wide / 204 ms phone; data settled 2.5 s; 1,898 words in the first render; phone page 10,118 px; layout shift 0.003 wide / 0 phone; phone taps under 44 px: 3 of 126. First sections read: none captured. Loading line on a phone: "Loading…" at 1239 ms.
3. **Main actions.** Strategic, Partnership, Financing, Other, Method sub-tabs; ~10,000 px on a phone per list.
4. **Confusing words, dead ends.** Every list sub-tab ~10,000 px on a phone; bare 'Loading…'.
5. **States.** bare loading word (names nothing) on deals/all, deals/strategic, deals/partnership, deals/other, deals/method; stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 5, consistency 4.2, phone 4.2, trust 4. **Top fixes:** (1) Phone: one line per deal, details in a drawer · (2) Name what is loading · (3) Method: the 'not tested yet' line at the top of each list

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 1,898 w · 10,118 px · 3/126 small | 5 / 4 / 4 | bare 'Loading…' |
| Strategic deals | A company or other strategic buyer takes shares; newest first | 1,833 w · 9,738 px · 3/122 small | 5 / 4 / 4 | bare 'Loading…' |
| Partnership / new market | Distribution, licensing, joint ventures, supply and government contracts that take a company to new markets | 1,842 w · 10,310 px · 3/122 small | 5 / 4 / 4 | bare 'Loading…' |
| Financing, not strategic | Money raised from financing houses and other investors, kept apart from strategic deals | 1,852 w · 10,974 px · 3/122 small | 5 / 5 / 4 | – |
| Insiders and other filings | Large holders, insiders and filings the reader could not place | 1,841 w · 9,738 px · 3/122 small | 5 / 4 / 4 | bare 'Loading…' |
| How this tab works | Which filings are read, how a deal is sorted, where each plus and minus comes from | 2,245 w · 5,774 px · 3/47 small | 5 / 4 / 5 | bare 'Loading…' |

### Undervalued · ?tab=undervalued · overall 3.8

1. **Who and the question.** Someone looking for cheap stocks on valuation, quality, momentum. (How-to-read: "This page ranks stocks by how cheap they are and marks each BUY or NOT A BUY, with the reason.")
2. **First screen.** first content 311 ms wide / 201 ms phone; data settled 1.8 s; 3,559 words in the first render; phone page 7,566 px; layout shift 0.02 wide / 0 phone; phone taps under 44 px: 2 of 30. First sections read: none captured. Loading line on a phone: "Loading…" at 703 ms.
3. **Main actions.** Read the ranked list; BUY / NOT A BUY each with the reason.
4. **Confusing words, dead ends.** 'BUY' on an untested ranking: the page says not tested yet in its hint; check the badge is the Untested one.
5. **States.** bare loading word (names nothing) on undervalued; stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 5, consistency 4, phone 4, trust 3. **Top fixes:** (1) Untested badge beside BUY · (2) Name what is loading · (3) Phone: 7,566 px

### Dividends · ?tab=dividends · overall 4.42

1. **Who and the question.** Someone looking for payers and holder returns. (How-to-read: "This page lists stocks by the dividends they have paid and by price change plus dividends together.")
2. **First screen.** first content 380 ms wide / 453 ms phone; data settled 3.0 s; 4,020 words in the first render; phone page 9,592 px; layout shift 0.003 wide / 0 phone; phone taps under 44 px: 0 of 216; empty cells 1.7%. First sections read: Dividends at a glance. Loading line on a phone: "Loading Dividends…" at 957 ms.
3. **Main actions.** Seven sub-tabs; Everything 9,592 px on a phone.
4. **Confusing words, dead ends.** Method shifts 0.064 wide; bare 'Loading…'.
5. **States.** bare loading word (names nothing) on dividends/yield, dividends/money, dividends/safety, dividends/calendar, dividends/method; stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 4, hierarchy 5, consistency 4.2, phone 4.9, trust 4. **Top fixes:** (1) Hold Method's place · (2) Name what is loading · (3) Everything: fold Method

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 4,020 w · 9,592 px · 0/216 small | 5 / 5 / 4 | – |
| Highest yield | Trailing and forward yield on the latest stored close, with yield traps flagged | 829 w · 3,017 px · 0/64 small | 5 / 4 / 5 | bare 'Loading…' |
| Most money made | Total return with dividends reinvested over 1, 3, 5 and 10 years, beside price alone; income on $10,000 bought years ago | 702 w · 3,117 px · 0/64 small | 5 / 4 / 5 | bare 'Loading…' |
| Biggest payers | Cash paid to shareholders in twelve months: dividends and, separately, buybacks (SEC filings) | 717 w · 3,057 px · 0/64 small | 5 / 5 / 5 | – |
| Growers | Years of increases in a row, growth rates and the last raise | 711 w · 3,057 px · 0/65 small | 5 / 5 / 5 | – |
| Safest payers | An untested safety score with its five parts shown: payout of profit and of free cash flow, debt, years without a cut, the latest payments | 814 w · 3,311 px · 0/65 small | 5 / 4 / 5 | bare 'Loading…' |
| Next ex-dates | Estimated next ex-dividend days from each payer's own rhythm | 857 w · 3,137 px · 0/65 small | 5 / 4 / 5 | bare 'Loading…' |
| Method and sources | How each figure is worked out, where it comes from, coverage and what is not shown | 1,160 w · 4,191 px · 0/25 small | 5 / 3 / 5 | shift 0.064, bare 'Loading…' |

### Chart patterns (part of Swing setups: "Chart patterns") · ?tab=setups · overall 4.56

1. **Who and the question.** Someone looking at chart patterns and revenue jumps. (How-to-read: "This page shows named chart patterns and which stocks show them now.")
2. **First screen.** first content 398 ms wide / 238 ms phone; data settled 1.9 s; 622 words in the first render; phone page 2,361 px; layout shift 0.002 wide / 0.001 phone; phone taps under 44 px: 0 of 32. First sections read: none captured. Loading line on a phone: "Chart patternsWhich chart patterns are showing, and did any pass a tes" at 238 ms.
3. **Main actions.** Status, Lists, Revenue, Tests sub-tabs.
4. **Confusing words, dead ends.** Lists has 212 controls in 994 words: a link per cell.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 4, hierarchy 5, consistency 5, phone 4.8, trust 4. **Top fixes:** (1) Lists: one link per row · (2) Revenue: 7 small taps · (3) Status first line: how many patterns are live

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 622 w · 2,361 px · 0/32 small | 5 / 5 / 5 | – |
| Where the patterns stand | What the tests found, the stock pullback status and the crypto status | 571 w · 1,986 px · 0/27 small | 5 / 5 / 5 | – |
| Trend breaks and stand-asides | Every scored name: trend break or stand aside, one line each | 994 w · 2,815 px · 0/212 small | 5 / 5 / 5 | – |
| Revenue jumped, price did not | Companies whose revenue jumped and whose price did not | 1,952 w · 5,094 px · 7/42 small | 5 / 5 / 4 | – |
| Tests | The two pattern tests in figures and how the statistics are read | 652 w · 3,503 px · 0/28 small | 5 / 5 / 5 | – |

### Top-ranked stocks (monthly) (part of Model lists: "Top-ranked (monthly)") · ?tab=plays · overall 4.72

1. **Who and the question.** Someone looking at the month's strongest stocks by 12-month return. (How-to-read: "This page lists the month's strongest stocks by their return over the past year.")
2. **First screen.** first content 276 ms wide / 393 ms phone; data settled 1.8 s; 6,405 words in the first render; phone page 9,027 px; layout shift 0.003 wide / 0.012 phone; phone taps under 44 px: 1 of 133. First sections read: none captured. Loading line on a phone: "Top-ranked stocks (monthly)Which stocks are this month's strongest ten" at 393 ms.
3. **Main actions.** List, Others, Tests sub-tabs.
4. **Confusing words, dead ends.** The family note ('None of these four lists has passed a registered test') is clear; Everything 9,027 px on a phone.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 4, hierarchy 4.8, consistency 5, phone 4.8, trust 5. **Top fixes:** (1) Everything: fold Tests · (2) List: 69 controls on a phone · (3) Link 'strongest tenth' to the glossary

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 6,405 w · 9,027 px · 1/133 small | 4 / 5 / 4 | – |
| This month's list | This month's candidates: the strongest tenth by 12-month return | 2,352 w · 2,784 px · 0/69 small | 5 / 5 / 5 | – |
| Dropped and other rules | Names that dropped off this month, and names under the other rules | 1,129 w · 3,351 px · 1/92 small | 5 / 5 / 5 | – |
| How it was tested | Complete data, every rule and variable, holding periods | 4,389 w · 1,731 px · 0/31 small | 5 / 5 / 5 | – |

### Model picks score (part of Model lists: "Model picks score") · ?tab=picks · overall 4.06

1. **Who and the question.** Someone looking at one learned score for every stock. (How-to-read: "This page shows one learned score for every stock, refitted each month.")
2. **First screen.** first content 256 ms wide / 196 ms phone; data settled 1.8 s; 6,159 words in the first render; phone page 9,474 px; layout shift 0.005 wide / 0 phone; phone taps under 44 px: 16 of 50. First sections read: The lists when the history ended. Loading line on a phone: "Loading Model picks score…" at 699 ms.
3. **Main actions.** Lists, Rules, Research sub-tabs.
4. **Confusing words, dead ends.** Lists: 40 of 72 taps small on a phone (tabs43 fixed the ticker; confirm live); 'learned score' unexplained.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4.5, consistency 5, phone 3.8, trust 4. **Top fixes:** (1) Confirm tabs43's taps live · (2) Glossary link on 'learned score' · (3) Research: 'Loading the live lists.' ends with a full stop, the rest with …

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 6,159 w · 9,474 px · 16/50 small | 4 / 5 / 2 | 16 small taps |
| The lists | What the model ranks highest and lowest this month | 6,131 w · 3,347 px · 40/72 small | 4 / 5 / 3 | 40 small taps |
| Buy and sell rules | Buy and sell rules, tested together | 876 w · 2,021 px · 0/31 small | 5 / 5 / 5 | – |
| Record and research | The live record, calibration, model tests, history and the rule sweep | 4,805 w · 1,917 px · 0/32 small | 5 / 5 / 5 | – |

## Flows & filings


### Options flow & chains · ?tab=options · overall 3.94

1. **Who and the question.** Someone following big and unusual option trades and chains. (How-to-read: "This page shows large and unusual option trades and each stock's option prices.")
2. **First screen.** first content 228 ms wide / 372 ms phone; data settled 2.4 s; 23,432 words in the first render; phone page 2,717 px; layout shift 0.003 wide / 0 phone; phone taps under 44 px: 1 of 84; empty cells 1.9%. First sections read: Unusual options. Loading line on a phone: "Reading the prints…" at 1413 ms.
3. **Main actions.** Unusual, Chains, Activity, Sentiment, More sub-tabs.
4. **Confusing words, dead ends.** Unusual and Everything 23,400 words in the first render (budget 15,000); 'prints', 'sweep', 'put/call' unexplained on the first screen.
5. **States.** bare loading word (names nothing) on options/activity, options/more; stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 2, hierarchy 4.2, consistency 4.7, phone 4.8, trust 4. **Top fixes:** (1) Unusual: window the prints table (23,418 words) · (2) Glossary links on prints / sweep / put-call · (3) Activity: 12,571 words; fold per name

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 23,432 w · 2,717 px · 1/84 small | 3 / 5 / 5 | 23,432 words |
| Unusual and big trades | Unusual options; big and unusual calls today | 23,418 w · 2,221 px · 1/70 small | 3 / 5 / 5 | 23,418 words |
| Chains | Chain explorer and the option chain for any stock | 1,422 w · 4,903 px · 1/62 small | 5 / 5 / 5 | – |
| Activity | Options activity | 12,571 w · 1,502 px · 1/91 small | 4 / 4 / 5 | bare 'Loading…' |
| Sentiment | Market sentiment today and the sentiment gauges | 1,602 w · 6,494 px · 1/34 small | 5 / 5 / 4 | – |
| More readings and research | More options readings, other sources, research behind this tab | 297 w · 1,802 px · 1/32 small | 5 / 4 / 5 | bare 'Loading…' |

### Politicians' trades · ?tab=congress · overall 3.8

1. **Who and the question.** Someone following what House members disclosed buying and selling. (How-to-read: "This page shows stock trades that members of the US House disclosed.")
2. **First screen.** first content 196 ms wide / 171 ms phone; data settled 2.7 s; 9,008 words in the first render; phone page 10,325 px; layout shift 0.003 wide / 0 phone; phone taps under 44 px: 35 of 80. First sections read: none captured. Loading line on a phone: "Politicians' tradesWhat did House members disclose buying and selling," at 171 ms.
3. **Main actions.** Scroll trades; open a ticker.
4. **Confusing words, dead ends.** 35 small phone taps (tabs43 fixed; confirm live); 10,325 px on a phone.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 4, hierarchy 4, consistency 5, phone 2, trust 4. **Top fixes:** (1) Confirm taps live · (2) Phone: fold older months · (3) Say how late disclosures are (45 days) at the top

### News · ?tab=events · overall 3.88

1. **Who and the question.** Someone reading headlines as they land, by company. (How-to-read: "This page shows headlines as they arrive, grouped by company.")
2. **First screen.** first content 752 ms wide / 687 ms phone; data settled 1.8 s; 6,002 words in the first render; phone page 10,792 px; layout shift 0.003 wide / 0 phone; phone taps under 44 px: 76 of 144. First sections read: none captured. Loading line on a phone: "Reading the stored news…" at 687 ms.
3. **Main actions.** Stream, By company, Readers, Themes sub-tabs.
4. **Confusing words, dead ends.** Stream: 76 of 141 taps small on a phone (tabs43 fixed; confirm); Everything 10,792 px on a phone.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4.8, consistency 4.8, phone 2.8, trust 4. **Top fixes:** (1) Confirm taps live · (2) Everything: fold Readers · (3) Themes is off the bar: name it in the page lead

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 6,002 w · 10,792 px · 76/144 small | 4 / 5 / 2 | 76 small taps |
| News stream | Press releases, regulators, markets and crypto news as they land | 5,974 w · 6,372 px · 76/141 small | 5 / 5 / 2 | 76 small taps |
| By company | Headlines by company and market | 451 w · 2,447 px · 2/33 small | 5 / 5 / 5 | – |
| Every reader | News from every reader the site has | 1,632 w · 8,306 px · 58/102 small | 5 / 5 / 2 | 58 small taps |
| AI, health and films | AI models: attention and releases; drug approvals, recalls and wastewater; films | 1,246 w · 5,502 px · 44/72 small | 5 / 4 / 3 | 44 small taps, 8% empty |

### Crypto developer activity (part of Crypto prices: "Developer activity") · ?tab=cryptodev · overall 4.2

1. **Who and the question.** Someone comparing coins by developer activity. (How-to-read: "This page ranks coins by how much coding work their projects get.")
2. **First screen.** first content 223 ms wide / 159 ms phone; data settled 1.7 s; 2,023 words in the first render; phone page 4,086 px; layout shift 0.003 wide / 0.001 phone; phone taps under 44 px: 44 of 118; empty cells 2.7%. First sections read: none captured. Loading line on a phone: "Reading the stored developer figures…" at 667 ms.
3. **Main actions.** Read the ranking; open a coin.
4. **Confusing words, dead ends.** 44 of 118 phone taps small (tabs43 fixed; confirm).
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 4, hierarchy 5, consistency 5, phone 3, trust 4. **Top fixes:** (1) Confirm taps live · (2) Say what 'commits' counts · (3) A dated read line on the table

## Bets & sports


### Kalshi (part of Bets: "Kalshi") · ?tab=kalshi · overall 4.14

1. **Who and the question.** Someone betting on Kalshi: today's prices, where they look off, and the record. (How-to-read: "This page shows Kalshi's event bets, their prices and where prices look off.")
2. **First screen.** first content 1337 ms wide / 695 ms phone; data settled 1.9 s; 1,417 words in the first render; phone page 5,712 px; layout shift 0.003 wide / 0.001 phone; phone taps under 44 px: 13 of 47. First sections read: Today's opportunities. Loading line on a phone: "Reading the stored list and the record…" at 695 ms.
3. **Main actions.** Six sub-tabs; Opportunities first; the bet panel opens from any row.
4. **Confusing words, dead ends.** The bet panel on a phone squeezed its reason into a 70 px column (fixed this round). Markets sub-tab 11,756 px on a phone; Opportunities data at 3.9 s.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4.7, consistency 5, phone 4, trust 4. **Top fixes:** (1) Bet panel verdict layout (done this round; re-shoot live) · (2) Markets: 11,274 words; window · (3) Question links 37 px tall (tabs track item 6)

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 1,417 w · 5,712 px · 13/47 small | 5 / 5 / 4 | – |
| Opportunities | Today's opportunities: money that locks in, cross-exchange gaps, big moves, closing near even | 1,348 w · 5,219 px · 13/43 small | 5 / 5 / 3 | 13 small taps |
| Events | Every event on one line: the market's pick, its chance and the day's move; press for the whole card | 2,566 w · 5,338 px · 0/49 small | 5 / 5 / 5 | – |
| Movers and markets | Each exchange's markets one per contract: movers, new, closing, most traded; the likeliest winners | 11,274 w · 11,756 px · 0/72 small | 4 / 5 / 4 | – |
| Mismatches | Where an outside source disagrees with the price (research, untested) | 188 w · 1,242 px · 0/26 small | 5 / 5 / 5 | – |
| Every question | Every open question: search, order, subjects, filters | 1,563 w · 8,249 px · 0/85 small | 5 / 5 / 4 | – |
| Record and proof | Is the market wrong? The proof, the record, the tests and each exchange's status | 10,536 w · 6,545 px · 12/52 small | 4 / 5 / 3 | – |

### Polymarket (part of Bets: "Polymarket") · ?tab=polymarket · overall 4.16

1. **Who and the question.** Someone betting on Polymarket: prices, mismatches, record. (How-to-read: "This page shows Polymarket's event bets, their prices and where prices look off.")
2. **First screen.** first content 1258 ms wide / 795 ms phone; data settled 1.8 s; 1,189 words in the first render; phone page 5,000 px; layout shift 0.003 wide / 0.001 phone; phone taps under 44 px: 12 of 44. First sections read: none captured. Loading line on a phone: "PolymarketEvent bets and their pricesLoading this page…Loading Polymar" at 288 ms.
3. **Main actions.** Same six sub-tabs as Kalshi.
4. **Confusing words, dead ends.** Same as Kalshi; Mismatches 188 words: a thin sub-tab.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4.7, consistency 5, phone 4.1, trust 4. **Top fixes:** (1) As Kalshi · (2) Mismatches: merge into Record (188 words) · (3) Opportunities: data at 3.9 s

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 1,189 w · 5,000 px · 12/44 small | 5 / 5 / 4 | – |
| Opportunities | Today's opportunities: money that locks in, cross-exchange gaps, big moves, closing near even | 1,120 w · 4,507 px · 12/40 small | 5 / 5 / 4 | – |
| Events | Every event on one line: the market's pick, its chance and the day's move; press for the whole card | 2,332 w · 4,733 px · 0/50 small | 5 / 5 / 5 | – |
| Movers and markets | Each exchange's markets one per contract: movers, new, closing, most traded; the likeliest winners | 10,144 w · 10,725 px · 0/74 small | 4 / 5 / 4 | – |
| Mismatches | Where an outside source disagrees with the price (research, untested) | 188 w · 1,242 px · 0/26 small | 5 / 5 / 5 | – |
| Every question | Every open question: search, order, subjects, filters | 1,161 w · 7,328 px · 0/85 small | 5 / 5 / 4 | – |
| Record and proof | Is the market wrong? The proof, the record, the tests and each exchange's status | 10,387 w · 7,737 px · 17/58 small | 4 / 5 / 3 | – |

### Kalshi vs Polymarket (part of Bets: "Both exchanges") · ?tab=bets · overall 3.98

1. **Who and the question.** Someone comparing the same bet on both exchanges. (How-to-read: "This page compares the same bet on Kalshi and Polymarket.")
2. **First screen.** first content 724 ms wide / 697 ms phone; data settled 1.7 s; 1,469 words in the first render; phone page 5,930 px; layout shift 0.002 wide / 0.004 phone; phone taps under 44 px: 15 of 50. First sections read: Today's opportunities. Loading line on a phone: "Reading the stored list and the record…" at 697 ms.
3. **Main actions.** Opportunities first; the 'Is the market wrong? See the proof' and 'How these prices are read' buttons before the sub-tab bar.
4. **Confusing words, dead ends.** Breadcrumb said 'Kalshi vs Polymarket' while the part row said 'Both exchanges' (fixed this round). Markets data settles 5.3 s (slowest load on the site).
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4.3, consistency 5, phone 3.6, trust 4. **Top fixes:** (1) Markets: data under 4 s · (2) Phone: the two buttons side by side · (3) Mismatches: 188 words

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 1,469 w · 5,930 px · 15/50 small | 5 / 5 / 4 | – |
| Opportunities | Today's opportunities: money that locks in, cross-exchange gaps, big moves, closing near even | 1,400 w · 5,436 px · 15/45 small | 5 / 5 / 3 | 15 small taps |
| Events | Every event on one line: the market's pick, its chance and the day's move; press for the whole card | 3,722 w · 8,342 px · 22/71 small | 5 / 5 / 2 | 22 small taps |
| Movers and markets | Each exchange's markets one per contract: movers, new, closing, most traded; the likeliest winners | 10,111 w · 9,631 px · 0/66 small | 2 / 5 / 4 | data 5.3 s |
| Mismatches | Where an outside source disagrees with the price (research, untested) | 188 w · 1,242 px · 0/26 small | 5 / 5 / 5 | – |
| Every question | Every open question: search, order, subjects, filters | 1,504 w · 8,091 px · 0/85 small | 5 / 5 / 4 | – |
| Record and proof | Is the market wrong? The proof, the record, the tests and each exchange's status | 11,607 w · 7,085 px · 11/51 small | 3 / 5 / 3 | data 4.8 s |

### Weather bets · ?tab=weather · overall 4.4

1. **Who and the question.** Someone betting on temperatures: the crowd's range against the site's. (How-to-read: "This page compares temperature bets with weather forecasts.")
2. **First screen.** first content 776 ms wide / 710 ms phone; data settled 1.8 s; 826 words in the first render; phone page 2,699 px; layout shift 0.003 wide / 0.003 phone; phone taps under 44 px: 0 of 31. First sections read: none captured. Loading line on a phone: "Weather betsTemperature bets against forecastsLoading this page…Loadin" at 208 ms.
3. **Main actions.** Stations, Ladders, Record, More sub-tabs.
4. **Confusing words, dead ends.** Crowd pick and Our pick are clearly separated (good); the station paragraph before the picks is long.
5. **States.** bare loading word (names nothing) on weather/more; stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 4, hierarchy 4.8, consistency 4.8, phone 4.4, trust 4. **Top fixes:** (1) Ladders: the picks before the station's method paragraph · (2) Record: 11 small taps · (3) More: bare 'Reading…'

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 826 w · 2,699 px · 0/31 small | 5 / 5 / 5 | – |
| Stations at a glance | One line per station: the next open day, the crowd's favourite range and ours | 727 w · 2,111 px · 0/25 small | 5 / 5 / 5 | – |
| Ladders | Each station's full ladder of ranges with the crowd's odds and ours; today's ladders against readings so far | 4,078 w · 8,244 px · 0/32 small | 5 / 5 / 4 | – |
| Record and tests | How our pick has done, model against market, the forward record, what has been tested | 7,820 w · 8,234 px · 11/59 small | 4 / 5 / 3 | – |
| More weather data | Normals, live readings, hazards, alerts, outlooks, Pacific temperatures and drought | 5,856 w · 2,023 px · 0/27 small | 5 / 4 / 5 | bare 'Loading…' |

### Politics bets · ?tab=politics · overall 4.42

1. **Who and the question.** Someone following election and policy bets. (How-to-read: "This page shows election and policy bets and how their prices moved.")
2. **First screen.** first content 696 ms wide / 798 ms phone; data settled 1.2 s; 877 words in the first render; phone page 5,414 px; layout shift 0.003 wide / 0 phone; phone taps under 44 px: 0 of 33. First sections read: none captured. Loading line on a phone: "Politics betsElection and policy betsLoading this page…Loading Politic" at 296 ms.
3. **Main actions.** Same, Busiest, Questions, Money, Record sub-tabs.
4. **Confusing words, dead ends.** Clear; Busiest 5,408 words.
5. **States.** bare loading word (names nothing) on politics/questions; stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 4, hierarchy 5, consistency 4.8, phone 4.3, trust 4. **Top fixes:** (1) Busiest: cap at 20 rows · (2) Questions: bare 'Reading…' · (3) Record: 12 small taps

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 877 w · 5,414 px · 0/33 small | 5 / 5 / 5 | – |
| On both exchanges | Same names on both venues: what Kalshi and Polymarket pay on the same contests | 795 w · 4,871 px · 0/28 small | 5 / 5 / 5 | – |
| Busiest questions | Kalshi's and Polymarket's busiest political questions over the last 24 hours | 5,408 w · 6,386 px · 10/43 small | 5 / 5 / 3 | – |
| Every question | Every listed question, by race or topic | 1,270 w · 4,995 px · 0/27 small | 5 / 4 / 5 | bare 'Loading…' |
| Big money and Congress | Big money moving on Polymarket politics; on the House floor this week | 885 w · 3,610 px · 5/32 small | 5 / 5 / 4 | – |
| Record and tests | Our picks against the crowd's; what has been tested and how each market looks | 4,003 w · 4,825 px · 12/46 small | 5 / 5 / 4 | – |

### NFL (part of NFL: "Games") · ?tab=nfl · overall 4.12

1. **Who and the question.** Someone following NFL games, lines and the model. (How-to-read: "This page shows NFL games, the betting lines and the site's model.")
2. **First screen.** first content 1384 ms wide / 1404 ms phone; data settled 1.9 s; 625 words in the first render; phone page 3,494 px; layout shift 0.003 wide / 0 phone; phone taps under 44 px: 0 of 52. First sections read: none captured. Loading line on a phone: "Reading this week's matchups…" at 896 ms.
3. **Main actions.** Seven sub-tabs; News 23,559 words and 12,255 px on a phone (over both budgets).
4. **Confusing words, dead ends.** Role news cards up to 984 px tall each on a phone.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4.6, consistency 4.9, phone 4.1, trust 4. **Top fixes:** (1) News: fold each team's role news (8,348 px section) · (2) Standings: 14 small taps (team buttons 26x32) · (3) Week: one line per game on a phone

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 625 w · 3,494 px · 0/52 small | 5 / 5 / 5 | – |
| This week | The week at a glance: every game's favourite and chance, and how far to trust each number | 531 w · 2,778 px · 0/44 small | 5 / 5 / 5 | – |
| Game cards | One card per game: the market's favourite, weather, injuries, the model | 5,101 w · 6,683 px · 8/45 small | 5 / 5 / 3 | – |
| Role and injury news | This week's role news; injury news and who gains | 23,559 w · 12,255 px · 12/103 small | 3 / 4 / 3 | 23,559 words, 12,255 px phone, shift 0.066 |
| Best players | Best back, receiver and tight end in each game, by a described-only projection | 9,266 w · 7,219 px · 0/39 small | 4 / 5 / 4 | – |
| Standings and ratings | Standings and the playoff picture, what moved this week, power ratings | 827 w · 3,619 px · 14/44 small | 5 / 5 / 3 | 14 small taps |
| Model record | The model's record against the betting market | 1,672 w · 1,889 px · 0/36 small | 5 / 5 / 5 | – |
| Fantasy and more data | Daily-fantasy slate, player usage, college football, quarterback ratings | 3,273 w · 4,316 px · 0/37 small | 5 / 5 / 5 | – |

### NFL props (part of NFL: "Player props") · ?tab=props · overall 4.14

1. **Who and the question.** Someone looking at NFL player bets with usage. (How-to-read: "This page shows NFL player bets with each player's recent usage.")
2. **First screen.** first content 823 ms wide / 999 ms phone; data settled 2.5 s; 17,215 words in the first render; phone page 6,769 px; layout shift 0.015 wide / 0 phone; phone taps under 44 px: 0 of 46; empty cells 0.9%. First sections read: How the site's props model has scored. Loading line on a phone: "Loading NFL props this week…" at 1000 ms.
3. **Main actions.** Week, Model sub-tabs; Everything 17,215 words.
4. **Confusing words, dead ends.** Heavy first render; 'usage' and 'model' unexplained.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4, consistency 5, phone 4.7, trust 4. **Top fixes:** (1) Window the week's props · (2) Glossary on 'usage' · (3) Model first line: the record in one sentence

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 17,215 w · 6,769 px · 0/46 small | 3 / 5 / 4 | 17,215 words |
| This week's props | This week's player props: the crowd's pick against the site's, every stat | 12,182 w · 4,262 px · 0/38 small | 4 / 5 / 5 | – |
| How the model scored | How the site's props model has scored | 5,101 w · 3,178 px · 0/34 small | 5 / 5 / 5 | – |

### Other sports · ?tab=sports · overall 4.12

1. **Who and the question.** Someone looking at other sports the exchanges price. (How-to-read: "This page lists other sports games that the exchanges price.")
2. **First screen.** first content 1280 ms wide / 1357 ms phone; data settled 1.8 s; 1,432 words in the first render; phone page 7,310 px; layout shift 0.003 wide / 0 phone; phone taps under 44 px: 28 of 55. First sections read: none captured. Loading line on a phone: "Reading this week's games…" at 854 ms.
3. **Main actions.** NHL, Slate, Fantasy, Record sub-tabs.
4. **Confusing words, dead ends.** NHL 35 of 59 small taps; Slate 13,285 words.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4.8, consistency 5, phone 3.8, trust 4. **Top fixes:** (1) NHL taps 44 px · (2) Slate: window · (3) Record: thin (479 words)

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 1,432 w · 7,310 px · 28/55 small | 5 / 5 / 2 | 28 small taps |
| NHL this week | NHL: this week's games and who the exchanges favour | 1,222 w · 1,858 px · 35/59 small | 5 / 5 / 3 | 35 small taps |
| Every other game | Every other game the exchanges price, next three days | 13,285 w · 5,653 px · 0/101 small | 4 / 5 / 5 | – |
| Fantasy slate | The current daily-fantasy slate: salaries and one site's projections | 1,716 w · 6,908 px · 0/42 small | 5 / 5 / 4 | – |
| Record and sources | How far to trust an exchange favourite: the NHL record; where the figures come from | 479 w · 1,544 px · 0/26 small | 5 / 5 / 5 | – |

## Economy


### Economic calendar (part of Economy: "Calendar") · ?tab=econ · overall 4.48

1. **Who and the question.** Someone tracking coming economic releases, the Fed and money markets. (How-to-read: "This page lists coming economic releases, Fed dates and money-market readings.")
2. **First screen.** first content 810 ms wide / 682 ms phone; data settled 1.3 s; 860 words in the first render; phone page 3,632 px; layout shift 0.003 wide / 0 phone; phone taps under 44 px: 0 of 31. First sections read: none captured. Loading line on a phone: "Economic calendarReleases, the Fed, money markets, banksLoading this p" at 172 ms.
3. **Main actions.** Six sub-tabs; Next releases first.
4. **Confusing words, dead ends.** Breadcrumb read 'Economy › Economy › Economic calendar' (fixed this round); Money 8,965 px on a phone.
5. **States.** bare loading word (names nothing) on econ/money, econ/world; stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 4, hierarchy 5, consistency 4.7, phone 4.7, trust 4. **Top fixes:** (1) Money: fold Banks and Households · (2) Record: 12 small taps · (3) World: bare 'Reading…'

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 860 w · 3,632 px · 0/31 small | 5 / 5 / 5 | – |
| Next releases | The next releases at a glance: when each comes out and what the crowd expects | 791 w · 3,108 px · 0/25 small | 5 / 5 / 5 | – |
| Release cards | One card per release: the crowd's pick and ours, every range | 3,638 w · 5,672 px · 5/36 small | 5 / 5 / 5 | – |
| Calendar | Release calendar: the next 14 days | 1,207 w · 4,363 px · 0/28 small | 5 / 5 / 5 | – |
| Fed, banks and households | Fed and money markets, financial conditions, wages and prices, banks, how households feel | 2,150 w · 8,965 px · 0/38 small | 5 / 4 / 4 | bare 'Loading…' |
| World economy | World economy | 803 w · 2,817 px · 0/25 small | 5 / 4 / 5 | bare 'Loading…' |
| Record and tests | Our picks against the crowd's; what has been tested and how each market looks | 4,409 w · 4,411 px · 12/45 small | 5 / 5 / 4 | – |

### Macro tests (part of Economy: "Macro tests") · ?tab=macro · overall 4.32

1. **Who and the question.** Someone checking tests of rate and inflation rules. (How-to-read: "This page shows tests of rules based on interest rates and inflation.")
2. **First screen.** first content 787 ms wide / 770 ms phone; data settled 1.3 s; 436 words in the first render; phone page 2,922 px; layout shift 0.048 wide / 0 phone; phone taps under 44 px: 0 of 28. First sections read: none captured. Loading line on a phone: "Macro testsRates and inflation states; tested, nothing heldLoading thi" at 267 ms.
3. **Main actions.** Now, Tests, Published, Money, Activity sub-tabs.
4. **Confusing words, dead ends.** Activity shifts 0.097 wide (tabs track); Published 10,273 px on a phone.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 5, consistency 4.8, phone 4.8, trust 4. **Top fixes:** (1) Activity: hold its place · (2) Published: fold older releases · (3) Now: one sentence on what is held (nothing)

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 436 w · 2,922 px · 0/28 small | 5 / 5 / 5 | – |
| States now | Where each indicator is now, and any state that held in both halves | 356 w · 2,392 px · 0/24 small | 5 / 5 / 5 | – |
| Every test | Every state against every market, with every test in figures | 4,252 w · 2,753 px · 0/25 small | 5 / 5 / 5 | – |
| Published figures | Published figures from outside sources: the Fed's next decision, yields, auctions, inflation estimate, jobs, claims, central banks, mortgage, gasoline, energy | 2,511 w · 10,273 px · 4/35 small | 5 / 5 / 4 | – |
| Money markets and stress | Money markets, Treasury cash and auctions; market-wide stress, money funds, world policy rates | 1,162 w · 4,806 px · 0/25 small | 5 / 5 / 5 | – |
| Activity, housing and debt | Weekly activity gauges, Census retail sales and housing, what the national debt costs | 650 w · 3,200 px · 0/24 small | 5 / 4 / 5 | shift 0.097 |

## Yours


### My desk (part of My desk: "Watchlists and pins") · ?tab=desk · overall 4.8

1. **Who and the question.** A returning reader: their watchlists and pinned cards. (How-to-read: "This page holds your watchlists and the cards you pinned.")
2. **First screen.** first content 724 ms wide / 839 ms phone; data settled 1.2 s; 178 words in the first render; phone page 1,291 px; layout shift 0.003 wide / 0 phone; phone taps under 44 px: 1 of 21. First sections read: none captured. Loading line on a phone: "My deskYour watchlists and the cards you pinned from any pageLoading t" at 337 ms.
3. **Main actions.** Add a list or a symbol; pinned cards.
4. **Confusing words, dead ends.** Empty for a first visit (178 words): the empty state should say how to pin.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 4, hierarchy 5, consistency 5, phone 5, trust 5. **Top fixes:** (1) Empty state: one line on how to star and pin · (2) Holdings part reachable from the empty state · (3) Import from Today's starred

### My holdings (part of My desk: "Holdings") · ?tab=holdings · overall 4.8

1. **Who and the question.** Someone who wants to keep what they own beside the site's readings. (How-to-read: "This page lists what you say you own, kept in this browser.")
2. **First screen.** first content 737 ms wide / 744 ms phone; data settled 1.7 s; 609 words in the first render; phone page 1,976 px; layout shift 0.002 wide / 0 phone; phone taps under 44 px: 1 of 22. First sections read: none captured. Loading line on a phone: "My holdingsWhat you own, kept in this browserLoading this page…Loading" at 236 ms.
3. **Main actions.** Add holdings (kept in this browser).
4. **Confusing words, dead ends.** Clear; 609 words.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 4, hierarchy 5, consistency 5, phone 5, trust 5. **Top fixes:** (1) Empty state names that it stays in this browser only · (2) CSV import · (3) Link to the Desk part

### Model portfolio (part of Model lists: "Model portfolio") · ?tab=portfolio · overall 4.16

1. **Who and the question.** Someone checking what the model stock rule holds. (How-to-read: "This page shows what the site's one tested monthly rule holds.")
2. **First screen.** first content 277 ms wide / 289 ms phone; data settled 2.8 s; 5,945 words in the first render; phone page 11,665 px; layout shift 0.023 wide / 0.078 phone; phone taps under 44 px: 9 of 61. First sections read: The model stock portfolio: what the rule holds now. Loading line on a phone: "Loading…" at 802 ms.
3. **Main actions.** Stock, Rules, Scored sub-tabs.
4. **Confusing words, dead ends.** Stock and Everything shift 0.077 on a phone; Everything 11,665 px.
5. **States.** bare loading word (names nothing) on portfolio/all; stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 5, consistency 4.8, phone 4, trust 4. **Top fixes:** (1) Hold the holdings table's place · (2) Everything: fold Scored · (3) Rules: 9 small taps

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 5,945 w · 11,665 px · 9/61 small | 5 / 4 / 3 | bare 'Loading…' |
| Stock portfolio | The model stock portfolio: what the rule holds now, its changes and its record | 5,127 w · 3,495 px · 0/50 small | 5 / 5 / 4 | – |
| What each rule holds | What each of the five fund rules holds now, across nine funds | 703 w · 3,870 px · 9/38 small | 5 / 5 / 4 | – |
| The rules, scored | The five rules, scored month by month | 311 w · 2,251 px · 0/29 small | 5 / 5 / 5 | – |

### $1K challenge (part of Model lists: "$1K challenge") · ?tab=challenge · overall 4.44

1. **Who and the question.** Someone following the pretend $1,000 run on scored rules. (How-to-read: "This page runs a pretend $1,000 on the site's scored rules only.")
2. **First screen.** first content 273 ms wide / 298 ms phone; data settled 1.8 s; 3,402 words in the first render; phone page 5,760 px; layout shift 0.05 wide / 0 phone; phone taps under 44 px: 0 of 36; empty cells 4.2%. First sections read: none captured. Loading line on a phone: "$1K challenge$1,000 run only on scored rulesLoading this page…Loading " at 298 ms.
3. **Main actions.** Account, Days, Long sub-tabs.
4. **Confusing words, dead ends.** Everything shifts 0.05 wide; 'loading…' lowercase on Long.
5. **States.** bare loading word (names nothing) on challenge/long; stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 4, hierarchy 5, consistency 4.2, phone 5, trust 4. **Top fixes:** (1) Hold Everything · (2) One loading word · (3) Account: the running total first

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 3,402 w · 5,760 px · 0/36 small | 5 / 5 / 5 | – |
| The account | What the pretend account holds and what it has done | 2,397 w · 3,863 px · 0/34 small | 5 / 5 / 5 | – |
| Day by day | The account day by day | 582 w · 4,458 px · 0/28 small | 5 / 3 / 5 | 25% empty |
| How long, and the backtest | How long this should take, honestly, and more aggressive versions scored on history | 1,248 w · 2,750 px · 0/30 small | 5 / 4 / 5 | bare 'Loading…' |

## Tests & sources


### What passed a test (part of Proof: "What passed") · ?tab=works · overall 4.24

1. **Who and the question.** Someone asking: what has passed a test, and what does it read today? (How-to-read: "This page lists every idea that passed a test, with today's reading.")
2. **First screen.** first content 353 ms wide / 331 ms phone; data settled 2.4 s; 18,022 words in the first render; phone page 11,566 px; layout shift 0.006 wide / 0 phone; phone taps under 44 px: 1 of 55. First sections read: none captured. Loading line on a phone: "Reading what holds up…" at 835 ms.
3. **Main actions.** Holds, Rule, History, Research sub-tabs; Holds 17,921 words.
4. **Confusing words, dead ends.** The proof page itself is very long (11,566 px on a phone); 'holds up' wording.
5. **States.** bare loading word (names nothing) on works/research; stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4.2, consistency 4.6, phone 4.4, trust 5. **Top fixes:** (1) Holds: one line per test, details in folds · (2) Research: 0.05 shift · (3) First line: how many passed of how many tried

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 18,022 w · 11,566 px · 1/55 small | 3 / 5 / 4 | 18,022 words |
| What it holds now | What actually works after costs, and what the tested rule holds today | 17,921 w · 10,156 px · 1/52 small | 3 / 5 / 4 | 17,921 words |
| The rule | What to hold: broad funds, each only while it is in an uptrend, and its record | 420 w · 1,584 px · 0/31 small | 5 / 5 / 5 | – |
| Market history | Market history: what a century of prices says | 841 w · 3,024 px · 0/30 small | 5 / 5 / 5 | – |
| Research and what failed | Stress test, timing tests, signals that did not pass, common beliefs, factor returns, data behind the models | 5,118 w · 9,265 px · 0/32 small | 5 / 3 / 4 | 6% empty, bare 'Loading…' |

### Tests (part of Proof: "Tests") · ?tab=report · overall 4.44

1. **Who and the question.** Someone checking every registered test and its verdict, and the site's health. (How-to-read: "This page lists every registered test and its verdict.")
2. **First screen.** first content 183 ms wide / 213 ms phone; data settled 1.7 s; 424 words in the first render; phone page 2,158 px; layout shift 0.002 wide / 0 phone; phone taps under 44 px: 0 of 36. First sections read: none captured. Loading line on a phone: "Reading the register of tests…" at 714 ms.
3. **Main actions.** Seven sub-tabs (Register, Edge, Health, Scoreboard, Market, Timing, Other).
4. **Confusing words, dead ends.** Scoreboard 15,438 words, 12.4% empty; Timing 10,935 px on a phone; 'register', 'edge' unexplained.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4.6, consistency 4.8, phone 4.8, trust 5. **Top fixes:** (1) Scoreboard: fold no-record rules · (2) Timing: fold per test · (3) Glossary links on 'register' and 'edge'

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 424 w · 2,158 px · 0/36 small | 5 / 5 / 5 | – |
| Registered tests | Every registered test and its verdict | 344 w · 1,630 px · 0/30 small | 5 / 5 / 5 | – |
| Do we have an edge? | Kalshi and Polymarket: every edge test, including the ones that failed | 3,681 w · 4,077 px · 0/30 small | 5 / 5 / 5 | – |
| Is the data current? | The daily check and the data checks: which feeds are fresh, which are late | 10,540 w · 4,897 px · 0/37 small | 4 / 5 / 5 | – |
| Scoreboard | The forward scoreboard: every rule's live record | 15,438 w · 2,891 px · 0/38 small | 3 / 3 / 5 | 15,438 words, 12% empty |
| Model against market | Model against market: NFL games, weather, economy | 1,328 w · 1,250 px · 0/29 small | 5 / 5 / 5 | – |
| When to buy | When to buy: the registered timing tests (open or close, spread, earnings, entry levels) | 2,549 w · 10,935 px · 0/26 small | 5 / 5 / 4 | – |
| Crowd, props and trend tests | Crowd prices, NFL props, trend tests and how the statistics are read | 1,037 w · 6,773 px · 0/26 small | 5 / 5 / 4 | – |

### Track record (part of Proof: "Track record") · ?tab=record · overall 4.56

1. **Who and the question.** Someone checking every call and how it came out. (How-to-read: "This page shows every call the site wrote down and how it came out.")
2. **First screen.** first content 387 ms wide / 289 ms phone; data settled 2.9 s; 6,656 words in the first render; phone page 11,714 px; layout shift 0.003 wide / 0 phone; phone taps under 44 px: 0 of 46; empty cells 4.3%. First sections read: none captured. Loading line on a phone: "Reading how the calls are doing…" at 1293 ms.
3. **Main actions.** Calls, Events, Marks, Collector sub-tabs.
4. **Confusing words, dead ends.** Calls 11,411 px on a phone; Events 12.2% empty.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 4, hierarchy 4.6, consistency 4.6, phone 4.6, trust 5. **Top fixes:** (1) Calls: window · (2) Events: say why a row is empty · (3) Collector: one-line status first

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 6,656 w · 11,714 px · 0/46 small | 4 / 5 / 4 | – |
| Calls graded | Entry levels, exit levels, NFL top picks and games: every call and how it came out | 6,609 w · 11,411 px · 0/42 small | 4 / 5 / 4 | – |
| Event contracts | Event contracts: the crowd's price against what happened | 1,207 w · 3,932 px · 0/31 small | 5 / 3 / 5 | 12% empty |
| Price marks | Stored price marks | 654 w · 1,438 px · 0/31 small | 5 / 5 / 5 | – |
| Collector | Every collector run: when, how long, the result and its note | 3,447 w · 1,846 px · 0/32 small | 5 / 5 / 5 | – |

### How the model works (part of Proof: "How the model works") · ?tab=model · overall 4.32

1. **Who and the question.** Someone asking how the models are built and scored. (How-to-read: "This page explains how the site's models are built and scored.")
2. **First screen.** first content 243 ms wide / 157 ms phone; data settled 1.8 s; 3,187 words in the first render; phone page 5,351 px; layout shift 0.116 wide / 0 phone; phone taps under 44 px: 0 of 68. First sections read: none captured. Loading line on a phone: "How the model worksHow the model is built, scorecards, accuracyLoading" at 157 ms.
3. **Main actions.** Eight sub-tabs; Scorecard first.
4. **Confusing words, dead ends.** Scorecard 0.135 wide shift, All 0.116, Cards 0.095 (tabs43 fixed; not yet live); Data and Tests ~20,000 words.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4.6, consistency 4.4, phone 4.6, trust 5. **Top fixes:** (1) Confirm tabs43's shifts live · (2) Data: window (20,331 words) · (3) Tests: link to the register instead of repeating it (19,135 words)

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 3,187 w · 5,351 px · 0/68 small | 5 / 4 / 5 | shift 0.116 |
| Scorecard | The model scorecard and the register's headline counts | 3,114 w · 4,614 px · 0/54 small | 5 / 4 / 5 | shift 0.135 |
| How it's made | How a prediction is made, step by step, and the four confidence levels | 2,479 w · 1,339 px · 0/29 small | 5 / 5 / 5 | – |
| Model cards | One card per model: what it predicts, on what, and how it scored | 3,454 w · 6,259 px · 0/27 small | 5 / 4 / 4 | shift 0.095 |
| Accuracy | How accurate the price has been; our weekly mortgage and gas models against the crowd | 3,010 w · 3,170 px · 0/33 small | 5 / 3 / 5 | 25% empty |
| Every test | What has passed, and what has not: every registered test | 19,135 w · 4,167 px · 0/48 small | 3 / 5 / 4 | 19,135 words |
| Sources' record | Every source's track record | 2,812 w · 5,659 px · 0/32 small | 5 / 5 / 4 | – |
| Paper record | The forward paper record | 2,320 w · 2,084 px · 0/29 small | 5 / 5 / 4 | – |
| Data | What is being collected and what is missing | 20,331 w · 3,293 px · 0/33 small | 3 / 5 / 5 | 20,331 words |

### Sources · ?tab=sources · overall 4.32

1. **Who and the question.** Someone asking where a figure comes from and whether its source is answering. (How-to-read: "This page lists where every figure on the site comes from.")
2. **First screen.** first content 881 ms wide / 836 ms phone; data settled 1.4 s; 2,273 words in the first render; phone page 3,816 px; layout shift 0.003 wide / 0 phone; phone taps under 44 px: 0 of 36. First sections read: What the site covers. Loading line on a phone: "SourcesWhere each figure comes fromLoading this page…Loading Sources…" at 327 ms.
3. **Main actions.** Eight sub-tabs; Status 15,952 words and 11,693 px on a phone.
4. **Confusing words, dead ends.** Phone shot: 'How to read this page' wrapped to two lines (fixed this round); msx 50 small taps.
5. **States.** bare loading word (names nothing) on sources/use, sources/marketstack; stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 3, hierarchy 4.4, consistency 4.8, phone 4.4, trust 5. **Top fixes:** (1) Status: fold fresh stores · (2) msx: taps (tabs43 fixed; confirm) · (3) Research: 10,531 px on a phone

| Sub-tab | The question it answers | Measures (live) | H / C / P | Flag |
|---|---|---|---|---|
| Everything | The whole page | 2,273 w · 3,816 px · 0/36 small | 5 / 5 / 5 | – |
| Coverage and watch | What the site covers, which sources are answering now, and the live feeds | 2,168 w · 3,118 px · 0/28 small | 5 / 5 / 5 | – |
| Data status | Whether each stored dataset is fresh, complete and sane; the site's checks on itself; every request budget | 15,952 w · 11,693 px · 0/40 small | 3 / 5 / 4 | 15,952 words |
| Data use and quality | Each provider's terms and how its data is used; data quality checks; options data quality | 12,136 w · 3,701 px · 0/30 small | 3 / 4 / 5 | bare 'Loading…' |
| Every source | Every source by area, with a filter | 9,100 w · 2,857 px · 0/52 small | 4 / 5 / 5 | – |
| Marketstack | Every Marketstack endpoint: its last read, the rows stored and where each is shown | 655 w · 5,112 px · 0/26 small | 5 / 4 / 4 | bare 'Loading…' |
| Marketstack explorer | Every stored Marketstack figure: search all tickers, each listing's whole history, exchanges, indexes, bonds, commodities, funds, coverage, CSV | 961 w · 5,389 px · 50/90 small | 5 / 5 / 3 | 50 small taps |
| Not used yet | Free sources not used yet | 347 w · 1,619 px · 0/26 small | 5 / 5 / 5 | – |
| Research | What the models learned: the winners and losers model's held-out tests, what passed and what did not, and its live record | 4,276 w · 10,531 px · 0/27 small | 5 / 5 / 4 | – |

### Glossary · ?tab=glossary · overall 4.8

1. **Who and the question.** A novice meeting a special word. (How-to-read: "This page explains every special word the site uses, in plain language.")
2. **First screen.** first content 851 ms wide / 695 ms phone; data settled 1.9 s; 3,092 words in the first render; phone page 7,169 px; layout shift 0.003 wide / 0 phone; phone taps under 44 px: 1 of 37. First sections read: The basics. Loading line on a phone: "GlossaryEvery special word on the site, in plain languageLoading this " at 191 ms.
3. **Main actions.** Search or scroll; a term links from any page.
4. **Confusing words, dead ends.** Clear.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 5, hierarchy 5, consistency 5, phone 4, trust 5. **Top fixes:** (1) Letter index on a phone · (2) Link each term back to the pages that use it · (3) Search box sticky on a phone

### Changelog · ?tab=changelog · overall 4.8

1. **Who and the question.** A returning reader: what changed, by day. (How-to-read: "This page lists what changed on the site, day by day.")
2. **First screen.** first content 1172 ms wide / 1260 ms phone; data settled 1.7 s; 2,484 words in the first render; phone page 3,609 px; layout shift 0.003 wide / 0 phone; phone taps under 44 px: 3 of 42. First sections read: none captured. Loading line on a phone: "Loading Changelog…" at 754 ms.
3. **Main actions.** Scroll by day.
4. **Confusing words, dead ends.** Clear; long lines.
5. **States.** stale bar: none shown in the check; error boundary: none; paused/held: shown only where a card is held (not seen in this run).
6. **Scores.** clarity 4, hierarchy 5, consistency 5, phone 5, trust 5. **Top fixes:** (1) Kind badges (feature, fix, data, model) in one style · (2) Collapse older weeks · (3) Link each line to its page
