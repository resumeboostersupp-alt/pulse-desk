# nav2 audit: every tab, how tall it is and how far its parts are (2026-12-08/09)

Owner, 2026-12-08 late night: “We need to make all tabs easier to navigate - have to scroll too much. Upgrade the ui/ux in each tab.”

## Method

- **Before**: one crawl of the live site (https://pulse-desk-kappa-two.vercel.app, build of bac6db5), one page at a time, headless Chrome (Playwright), at 1440x900 (dark) and 390x844 (light, phone emulation). Each page was left 9 s and then until its height stopped changing. Script: `scratchpad/nav2/audit.mjs`.
- **Height in screens** = `document.scrollHeight / innerHeight`. **Sections** = visible `h2` in the page. **Scroll distance** = the heading's top divided by the screen height. **Above the fold** = headings whose bottom is inside the first screen.
- **After**: the same script on the patched build (`vite dev`), with every one of the page's own read requests (`/_serverFn/*`, `/api/*`) answered by the live site, so the new layout is measured on the same data as the old one (`scratchpad/nav2/liveproxy.mjs`: the dev build's function id is {file, export}; the live build's is its sha-256). The after figures are for each tab's **default sub-tab**. First-figure timings on a dev build mean nothing and are not claimed.
- **Clicks to reach**: before, a part is “in view” (top screen), one click away where the old “On this page” row listed it (computer only; the phone had a dropdown, two taps), else a scroll. After, the default sub-tab is 0 clicks and any other sub-tab is 1 click (or one key: 1 to 9).
- Targets from the brief: the main answer in view without scrolling; every section one click from the top; no tab over about 3 screens at 1440 by default; no tab over about 6 screens on a phone by default.

## Every tab, tallest first (before → after, default sub-tab)

| # | Tab | Sections before | 1440: before | 1440: after | 390: before | 390: after | Sub-tabs now | Default sub-tab |
|---|---|---|---|---|---|---|---|---|
| 1 | Under $10 (`cheap`) | 6 | 106.6 | 4.2 | 212.3 | 9.1 | 8 | Growing revenue |
| 2 | How the model works (`model`) | 9 | 38.6 | 3.2 | 82.5 | 4.6 | 8 | Scorecard |
| 3 | Commodities (`commodities`) | 2 | 34.9 | 2.7 | 77 | 3.8 | 8 | Overview |
| 4 | NFL (`nfl`) | 43 | 34.8 | 2 | 81.7 | 2.8 | 7 | This week |
| 5 | Polymarket (`polymarket`) | 12 | 27.1 | 2.2 | 68.3 | 4.9 | 6 | Opportunities |
| 6 | Chart patterns (`setups`) | 6 | 26.4 | 1.7 | 57.9 | 2.9 | 4 | Where the patterns stand |
| 7 | Kalshi vs Polymarket (`bets`) | 11 | 26.1 | 2.5 | 69.7 | 5.9 | 6 | Opportunities |
| 8 | Kalshi (`kalshi`) | 11 | 25.7 | 2.1 | 69.7 | 4.6 | 6 | Opportunities |
| 9 | Screener (`screener`) | 13 | 25.3 | 2.4 | 65.4 | 4 | 7 | Screen everything |
| 10 | Track record (`record`) | 8 | 20.7 | 2.5 | 57 | 4.4 | 5 | Calls graded |
| 11 | Tests (`report`) | 4 | 19.2 | 1 | 39.9 | 1.7 | 6 | Registered tests |
| 12 | Politics bets (`politics`) | 7 | 17.4 | 1.3 | 43.4 | 2.1 | 5 | On both exchanges |
| 13 | Buying windows (`windows`) | 1 | 17.4 | 4.7 | 42.3 | 6.3 | 3 | Open windows |
| 14 | Economic calendar (`econ`) | 18 | 17.1 | 1.7 | 44.8 | 3.4 | 6 | Next releases |
| 15 | Futures prices (`futures`) | 8 | 14.5 | 2 | 29.7 | 11 | 4 | Prices |
| 16 | News (`events`) | 6 | 14.3 | 4.6 | 28.2 | 11.1 | 4 | News stream |
| 17 | Other sports (`sports`) | 4 | 13.5 | 4 | 23.1 | 7.8 | 4 | NHL this week |
| 18 | Weather bets (`weather`) | 16 | 13.1 | 1.3 | 39.4 | 2.2 | 4 | Stations at a glance |
| 19 | Live movers (`live`) | 14 | 11.9 | 6.3 | 21.8 | 11.4 | 4 | Right now |
| 20 | Today's board (`board`) | 10 | 11.8 | 1 | 23.1 | 1 | 3 | Signals today |
| 21 | Macro tests (`macro`) | 8 | 10.5 | 1.4 | 22.2 | 2.5 | 5 | States now |
| 22 | Model picks score (`picks`) | 3 | 9.7 | 1.8 | 31.2 | 3.5 | 3 | The lists |
| 23 | Options flow & chains (`options`) | 9 | 9.1 | 2.1 | 16 | 2.5 | 5 | Unusual and big trades |
| 24 | Currencies (`fx`) | 7 | 8.8 | 2 | 28.9 | 17 | 3 | Prices |
| 25 | What passed a test (`works`) | 15 | 7 | 3 | 17.8 | 6.6 | 4 | What it holds now |
| 26 | Changelog (`changelog`) | 2 | 6.9 | 2 (not split) | 19.8 | 4.1 (not split) | – | – |
| 27 | Today (`today`) | 22 | 6.6 | 2.4 | 14.1 | 4.7 | 5 | Start here |
| 28 | Explosive stocks & assets (`exploder`) | 11 | 6.5 | 1 | 7.7 | 1.6 | 7 | Most likely to move |
| 29 | Swing setups (`swing`) | 7 | 6.1 | 1.4 | 9.9 | 2.8 | 5 | Ranking |
| 30 | Model portfolio (`portfolio`) | 3 | 6.1 | 6.2 (not split) | 13.9 | 13.9 (not split) | – | – |
| 31 | Politicians' trades (`congress`) | 1 | 5.7 | 6.1 (not split) | 12.4 | 12.4 (not split) | – | – |
| 32 | Crypto prices (`crypto`) | 10 | 5.4 | 2 | 19.2 | 13.2 | 5 | Prices |
| 33 | Stock prices (`equity`) | 7 | 5.2 | 2 | 7.8 | 2.9 | 4 | Prices |
| 34 | Market page (`markets`) | 4 | 4.9 | 5 (not split) | 10.8 | 10.9 (not split) | – | – |
| 35 | Top-ranked stocks (monthly) (`plays`) | 12 | 4.8 | 3.9 | 8.2 | 6.4 | 3 | This month's list |
| 36 | Strategic materials (`strategic`) | 0 | 4.3 | 4.3 (not split) | 10.4 | 10.4 (not split) | – | – |
| 37 | NFL props (`props`) | 1 | 3.8 | 3.9 (not split) | 6.7 | 7.1 (not split) | – | – |
| 38 | What to buy and bet on (`buy`) | 7 | 3.8 | 1.8 | 7.2 | 2.9 | 4 | Bets |
| 39 | Volume spikes (`spikes`) | 4 | 3.4 | 3.4 (not split) | 7.2 | 7.2 (not split) | – | – |
| 40 | Sources (`sources`) | 3 | 3.4 | 4.6 (not split) | 7.8 | 7.6 (not split) | – | – |
| 41 | Crypto developer activity (`cryptodev`) | 2 | 3.3 | 3.3 (not split) | 11.8 | 11.8 (not split) | – | – |
| 42 | $1K challenge (`challenge`) | 5 | 2.7 | 2.8 (not split) | 5.1 | 5.1 (not split) | – | – |
| 43 | My holdings (`holdings`) | 1 | 1.1 | 1.1 (not split) | 2 | 2 (not split) | – | – |
| 44 | My desk (`desk`) | 2 | 1 | 1 (not split) | 1.2 | 1.2 (not split) | – | – |

Tabs over about 3 screens at 1440: **40 before, 13 after** (cheap, windows, events, sports, live, portfolio, congress, markets, plays, strategic, props, spikes, sources). Tabs over about 6 screens on a phone: **41 before, 16 after** (cheap, futures, events, sports, live, fx, works, portfolio, congress, crypto, markets, strategic, props, spikes, sources, cryptodev).
All tabs added together: 646 screens before and 122 after at 1440; 1477 before and 265 after on a phone.

## Per tab: what is above the fold, the five most wanted parts and how far each is

### Under $10 (`cheap`): 106.6 screens → 4.2 · phone 212.3 → 9.1
- Before: 6 sections, 172 tables, 154 closed folds; “On this page” row: yes. Above the fold: Under $10; Under $10: is the business growing?.
- Tallest blocks (screens): Growing revenue (49.7); Short squeeze watch (18.2); Strongest 20-session run (13.7).
- Repeated text: 104× “Figures for the quarter to 2026-09-30, 69 days old. Next report expect…”; 81× “Forced or price-insensitive buying into thin supply: shorts who may ha…”; 73× “○A listing notice in the last 14 days: none in a year [C]Not tested he…”.
- Sub-tabs now: **Growing revenue** · Early revenue · With good news · Price flags · Most likely to move · What's pushing them · Squeeze watch · More readings and trials · Everything.

| Most wanted | Before | After |
|---|---|---|
| Growing-revenue list | in view | 0 clicks (open sub-tab) |
| Price flags (which tend to jump) | 76.9 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |
| What's pushing them | 101.3 screens down (1 click on the “On this page” row) | 1 click (sub-tab 6) |
| Squeeze watch | 102.1 screens down (1 click on the “On this page” row) | 1 click (sub-tab 7) |
| Drug trials finishing soon | 102.9 screens down (1 click on the “On this page” row) | 1 click (sub-tab 8) |

### How the model works (`model`): 38.6 screens → 3.2 · phone 82.5 → 4.6
- Before: 9 sections, 4 tables, 279 closed folds; “On this page” row: yes. Above the fold: What this site predicts, and how good it is; How a prediction is made.
- Tallest blocks (screens): What has passed, and what has not (26.4); Every source's track record (3.4); Model cards (2.3).
- Repeated text: 69× “A forward record: it fills over time and decides nothing until its cou…”; 33× “Written down, with its pass rule, before any data was read; it has not…”; 24× “Its pass rule was met for some parts (asset classes, horizons or candi…”.
- Sub-tabs now: **Scorecard** · How it's made · Model cards · Accuracy · Every test · Sources' record · Paper record · Data · Everything.

| Most wanted | Before | After |
|---|---|---|
| Scorecard | 1.2 screens down (1 click on the “On this page” row) | 0 clicks (open sub-tab) |
| How a prediction is made | 0.9 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Every test | 7.0 screens down (1 click on the “On this page” row) | 1 click (sub-tab 5) |
| Sources' record | 33.4 screens down (1 click on the “On this page” row) | 1 click (sub-tab 6) |
| Paper record | 36.8 screens down (1 click on the “On this page” row) | 1 click (sub-tab 7) |

### Commodities (`commodities`): 34.9 screens → 2.7 · phone 77 → 3.8
- Before: 2 sections, 21 tables, 12 closed folds; “On this page” row: no. Above the fold: Futures, currencies, indexes: most likely to move big; Commodities; Supply-shock watch.
- Tallest blocks (screens): Supply-shock watch (34.4); Supply-shock watch (7.8); Grains & oilseeds (4.9).
- Repeated text: 30× “Average change in each calendar month over the years of free history (…”; 10× “Niño 3.4 sea-surface anomaly: +3.5 °CEl Niño sideNOAA CPC, Dec 2, 2026…”; 8× “Lower 48 in drought (D1 or worse): 37.8%−6.1 pts over four weeks (whol…”.
- Sub-tabs now: **Overview** · By commodity · Supply-shock watch · Weather and crops · Shipping chokepoints · World prices · Most likely to move · Method and sources · Everything.

| Most wanted | Before | After |
|---|---|---|
| Overview table | in view | 0 clicks (open sub-tab) |
| One commodity's card | not a heading on the old page (inside a card) | 1 click (sub-tab 2) |
| Supply-shock watch | not a heading on the old page (inside a card) | 1 click (sub-tab 3) |
| Shipping chokepoints | 32.7 screens down (no jump row: scroll) | 1 click (sub-tab 5) |
| Crop condition and weather | 34.6 screens down (no jump row: scroll) | 1 click (sub-tab 4) |

### NFL (`nfl`): 34.8 screens → 2 · phone 81.7 → 2.8
- Before: 43 sections, 104 tables, 80 closed folds; “On this page” row: yes. Above the fold: NFL matchups · 2026 week 14; Week 14 at a glance.
- Tallest blocks (screens): How much each player was used (2.3); This week's role news (2.3); Quarterback efficiency (ESPN Total QBR) (2.3).
- Repeated text: 30× “Injury list from the NFL's official report (via nflverse); players on …”; 15× “Dashed chips: Untested — shown as context, not used in any score.…”; 15× “Our own picks in this game are the players below: the likeliest best b…”.
- Sub-tabs now: **This week** · Game cards · Role and injury news · Best players · Standings and ratings · Model record · Fantasy and more data · Everything.

| Most wanted | Before | After |
|---|---|---|
| Week at a glance | in view | 0 clicks (open sub-tab) |
| A game's card | 6.2 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Injury news | 3.8 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| Standings | 14.7 screens down (1 click on the “On this page” row) | 1 click (sub-tab 5) |
| The model's record | 17.4 screens down (1 click on the “On this page” row) | 1 click (sub-tab 6) |

### Polymarket (`polymarket`): 27.1 screens → 2.2 · phone 68.3 → 4.9
- Before: 12 sections, 68 tables, 65 closed folds; “On this page” row: yes. Above the fold: 10,465 open questions on Polymarket; Today's opportunities.
- Tallest blocks (screens): Every event, one card each (8.0); The likeliest winners by the price, clos (6.2); The likeliest winners by the price, clos (6.2).
- Repeated text: 12× “No pick: none of our tests beat the market on this kind of question; t…”; 12× “Volume and open-interest changes show once the site has an earlier dai…”; 11× “No reliable coverage of this event found in the last 14 days.…”.
- Sub-tabs now: **Opportunities** · Events · Movers and markets · Mismatches · Every question · Record and proof · Everything.

| Most wanted | Before | After |
|---|---|---|
| Today's opportunities | in view | 0 clicks (open sub-tab) |
| An event's market pick | 2.0 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Movers and markets now | 10.3 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| Every open question (search) | 20.7 screens down (1 click on the “On this page” row) | 1 click (sub-tab 5) |
| Is the market wrong? (record) | 24.8 screens down (1 click on the “On this page” row) | 1 click (sub-tab 6) |

### Chart patterns (`setups`): 26.4 screens → 1.7 · phone 57.9 → 2.9
- Before: 6 sections, 8 tables, 10 closed folds; “On this page” row: yes. Above the fold: Chart patterns; Nothing here is a large bet.; No stock rule beat its base rate..
- Tallest blocks (screens): Trend break (61) (21.4); Stand aside (27) (21.4); Revenue jumped, price did not (2.1).
- Repeated text: 23× “The trend, the pullback, and momentum do not line up. Read at the clos…”; 4× “This is a breakout, a relative-strength lead, or a washout bounce. Non…”; 2× “Price is back at a rising 20-day with RSI in the middle of its range. …”.
- Sub-tabs now: **Where the patterns stand** · Trend breaks and stand-asides · Revenue jumped, price did not · Tests · Everything.

| Most wanted | Before | After |
|---|---|---|
| Where the patterns stand | in view | 0 clicks (open sub-tab) |
| Trend breaks | 1.6 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Stand-asides | 1.6 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Revenue jumped, price did not | 23.3 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |

### Kalshi vs Polymarket (`bets`): 26.1 screens → 2.5 · phone 69.7 → 5.9
- Before: 11 sections, 70 tables, 65 closed folds; “On this page” row: yes. Above the fold: 72,422 open questions across Kalshi and Polymarket; Today's opportunities.
- Tallest blocks (screens): Every event, one card each (8.0); The likeliest winners by the price, clos (4.6); The likeliest winners by the price, clos (4.6).
- Repeated text: 12× “No pick: none of our tests beat the market on this kind of question; t…”; 10× “No reliable coverage of this event found in the last 14 days.…”; 8× “Both quiet: no matched coverage and a flat price. Set side by side for…”.
- Sub-tabs now: **Opportunities** · Events · Movers and markets · Mismatches · Every question · Record and proof · Everything.

| Most wanted | Before | After |
|---|---|---|
| Today's opportunities | in view | 0 clicks (open sub-tab) |
| An event's market pick | 2.3 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Mismatches | 10.4 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |
| Every open question (search) | 19.3 screens down (1 click on the “On this page” row) | 1 click (sub-tab 5) |
| Is the market wrong? (record) | 25.0 screens down (1 click on the “On this page” row) | 1 click (sub-tab 6) |

### Kalshi (`kalshi`): 25.7 screens → 2.1 · phone 69.7 → 4.6
- Before: 11 sections, 68 tables, 64 closed folds; “On this page” row: yes. Above the fold: 61,957 open questions on Kalshi; Today's opportunities.
- Tallest blocks (screens): Every event, one card each (7.6); Every open question (5.0); Kalshi markets now (4.4).
- Repeated text: 12× “No pick: none of our tests beat the market on this kind of question; t…”; 10× “No reliable coverage of this event found in the last 14 days.…”; 6× “After costs: Written down in advance; not yet run. (read from its regi…”.
- Sub-tabs now: **Opportunities** · Events · Movers and markets · Mismatches · Every question · Record and proof · Everything.

| Most wanted | Before | After |
|---|---|---|
| Today's opportunities | in view | 0 clicks (open sub-tab) |
| An event's market pick | 2.0 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Movers and markets now | 9.8 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| Every open question (search) | 18.5 screens down (1 click on the “On this page” row) | 1 click (sub-tab 5) |
| Is the market wrong? (record) | 24.6 screens down (1 click on the “On this page” row) | 1 click (sub-tab 6) |

### Screener (`screener`): 25.3 screens → 2.4 · phone 65.4 → 4
- Before: 13 sections, 9 tables, 29 closed folds; “On this page” row: yes. Above the fold: Breakout watchlist.
- Tallest blocks (screens): Trading halts (9.1); Analysts' forecasts and insiders' trades (6.4); Shares sold short (2.5).
- Repeated text: 2× “After costs: Its registered test was void (its placebo reached the voi…”; 2× “APPApplovin CorporationTechnology · Computer Software: Programming Dat…”; 2× “CMCSAComcast CorporationTelecommunications · Cable & Other Pay Televis…”.
- Sub-tabs now: **Screen everything** · Unusual moves · Breakout watchlist · Before the open and halts · Shares sold short · Analysts and insiders · Scan history · Everything.

| Most wanted | Before | After |
|---|---|---|
| Screen everything | 2.0 screens down (1 click on the “On this page” row) | 0 clicks (open sub-tab) |
| Unusual moves | 3.6 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Trading halts | 4.8 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |
| Shares sold short | 16.0 screens down (1 click on the “On this page” row) | 1 click (sub-tab 5) |
| Analysts and insiders | 18.5 screens down (1 click on the “On this page” row) | 1 click (sub-tab 6) |

### Track record (`record`): 20.7 screens → 2.5 · phone 57 → 4.4
- Before: 8 sections, 12 tables, 6 closed folds; “On this page” row: yes. Above the fold: 14,880 estimates graded, 14,687 waiting on their outcome; Do we have an edge? — every test, including the ones that failed.
- Tallest blocks (screens): Collector (9.7); Do we have an edge? — every test, includ (6.8); Event contracts: the crowd's price again (1.5).
- Sub-tabs now: **Calls graded** · Do we have an edge? · Event contracts · Price marks · Collector · Everything.

| Most wanted | Before | After |
|---|---|---|
| Calls graded (entry levels) | 7.5 screens down (1 click on the “On this page” row) | 0 clicks (open sub-tab) |
| Do we have an edge? | in view | 1 click (sub-tab 2) |
| Event contracts | 9.0 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| Price marks | 10.7 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |
| Collector | 10.9 screens down (1 click on the “On this page” row) | 1 click (sub-tab 5) |

### Tests (`report`): 19.2 screens → 1 · phone 39.9 → 1.7
- Before: 4 sections, 15 tables, 5 closed folds; “On this page” row: yes. Above the fold: What each method did on past data.
- Tallest blocks (screens): Scoreboard (6.9); All at once, or a bit at a time? (1.8); Price levels: an earlier check, not regi (1.3).
- Repeated text: 2× “red: The source watch has 1 alarm: AAA gas prices has refused requests…”; 2× “amber: 95 in 100 runs took 231 s or less (the whole nudge may take 270…”; 2× “amber: entries: stopped short in 15 runs in the last day, the latest r…”.
- Sub-tabs now: **Registered tests** · Is the data current? · Scoreboard · Model against market · When to buy · Crowd, props and trend tests · Everything.

| Most wanted | Before | After |
|---|---|---|
| Registered tests and verdicts | in view | 0 clicks (open sub-tab) |
| Is the data current? | 3.1 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Scoreboard | 3.6 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| Model against market | 10.6 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |
| When to buy tests | 10.9 screens down (1 click on the “On this page” row) | 1 click (sub-tab 5) |

### Politics bets (`politics`): 17.4 screens → 1.3 · phone 43.4 → 2.1
- Before: 7 sections, 5 tables, 23 closed folds; “On this page” row: yes. Above the fold: What two markets are paying on the same contests; Same names on both venues.
- Tallest blocks (screens): Every listed question, by race or topic (2.3); Democratic Presidential Nominee 2028 (1.3); Prime Minister of Israel after the next  (1.2).
- Repeated text: 4× “The outside source and the crowd favour the same outcome. The source h…”; 4× “"Source" is the chance PredictIt (US prediction market) gives that nam…”.
- Sub-tabs now: **On both exchanges** · Busiest questions · Every question · Big money and Congress · Record and tests · Everything.

| Most wanted | Before | After |
|---|---|---|
| Same names on both venues | in view | 0 clicks (open sub-tab) |
| Busiest questions | 1.2 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Every listed question | 11.8 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| Big money on Polymarket | 14.1 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |
| What has been tested | 16.1 screens down (1 click on the “On this page” row) | 1 click (sub-tab 5) |

### Buying windows (`windows`): 17.4 screens → 4.7 · phone 42.3 → 6.3
- Before: 1 sections, 5 tables, 145 closed folds; “On this page” row: no. Above the fold: Buying windows: will the price go up or down?.
- Tallest blocks (screens): AQSTAquestive Therapeutics Inc.Stock · H (1.9); BHRBraemar Hotels & Resorts Inc.Stock ·  (1.9); JLHLJulong Holding Limited Class AStock  (1.5).
- Repeated text: 48× “11% fell 30% too, and the typical (median) flag returned −0.6%. Histor…”; 26× “Usual for this kind: Any stock from $1 to under $10: about 11%–13% jum…”; 26× “Costs: Its pass was about how often a 30% jump came within 20 sessions…”.
- Sub-tabs now: **Open windows** · Has this worked? · Inputs and method · Everything.

| Most wanted | Before | After |
|---|---|---|
| Open windows | in view | 0 clicks (open sub-tab) |
| Has this worked so far? | 16.4 screens down (no jump row: scroll) | 1 click (sub-tab 2) |
| Every input and its test | in view | 1 click (sub-tab 3) |

### Economic calendar (`econ`): 17.1 screens → 1.7 · phone 44.8 → 3.4
- Before: 18 sections, 21 tables, 19 closed folds; “On this page” row: yes. Above the fold: What is coming out, when, and what the crowd expects; Next releases at a glance.
- Tallest blocks (screens): Release calendar: the next 14 days (2.3); Fed and money markets (1.9); World economy (1.5).
- Repeated text: 4× “No outside source states a chance for this release right now, so we ha…”; 3× “Next Consumer Price Index releaseFRED (BLS release dates) · figure fro…”; 3× “Next Consumer Price Index release. 8:30 a.m. Eastern is BLS's standing…”.
- Sub-tabs now: **Next releases** · Release cards · Calendar · Fed, banks and households · World economy · Record and tests · Everything.

| Most wanted | Before | After |
|---|---|---|
| Next releases at a glance | in view | 0 clicks (open sub-tab) |
| A release's card | 1.6 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Release calendar | 13.5 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| Fed and money markets | 8.0 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |
| What has been tested | 15.8 screens down (1 click on the “On this page” row) | 1 click (sub-tab 6) |

### Futures prices (`futures`): 14.5 screens → 2 · phone 29.7 → 11
- Before: 8 sections, 8 tables, 6 closed folds; “On this page” row: yes. Above the fold: Futures at a glance; Futures; Price alerts; Futures · 134.
- Tallest blocks (screens): Sessions, curves and positioning (7.6); Futures in context (3.1); Price alerts (1.4).
- Repeated text: 2× “After costs: Written down in advance; not yet run. (read from its regi…”.
- Sub-tabs now: **Prices** · Big movers · Context and the economy · Crops and positioning · Everything.

| Most wanted | Before | After |
|---|---|---|
| Live prices | 0.9 screens down (1 click on the “On this page” row) | 0 clicks (open sub-tab) |
| Futures in context | 2.1 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| Sessions, curves, positioning | 5.3 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| Fund positions | 12.9 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |
| Crop condition | 14.3 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |

### News (`events`): 14.3 screens → 4.6 · phone 28.2 → 11.1
- Before: 6 sections, 8 tables, 2 closed folds; “On this page” row: yes. Above the fold: News; News stream: press releases, regulators, markets and crypto; Press releases and filings (396); News and commentary (104).
- Tallest blocks (screens): News from every reader the site has (5.7); News stream: press releases, regulators, (4.1); Health: drug approvals, recalls and wast (1.5).
- Sub-tabs now: **News stream** · By company · Every reader · AI, health and films · Everything.

| Most wanted | Before | After |
|---|---|---|
| News stream | in view | 0 clicks (open sub-tab) |
| Headlines by company | 4.3 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Every reader | 5.3 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| AI models | 11.0 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |
| Health | 12.1 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |

### Other sports (`sports`): 13.5 screens → 4 · phone 23.1 → 7.8
- Before: 4 sections, 3 tables, 108 closed folds; “On this page” row: yes. Above the fold: Who is favoured in each game, and how far to trust it; NHL: this week's games and who the exchanges favour.
- Tallest blocks (screens): Every other game the exchanges price, ne (6.3); NHL: this week's games and who the excha (3.4); The current daily-fantasy slate: salarie (2.8).
- Repeated text: 31× “Kalshi price stale: last read 3 hours ago · too few graded games at th…”; 6× “–eSoccer: Montpellier (Trinity) vs Olympique de Marseille (Gigi)…”; 3× “Kalshi price read 9 min ago · too few graded games at this price yet t…”.
- Sub-tabs now: **NHL this week** · Every other game · Fantasy slate · Record and sources · Everything.

| Most wanted | Before | After |
|---|---|---|
| NHL this week | in view | 0 clicks (open sub-tab) |
| Every other game | 4.2 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| How far to trust a favourite | 4.0 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |
| Fantasy slate | 10.5 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |

### Weather bets (`weather`): 13.1 screens → 1.3 · phone 39.4 → 2.2
- Before: 16 sections, 58 tables, 63 closed folds; “On this page” row: yes. Above the fold: The next two days' highs and lows: the crowd's odds and ours; One line per station: the next open day.
- Tallest blocks (screens): The blend against the normal (3.1); Settlement stations: official reports an (2.6); Alerts, discussions and outlooks (1.9).
- Repeated text: 8× “On 1,007 settled contracts the crowd's miss score was 0.095 and this s…”; 6× “the crowd's: the day is all but decided, so there is nothing left to f…”; 6× “The crowd's top price is 90% or more. What is left is a price for cert…”.
- Sub-tabs now: **Stations at a glance** · Ladders · Record and tests · More weather data · Everything.

| Most wanted | Before | After |
|---|---|---|
| One line per station | 0.9 screens down (1 click on the “On this page” row) | 0 clicks (open sub-tab) |
| A station's ladder | 1.3 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Today's ladders against readings | 10.3 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| What has been tested | 11.9 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| Alerts and outlooks | 16.8 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |

### Live movers (`live`): 11.9 screens → 6.3 · phone 21.8 → 11.4
- Before: 14 sections, 5 tables, 14 closed folds; “On this page” row: yes. Above the fold: What matters right now; Market shut: what's next.
- Tallest blocks (screens): Stocks 999· 1 liveFunds and futures 78·  (2.6); Market shut: what's next (2.6); Today's catalysts (1.9).
- Repeated text: 2× “After costs: Written down in advance; not yet run. (read from its regi…”.
- Sub-tabs now: **Right now** · Movers and sectors · Bets, headlines, the week · Every market, live · Everything.

| Most wanted | Before | After |
|---|---|---|
| The pulse strip | in view | 0 clicks (open sub-tab) |
| What changed in 15 minutes | 3.4 screens down (1 click on the “On this page” row) | 0 clicks (open sub-tab) |
| Movers that matter | 5.7 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Today's catalysts | 5.7 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Every market, live | 8.7 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |

### Today's board (`board`): 11.8 screens → 1 · phone 23.1 → 1
- Before: 10 sections, 1 tables, 14 closed folds; “On this page” row: yes. Above the fold: Today's board; Heaviest call buying (top fifth by call share); Kalshi contracts priced 91-99¢ (the maker's side); Today's events.
- Tallest blocks (screens): Scoreboard (6.9); Today's events (4.3); Heaviest call buying (top fifth by call  (1.7).
- Repeated text: 4× “This forward record does not judge this signal alone, so it cannot tak…”; 4× “If this forward record fails or is voided, the signal leaves the board…”; 2× “Register entry 2026-12-05-breakout-rules-history. The verdict above is…”.
- Sub-tabs now: **Signals today** · Today's events · Scoreboard · Everything.

| Most wanted | Before | After |
|---|---|---|
| Signals that passed and what they name | in view | 0 clicks (open sub-tab) |
| Today's events | in view | 1 click (sub-tab 2) |
| Scoreboard | 4.7 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |

### Macro tests (`macro`): 10.5 screens → 1.4 · phone 22.2 → 2.5
- Before: 8 sections, 20 tables, 9 closed folds; “On this page” row: yes. Above the fold: No macro state has earned an entry.; Where each indicator is now.
- Tallest blocks (screens): Published figures from outside sources (4.5); Money markets, Treasury cash and auction (1.2); Market-wide stress, money funds and worl (1.0).
- Repeated text: 14× “A published fact, not this site's forecast. It has not been tested her…”.
- Sub-tabs now: **States now** · Every test · Published figures · Money markets and stress · Activity, housing and debt · Everything.

| Most wanted | Before | After |
|---|---|---|
| Where each indicator is now | in view | 0 clicks (open sub-tab) |
| Every state against every market | 1.3 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Published figures | 2.1 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| Money markets | 6.6 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |
| National debt cost | 9.9 screens down (1 click on the “On this page” row) | 1 click (sub-tab 5) |

### Model picks score (`picks`): 9.7 screens → 1.8 · phone 31.2 → 3.5
- Before: 3 sections, 7 tables, 11 closed folds; “On this page” row: no. Above the fold: Model picks score; Picks: one learned score, re-fitted each month; The lists when the history ended.
- Tallest blocks (screens): The lists when the history ended (8.6); What the model ranks highest: the record (0.9); What the model ranks lowest: the record (0.9).
- Repeated text: 3× “On history, the model's highest-ranked stocks did not beat the average…”; 2× “History files: picks re-test 2026-12-07, combined model 2026-12-07, ou…”; 2× “On history, the model's lowest-ranked stocks did not trail the average…”.
- Sub-tabs now: **The lists** · Buy and sell rules · Record and research · Everything.

| Most wanted | Before | After |
|---|---|---|
| Highest and lowest ranked | in view | 0 clicks (open sub-tab) |
| Buy and sell rules | 13.9 screens down (no jump row: scroll) | 1 click (sub-tab 2) |
| The model's record | 10.8 screens down (no jump row: scroll) | 1 click (sub-tab 3) |

### Options flow & chains (`options`): 9.1 screens → 2.1 · phone 16 → 2.5
- Before: 9 sections, 38 tables, 43 closed folds; “On this page” row: yes. Above the fold: Options flow & chains; Unusual options.
- Tallest blocks (screens): Big and unusual calls today (18.0); Unusual options (10.2); Most active (4.0).
- Repeated text: 21× “Volume above open interest means more traded today than was open at ye…”; 6× “History test: no tested edge at extremes (20 or 60 sessions).…”; 3× “After costs: Written down in advance; not yet run. (read from its regi…”.
- Sub-tabs now: **Unusual and big trades** · Chains · Activity · Sentiment · More readings and research · Everything.

| Most wanted | Before | After |
|---|---|---|
| Unusual options | in view | 0 clicks (open sub-tab) |
| Chain explorer | 1.2 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Option chain | 4.4 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Options activity | 5.2 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| Sentiment gauges | 6.2 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |

### Currencies (`fx`): 8.8 screens → 2 · phone 28.9 → 17
- Before: 7 sections, 9 tables, 6 closed folds; “On this page” row: yes. Above the fold: Currencies at a glance; Currencies; Price alerts; Currencies · 234.
- Tallest blocks (screens): Currencies in context (5.0); Carry, positioning and central-bank days (1.6); Official exchange rates and the Fed's do (1.6).
- Sub-tabs now: **Prices** · Big movers · Context, carry and central banks · Everything.

| Most wanted | Before | After |
|---|---|---|
| Live prices | 0.9 screens down (1 click on the “On this page” row) | 0 clicks (open sub-tab) |
| Currencies in context | 2.1 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| Carry and central-bank days | 5.4 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| Fund positions | 7.1 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| Official exchange rates | 7.1 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |

### What passed a test (`works`): 7 screens → 3 · phone 17.8 → 6.6
- Before: 15 sections, 12 tables, 6 closed folds; “On this page” row: yes. Above the fold: What works; What actually works after costs.
- Tallest blocks (screens): Market history: every check in figures (3.0); Data behind the models: do these sources (2.2); What actually works after costs (1.4).
- Sub-tabs now: **What it holds now** · The rule · Market history · Research and what failed · Everything.

| Most wanted | Before | After |
|---|---|---|
| What works after costs | in view | 0 clicks (open sub-tab) |
| What the rule holds now | 2.0 screens down (1 click on the “On this page” row) | 0 clicks (open sub-tab) |
| The rule and its record | 2.8 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Market history | 3.1 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| What did not pass | 11.2 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |

### Changelog (`changelog`): 6.9 screens → 2 · phone 19.8 → 4.1
- Before: 2 sections, 0 tables, 0 closed folds; “On this page” row: no. Above the fold: What changed, newest first; 2026-12-09 · 5 updates, 25 changes; Revenue growth: the history test has run on 14 years of SEC filings; Revenue growth test: read on the site's own server; evidence on every .
- Tallest blocks (screens): Swing setups: one combined ranking, twel (1.0); Crisper data: a price check on every mar (0.8); Under $10 growth cards: will revenue gro (0.7).
- Not split into sub-tabs this round.

| Most wanted | Before | After |
|---|---|---|
| The newest update | in view | as before |
| Search and filter | in view | as before |
| An older day's updates | 3.0 screens down (no jump row: scroll) | as before |

### Today (`today`): 6.6 screens → 2.4 · phone 14.1 → 4.7
- Before: 22 sections, 1 tables, 9 closed folds; “On this page” row: yes. Above the fold: Today; The rule holds 2 of 9 funds, 7 in cash.
- Tallest blocks (screens): Since the Tuesday, Dec 8 close (2.3); The rule holds 2 of 9 funds, 7 in cash (1.0); Open buying windows (0.7).
- Sub-tabs now: **Start here** · Since the close · Where things stand · Around the desk · More from the site · Everything.

| Most wanted | Before | After |
|---|---|---|
| What the tested rule holds | in view | 0 clicks (open sub-tab) |
| Open buying windows | 1.5 screens down (1 click on the “On this page” row) | 0 clicks (open sub-tab) |
| What moved since the close | 2.3 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Where things stand | 4.6 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| Your watchlist | 5.1 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |

### Explosive stocks & assets (`exploder`): 6.5 screens → 1 · phone 7.7 → 1.6
- Before: 11 sections, 103 tables, 111 closed folds; “On this page” row: yes. Above the fold: Explosive stocks & assets; Stocks: most likely to move big; Coins: most likely to move big; Futures, currencies, indexes: most likely to move big; Coins and other assets: going up or down?.
- Tallest blocks (screens): Explosive stocks & assets (64.5); Being tested forward, not a buy list (33.0); Short squeeze watch (30.0).
- Repeated text: 56× “Which way (squeeze-v3): a part was not read. Not read: 21 daily closes…”; 17× “1 session: No tested edge. Stocks like this went up 49 in 100 times ov…”; 17× “5 sessions: No tested edge. Stocks like this went up 51 in 100 times o…”.
- Sub-tabs now: **Most likely to move** · Explosive board · Coins and other assets · What's pushing them · Squeeze watch · Breakout rules · Research and trials · Everything.

| Most wanted | Before | After |
|---|---|---|
| Most likely to move big | in view | 0 clicks (open sub-tab) |
| Coins and other assets | 0.9 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| Explosive board | 2.2 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Squeeze watch | 3.9 screens down (1 click on the “On this page” row) | 1 click (sub-tab 5) |
| Breakout rules today | 4.7 screens down (1 click on the “On this page” row) | 1 click (sub-tab 6) |

### Swing setups (`swing`): 6.1 screens → 1.4 · phone 9.9 → 2.8
- Before: 7 sections, 4 tables, 4 closed folds; “On this page” row: yes. Above the fold: Swing setups; Swing desk; Swing candidates by the combined model (did not pass its test).
- Tallest blocks (screens): The twelve strategy families (2.3); The five scored setups (0.9); Swing candidates by the combined model ( (0.7).
- Sub-tabs now: **Ranking** · Setups firing · Strategy families · Record · Risk and what was left out · Everything.

| Most wanted | Before | After |
|---|---|---|
| The combined ranking | in view | 0 clicks (open sub-tab) |
| How the ranking has done | 1.4 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |
| Strategy families | 1.9 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| The five scored setups | 4.1 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Track record | 5.4 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |

### Model portfolio (`portfolio`): 6.1 screens → 6.2 · phone 13.9 → 13.9
- Before: 3 sections, 7 tables, 30 closed folds; “On this page” row: no. Above the fold: The model stock portfolio: what the rule holds now.
- Tallest blocks (screens): The model stock portfolio: what the rule (2.3); What each rule holds now (1.3); The record, good and bad (1.0).
- Repeated text: 2× “The stocks are today's survivors worth $1 billion or more. Companies t…”; 2× “Prices include dividends. The number of stocks grows over the years as…”; 2× “Cost: 0.10% of the amount traded on every buy and every sell, trims an…”.
- Not split into sub-tabs this round.

| Most wanted | Before | After |
|---|---|---|
| What the rule holds now | in view | as before |
| What each rule holds | 3.6 screens down (no jump row: scroll) | as before |
| The five rules, scored | 5.4 screens down (no jump row: scroll) | as before |

### Politicians' trades (`congress`): 5.7 screens → 6.1 · phone 12.4 → 12.4
- Before: 1 sections, 0 tables, 5 closed folds; “On this page” row: no. Above the fold: Politicians' trades; Politicians' trades.
- Tallest blocks (screens): Politicians' trades (5.3); ›Signals firing on this page (1) · none  (0.1).
- Repeated text: 17× “member's own · Committees: Armed Services, Foreign Affairs · report · …”; 10× “managed account (member did not choose) · Committees: Natural Resource…”; 2× “Since made public: −3.2%, 2.7 points worse than the S&P 500. CVS $83.3…”.
- Not split into sub-tabs this round.

| Most wanted | Before | After |
|---|---|---|
| Newest disclosed trades | in view | as before |
| Its own view tabs | in view | as before |

### Crypto prices (`crypto`): 5.4 screens → 2 · phone 19.2 → 13.2
- Before: 10 sections, 16 tables, 11 closed folds; “On this page” row: yes. Above the fold: Crypto at a glance; Crypto; Price alerts; Crypto · 182.
- Tallest blocks (screens): Every coin on Coinbase and Binance (1.6); Crypto derivatives: swing, funding and p (1.5); Price alerts (1.4).
- Sub-tabs now: **Prices** · Big movers and mood · Developers · Every coin · Network and derivatives · Everything.

| Most wanted | Before | After |
|---|---|---|
| Live prices | 0.9 screens down (1 click on the “On this page” row) | 0 clicks (open sub-tab) |
| Mood and fund flows | 2.1 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Every coin | 3.5 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |
| Derivatives: funding and positioning | 5.7 screens down (1 click on the “On this page” row) | 1 click (sub-tab 5) |
| Bitcoin fund flows and network | 5.3 screens down (1 click on the “On this page” row) | 1 click (sub-tab 5) |

### Stock prices (`equity`): 5.2 screens → 2 · phone 7.8 → 2.9
- Before: 7 sections, 3 tables, 4 closed folds; “On this page” row: yes. Above the fold: Stocks at a glance; Stocks; Price alerts.
- Tallest blocks (screens): Every US-listed stock, ADR and fund (2.9); Largest new federal contracts (1.5); Price alerts (1.5).
- Repeated text: 4× “After costs: Written down in advance; not yet run. (read from its regi…”; 3× “After costs: Its registered test was void (its placebo reached the voi…”.
- Sub-tabs now: **Prices** · Catalysts · Every listed name · Dark pool · Everything.

| Most wanted | Before | After |
|---|---|---|
| Live prices | 1.0 screens down (1 click on the “On this page” row) | 0 clicks (open sub-tab) |
| Upcoming catalysts | 1.9 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Every listed name | 3.4 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |
| Dark-pool volume | 4.2 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |
| Price alerts | in view | 0 clicks (open sub-tab) |

### Market page (`markets`): 4.9 screens → 5 · phone 10.8 → 10.9
- Before: 4 sections, 14 tables, 21 closed folds; “On this page” row: yes. Above the fold: AAPLI hold this.
- Tallest blocks (screens): Key figures (4.6); Breakout conditions for AAPL (1.5); AAPL (0.5).
- Repeated text: 8× “After costs: Written down in advance; not yet run. (read from its regi…”.
- Not split into sub-tabs this round.

| Most wanted | Before | After |
|---|---|---|
| Price and chart | in view | as before |
| Key figures | 2.0 screens down (1 click on the “On this page” row) | as before |
| Signals and tests tab | in view | as before |
| Flows, options, politicians tab | in view | as before |
| Breakout conditions | 3.2 screens down (1 click on the “On this page” row) | as before |

### Top-ranked stocks (monthly) (`plays`): 4.8 screens → 3.9 · phone 8.2 → 6.4
- Before: 12 sections, 8 tables, 4 closed folds; “On this page” row: yes. Above the fold: 238 candidates this month; This month's candidates.
- Tallest blocks (screens): This month's candidates (3.0); Every variable that was checked (1.7); 15 stock rules on complete data (1.6).
- Repeated text: 2× “The stocks are today's survivors worth $1 billion or more. Companies t…”.
- Sub-tabs now: **This month's list** · Dropped and other rules · How it was tested · Everything.

| Most wanted | Before | After |
|---|---|---|
| This month's candidates | in view | 0 clicks (open sub-tab) |
| Dropped off this month | 3.8 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Names under the other rules | 4.0 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| How it was tested | 4.7 screens down (1 click on the “On this page” row) | 1 click (sub-tab 3) |

### Strategic materials (`strategic`): 4.3 screens → 4.3 · phone 10.4 → 10.4
- Before: 0 sections, 2 tables, 1 closed folds; “On this page” row: no. Above the fold: Strategic materials.
- Tallest blocks (screens): Sort byGovernment moneyMoney as a share  (2.0); By material (1.6); Federal actions (0.1).
- Not split into sub-tabs this round.

| Most wanted | Before | After |
|---|---|---|
| By material | in view | as before |
| Federal actions | in view | as before |

### NFL props (`props`): 3.8 screens → 3.9 · phone 6.7 → 7.1
- Before: 1 sections, 8 tables, 14 closed folds; “On this page” row: no. Above the fold: NFL props · this week.
- Tallest blocks (screens): Every statReceptionsReceiving yardsRushi (0.9); A sportsbook's line beside the exchange' (0.8); NFL props · this weekThis week's games a (0.5).
- Not split into sub-tabs this round.

| Most wanted | Before | After |
|---|---|---|
| This week's props | in view | as before |
| How the props model scored | 2.1 screens down (no jump row: scroll) | as before |

### What to buy and bet on (`buy`): 3.8 screens → 1.8 · phone 7.2 → 2.9
- Before: 7 sections, 1 tables, 3 closed folds; “On this page” row: yes. Above the fold: What to buy and bet on; Bets: where an outside reference beats the price after fees; Clears the reference's whole range (0); Best price across venues, after fees.
- Tallest blocks (screens): Each list's record (0.9); Best price across venues, after fees (0.8); Coming next (0.4).
- Sub-tabs now: **Bets** · Stocks · Coins · Records and what is next · Everything.

| Most wanted | Before | After |
|---|---|---|
| Ranked bets | in view | 0 clicks (open sub-tab) |
| Best price across venues | in view | 0 clicks (open sub-tab) |
| Big movers to watch | 1.6 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Stocks to own (monthly) | 1.9 screens down (1 click on the “On this page” row) | 1 click (sub-tab 2) |
| Each list's record | 2.9 screens down (1 click on the “On this page” row) | 1 click (sub-tab 4) |

### Volume spikes (`spikes`): 3.4 screens → 3.4 · phone 7.2 → 7.2
- Before: 4 sections, 2 tables, 2 closed folds; “On this page” row: yes. Above the fold: Volume spikes; Heavy-volume days, 2026-12-08 session.
- Tallest blocks (screens): Heavy-volume days, 2026-12-08 session (2.4); Will it hold, or is it a fake spike? (0.9); What stored spikes went on to do (0.5).
- Repeated text: 6× “Known reason on the calendar: Fed decision Wed 2 PM ET · tomorrow · ma…”; 4× “Drop on heavy volume. Fell at least twice its usual daily move on at l…”; 4× “Drop on heavy volume: No stored spike of this kind has 5 later session…”.
- Not split into sub-tabs this round.

| Most wanted | Before | After |
|---|---|---|
| Heavy-volume days | in view | as before |
| Yesterday's list, one session on | 2.9 screens down (1 click on the “On this page” row) | as before |
| What stored spikes went on to do | 3.3 screens down (1 click on the “On this page” row) | as before |
| Will it hold? | 3.8 screens down (1 click on the “On this page” row) | as before |

### Sources (`sources`): 3.4 screens → 4.6 · phone 7.8 → 7.6
- Before: 3 sections, 0 tables, 23 closed folds; “On this page” row: no. Above the fold: 202 sources in use, 1 free ones not used yet; What the site covers.
- Tallest blocks (screens): What the site covers (0.4); Free sources not used yet (0.3); Sources202 sources in use, 1 free ones n (0.2).
- Repeated text: 25× “Limit: Shown beside the exchange's price as an outside view. Not teste…”; 2× “Limit: One venue; OKX's day starts at midnight Hong Kong time.…”; 2× “Limit: Needs EIA_API_KEY; switched off without it. Not yet tried live.…”.
- Not split into sub-tabs this round.

| Most wanted | Before | After |
|---|---|---|
| What the site covers | in view | as before |
| Source watch | in view | as before |
| Options data quality | 1.5 screens down (no jump row: scroll) | as before |
| Free sources not used | 3.0 screens down (no jump row: scroll) | as before |

### Crypto developer activity (`cryptodev`): 3.3 screens → 3.3 · phone 11.8 → 11.8
- Before: 2 sections, 2 tables, 2 closed folds; “On this page” row: no. Above the fold: Crypto dev ranking; Developers and community, per coin; Ranking: who is building the most.
- Tallest blocks (screens): Crypto dev ranking (3.0); Developers and community, per coin (3.0).
- Not split into sub-tabs this round.

| Most wanted | Before | After |
|---|---|---|
| The ranking | in view | as before |
| Per-coin figures | in view | as before |

### $1K challenge (`challenge`): 2.7 screens → 2.8 · phone 5.1 → 5.1
- Before: 5 sections, 5 tables, 4 closed folds; “On this page” row: yes. Above the fold: $1,000 to $1,000,000, using only what this site has scored.
- Tallest blocks (screens): The challenge · pretend money$1,000 to $ (1.0); Day by day (0.8); How long this should take, honestly (fig (0.6).
- Not split into sub-tabs this round.

| Most wanted | Before | After |
|---|---|---|
| What it holds | 1.1 screens down (1 click on the “On this page” row) | as before |
| What the account has done | 1.5 screens down (1 click on the “On this page” row) | as before |
| Day by day | 1.7 screens down (1 click on the “On this page” row) | as before |
| How long this should take | 2.6 screens down (1 click on the “On this page” row) | as before |

### My holdings (`holdings`): 1.1 screens → 1.1 · phone 2 → 2
- Before: 1 sections, 1 tables, 2 closed folds; “On this page” row: no. Above the fold: What you hold, read against what has been scored; What this section shows.
- Tallest blocks (screens): What this section shows (0.3); HoldingsWhat you hold, read against what (0.3); Fed funds rate (EFFR)3.89%New York Fed M (0.3).
- Not split into sub-tabs this round.

| Most wanted | Before | After |
|---|---|---|
| Your holdings | in view | as before |

### My desk (`desk`): 1 screens → 1 · phone 1.2 → 1.2
- Before: 2 sections, 0 tables, 0 closed folds; “On this page” row: no. Above the fold: My desk; Watchlists; Pinned cards · 0.
- Tallest blocks (screens): Watchlists (0.2); Pinned cards · 0 (0.1).
- Not split into sub-tabs this round.

| Most wanted | Before | After |
|---|---|---|
| Watchlists | in view | as before |
| Pinned cards | in view | as before |

## Accessibility (axe-core; rule tags wcag2a, wcag2aa, best-practice)

| Tab | Before (live, 1440 dark): failed rules | After (1440 dark) | After (390 light) |
|---|---|---|---|
| cheap | empty-table-header (1) | 0 | 0 |
| model | landmark-unique (1), nested-interactive (1) | 0 | 0 |
| commodities | aria-prohibited-attr (89), color-contrast (42), heading-order (1) | aria-prohibited-attr (34), color-contrast (42), heading-order (1) | aria-prohibited-attr (34), heading-order (1) |
| nfl | 0 | 0 | 0 |
| polymarket | color-contrast (26), landmark-unique (6) | 0 | 0 |
| setups | 0 | 0 | 0 |
| bets | color-contrast (19), landmark-unique (6) | 0 | 0 |
| kalshi | color-contrast (25), landmark-unique (6) | 0 | 0 |
| screener | aria-allowed-role (6) | aria-allowed-role (6) | aria-required-children (14), color-contrast (5) |
| record | 0 | 0 | scrollable-region-focusable (3) |
| today | 0 | 0 | not run |

Read this table with care: axe does not test what is not displayed, so a lower count after is mostly the closed
sub-tabs being out of the check, not faults fixed. The faults it found before are still there inside those sub-tabs
(Kalshi's Events sub-tab: color-contrast 7, on the subject chips; Under $10 on Everything: 0). None of the failing
elements after is a sub-tab bar, a compact row or the drawer. The before column was run at 1440 only.

## What this round did not do

- Not split: Market page (it already has its own tabs), Politicians' trades (its own view tabs), Model portfolio,
  Strategic materials, NFL props, Volume spikes, Sources, Crypto developer activity, $1K challenge, My holdings, My desk.
- Still over the targets by default: Under $10 (4.2 screens at 1440, 9.1 on a phone: 75 companies, one line each, never
  shortened), Live movers, News, Other sports, Buying windows, Top-ranked stocks; on a phone also the Futures, Currencies
  and Crypto price lists (one card per instrument) and What passed a test.
- Section 3 of the brief (sidebar regrouped under "Start here" and by task, "More", badges for what is new today, the
  phone's five-area bottom bar) is not built: it changes the menu every reader has learned and one of its tests
  (My desk sits in "Yours"), so it is listed as an owner decision.
- The shared table with a column chooser on the hand-made tables, and boilerplate notes as one chip per page, are not
  built. Parts drawn by the desk under a page's own component (the weather ladders against readings, the bets tests
  panel on Weather, Economy and Politics) sit below the column the sub-tab bar sticks to, so the bar scrolls away there.

## Stage 2 (2026-12-12): the tabs still over target, six more splits, the sticky bar

Measured the same way as above: the patched build on a local server reading the live site's data, default sub-tab,
1440x900 dark and 390x844 light. Measured on a Saturday with markets shut, so the lists are a different day's
from the first crawl; the "after stage 1" column is the 12-09 measurement in the table above.

| Tab | 1440: live before | after stage 1 | after stage 2 | phone: live before | after stage 1 | after stage 2 | What changed |
|---|---|---|---|---|---|---|---|
| Live movers (`live`) | 11.9 | 6.3 | 4.3 | 21.8 | 11.4 | 8.2 | The charts and live strips moved to their own sub-tab, "Charts and live strips" |
| News (`events`) | 14.3 | 4.6 | 1.7 | 28.2 | 11.1 | 3.5 | Each group of headlines scrolls inside its own box |
| Other sports (`sports`) | 13.5 | 4.0 | 1.6 | 23.1 | 7.8 | 2.4 | The NHL games still to play scroll inside a box |
| Buying windows (`windows`) | 17.4 | 4.7 | 1.7 | 42.3 | 6.3 | 2.3 | The list of open windows scrolls inside a box |
| Top-ranked stocks (`plays`) | 4.8 | 3.9 | 1.8 | 8.2 | 6.4 | 2.7 | This month's candidates scroll inside a box |
| Futures prices (`futures`) | 14.5 | 2.0 | – | 29.7 | 11.0 | 2.7 | On a phone the price list scrolls inside itself |
| Currencies (`fx`) | 8.8 | 2.0 | – | 28.9 | 17.0 | 2.6 | Same |
| Crypto prices (`crypto`) | 5.4 | 2.0 | – | 19.2 | 13.2 | 2.7 | Same |
| Model portfolio (`portfolio`) | 6.1 | not split | 3.8 | 13.9 | not split | 8.4 | Sub-tabs: Stock portfolio, What each rule holds, The rules scored |
| Volume spikes (`spikes`) | 3.4 | not split | 1.4 | 7.2 | not split | 1.9 | Sub-tabs: Heavy-volume days, One session on, Research; the cards scroll inside a box |
| Strategic materials (`strategic`) | 4.3 | not split | 2.5 | 10.4 | not split | 7.0 | Sub-tabs: Companies, By material, Federal actions and method |
| $1K challenge (`challenge`) | 2.7 | not split | 1.9 | 5.1 | not split | 3.9 | Sub-tabs: The account, Day by day, How long and the backtest |
| NFL props (`props`) | 3.8 | not split | 2.5 | 6.7 | not split | 4.8 | Sub-tabs: This week's props, How the model scored |
| Sources (`sources`) | 3.4 | not split | 1.7 | 7.8 | not split | 3.1 | Sub-tabs: Coverage and watch, Data use and quality, Every source, Not used yet |

Every boxed list holds every row it held before (the box scrolls; nothing is cut), is a labelled region a keyboard
can reach, and is at full length again on "Everything".

Still over target after stage 2: Live movers (4.3 at 1440, 8.2 on a phone: the pulse strip, the session lead, what
changed and the breadth panel are all "right now"), Model portfolio on a phone (8.4), Strategic materials on a phone
(7.0), What passed a test on a phone (6.6, not touched in this stage).

The sticky bar: on Weather, Economic calendar, Politics and Macro tests the sub-tabs added by the desk sat outside the
page's own column, so the bar stopped following part-way down. They now render inside the column. Checked by
scrolling to the end of a long sub-tab: Weather "Ladders" (9.3 screens), Economic calendar "Release cards" (5.8),
Politics "Every question" (3.4) and Macro tests: the bar is under the header (57 px from the top) at the end of each.
The tab rows on a market page and on Politicians' trades are sticky too. On "Everything" the sub-tab bar is not
sticky by design: the "On this page" row has that place there.

Accessibility (axe-core, WCAG 2 A and AA plus best practice, 12-12, same build): Kalshi "Events" at 1440 dark went
from 7 colour-contrast failures to none; Commodities from aria-prohibited-attr 34 and colour-contrast 42 to none of
either (one heading-order note is left, a card heading that skips a level); Screener is clean at 1440 dark and at
390 light (was aria-allowed-role 6, aria-required-children 14, colour-contrast 5). Volume spikes and Sources at 1440,
and Futures and News on a phone (pages with the new scrolling boxes), report no failing rule.

## Stage 3 (2026-12-12): the last tabs over target, labels, folds, sidebar marks

Measured as in stage 2 (patched build on a local server reading the live site's data, default sub-tab, markets shut).

| Tab | 1440: after stage 2 | after stage 3 | phone: after stage 2 | after stage 3 | What changed |
|---|---|---|---|---|---|
| Live movers (`live`) | 4.3 | 2.9 | 8.2 | 4.2 | The after-hours movers and the "What changed" timeline scroll inside a box; the internals panel opens with the charts ("Internals, charts and strips") |
| Model portfolio (`portfolio`) | 3.8 | 2.4 | 8.4 | 3.6 | The holdings and the "passed over for the sector cap" list scroll inside a box |
| Strategic materials (`strategic`) | 2.5 | – | 7.0 | 1.8 | The companies table scrolls inside a box |
| What passed a test (`works`) | 3.0 | – | 6.6 | 5.6 | The nine-fund table scrolls inside a box |
| Crypto developer activity (`cryptodev`) | 3.3 (live) | 3.0 | 11.8 (live) | 4.4 | The ranking and the per-coin table scroll inside a box |

Crypto developer activity has one section, so it has no sub-tab bar; its two lists are boxed on the page itself
(`Boxed always`), and at full length on the Crypto prices page's "Everything".

One label for the same thing (table headings): "Volume vs usual" (was also "Rel. vol"), "Days to cover" (was also
"Days to buy back"), "Worst fall" (was also "Worst drawdown"), "Open interest" (was also "Open int."), "Stock" (was
also "Symbol" on the Under $10 and Explosive record tables). Units added to headings whose cells are bare numbers:
option volume and open interest "(contracts)". Left alone on purpose: "× usual" on the screener history (its cell is
the size of the move against usual, not volume), "Symbol" where the table holds funds or mixed assets, and the Swing
tables' "Ticker" (another builder is in those files).

Method paragraphs moved into a closed "How this is worked out" fold: the listings directory, Treasury auctions,
the commodities table, cash cattle and hog prices, the option chain, the policy-rate table. A closing caution in a
paragraph stays in view outside the fold. Paragraphs that state a test's result were not folded.

Repeated note as a chip: in a file that repeats "Untested — shown as context, not used in any score." under several
cards, the first mention stays in full and 15 later ones are an "Untested" chip (whole sentence on hover, focus and
for screen readers).

Sidebar marks: a count beside a page when a fact the browser already holds is dated today in New York: the
watchlist's stored alerts the alerts poller already reads (by kind: Today's board, Live movers, Options flow,
Explosive stocks) and the changelog's dated entries. No other page has such a fact in the browser without a new
read, so no other page is marked. A closed group shows the sum for its pages.
