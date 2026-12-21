# fresh1: every main figure's age against its cadence, 2026-12-21

Owner (2026-12-21): "We must ensure no staleness". One row per tab and per source its main figure is built from, from
the server's own stamps (`/api/health?detail=1`, block `tabFreshness`). "Cadences old" counts open market time only
for a market's source (a closed market's hours never count) and, for a once-per-close store, closes missed. Levels:
fresh; amber past one cadence plus half a cadence of grace; red past three. The staleness alarm (new in this round)
fires above two cadences, or at two closes missed.

## Before: 2026-12-21 05:33 UTC (Monday, before the Asian open; US market closed)

| Tab | Main-figure source (server stamp) | Cadence | Age | Cadences old (open time) | Level |
|---|---|---|---|---|---|
| today | Stored prices (`prices`) | every 2 h | 26 min | 0.3 | fresh |
| today | Today's signals (`kv:signals1-today`) | each close | 5 h | 0 closes missed | fresh |
| today | Buying windows (`kv:buying-windows`) | each close | 24 min | 0 closes missed | fresh |
| today | Today's board (`kv:board-today`) | each close | 24 min | 0 closes missed | fresh |
| buy | Kalshi list (`bets:kalshi`) | every 30 min | 53 min | 1.8 | amber |
| buy | Polymarket list (`bets:polymarket`) | every 30 min | 1 min | 0 | fresh |
| buy | Big movers to watch (`kv:explosive4-view`) | each close | 24 min | 0 closes missed | fresh |
| buy | Nightly stock scan (`scan`) | each close | 2 d | 0 closes missed | fresh |
| board | Today's board (`kv:board-today`) | each close | 24 min | 0 closes missed | fresh |
| board | Alerts (`kv:alerts-today`) | each close | 24 min | 0 closes missed | fresh |
| windows | Buying windows (`kv:buying-windows`) | each close | 24 min | 0 closes missed | fresh |
| equity | Stored prices (`prices`) | every 2 h | 26 min | 0.3 | fresh |
| equity | Nightly stock scan (`scan`) | each close | 2 d | 0 closes missed | fresh |
| crypto | Stored prices (`prices`) | every 2 h | 26 min | 0.3 | fresh |
| crypto | Options volatility (Deribit) (`feed:feed:deribit-vol`) | every 30 min | 12 min | 0.4 | fresh |
| crypto | Bitcoin network (`feed:feed:mempool-network`) | every 30 min | 12 min | 0.4 | fresh |
| futures | Stored prices (`prices`) | every 2 h | 26 min | 0.3 | fresh |
| futures | Yield and futures curves (`feed:feed:macro-fin-curve`) | every 2 h | 24 min | 0.2 | fresh |
| fx | Stored prices (`prices`) | every 2 h | 26 min | 0.3 | fresh |
| fx | Central-bank rates (Fed H.10) (`feed:feed:sweep-h10`) | every 12 h | 7 h | 0.6 | fresh |
| commodities | Commodity prices (`feed:feed:commod-prices`) | every 30 min | 18 min | 0.6 | fresh |
| commodities | Futures curves (`feed:feed:commod-curve`) | every 2 h | 30 min | 0.3 | fresh |
| commodities | Positioning (CFTC) (`feed:feed:commod-cftc`) | every 12 h | 9 h | 0.8 | fresh |
| strategic | Strategic materials prices (`kv:strategic:prices`) | every 24 h | 6 h | 0.2 | fresh |
| live | Stored prices (`prices`) | every 2 h | 26 min | 0.3 | fresh |
| markets | Stored prices (`prices`) | every 2 h | 26 min | 0.3 | fresh |
| markets | Nightly stock scan (`scan`) | each close | 2 d | 0 closes missed | fresh |
| screener | Nightly stock scan (`scan`) | each close | 2 d | 0 closes missed | fresh |
| screener | Screen everything (`kv:screen-all`) | each close | 24 min | 0 closes missed | fresh |
| cheap | Under $10 lists (`kv:under10-wide-view`) | each close | 3 h | 0 closes missed | fresh |
| cheap | Short squeeze watch (`kv:squeeze-watch`) | each close | 24 min | 0 closes missed | fresh |
| cheap | Most likely to move big (`kv:explosive4-view`) | each close | 24 min | 0 closes missed | fresh |
| exploder | Today's 10 (`kv:explosive-today-view`) | each close | 24 min | 0 closes missed | fresh |
| exploder | Explosive board (`kv:explosive-board`) | each close | 24 min | 0 closes missed | fresh |
| exploder | Most likely to move big (`kv:explosive4-view`) | each close | 24 min | 0 closes missed | fresh |
| exploder | Breakout radar (`kv:breakout-radar`) | each close | 35 h | 0 closes missed | fresh |
| catalysts | Catalyst calendar (`kv:catalysts5-calendar`) | each close | 3 h | 0 closes missed | fresh |
| spikes | Volume spikes (`kv:spikes`) | each close | 2 d | 0 closes missed | fresh |
| swing | Swing ranking (`kv:swing2-today`) | each close | 2 d | 0 closes missed | fresh |
| swing | Bollinger squeeze (`kv:bb-squeeze`) | each close | 23 h | 0 closes missed | fresh |
| dividends | Dividends (`kv:dividends-view`) | each close | 24 min | 0 closes missed | fresh |
| setups | Chart patterns (`kv:setups`) | each close | 6 h | 0 closes missed | fresh |
| options | Options activity (`kv:options-board`) | each close | 2 d | 0 closes missed | fresh |
| options | Big and unusual calls (`kv:options-big-today`) | every 2 h | 2 d | 0 | fresh |
| options | Crypto options (Deribit) (`feed:feed:deribit-options-summary`) | every 30 min | 24 min | 0.8 | fresh |
| events | AI attention (Hugging Face) (`feed:feed:hf-trending`) | every 60 min | 24 min | 0.4 | fresh |
| events | Press-release wires (news pipeline) (`kv:feed:news-press`) | every 60 min | 25 min | 0.4 | fresh |
| events | Regulator notices (news pipeline) (`kv:feed:news-regulator`) | every 3 h | 25 min | 0.1 | fresh |
| macro | Treasury curve (`feed:feed:macro-tsy-curve`) | every 6 h | 30 min | 0.1 | fresh |
| macro | Secured rates (NY Fed) (`feed:rates-extra:nyfed-secured`) | every 2 h | 6 min | 0.1 | fresh |
| econ | Release calendar (`feed:feed:econ-calendar`) | every 12 h | 8 h | 0.6 | fresh |
| econ | Fed path (`feed:feed:fed-path`) | every 30 min | 24 min | 0.8 | fresh |
| bets | Kalshi list (`bets:kalshi`) | every 30 min | 53 min | 1.8 | amber |
| bets | Polymarket list (`bets:polymarket`) | every 30 min | 1 min | 0 | fresh |
| kalshi | Kalshi list (`bets:kalshi`) | every 30 min | 53 min | 1.8 | amber |
| polymarket | Polymarket list (`bets:polymarket`) | every 30 min | 1 min | 0 | fresh |
| polymarket | Price history (`feed:feed:polymarket-history`) | every 30 min | 24 min | 0.8 | fresh |
| weather | Kalshi list (`bets:kalshi`) | every 30 min | 53 min | 1.8 | amber |
| weather | Airport reports (METAR) (`feed:weather-live:metar`) | every 30 min | 6 min | 0.2 | fresh |
| weather | Weather alerts (NWS) (`feed:feed:nws-alerts`) | every 30 min | 6 min | 0.2 | fresh |
| politics | Kalshi list (`bets:kalshi`) | every 30 min | 53 min | 1.8 | amber |
| politics | Polymarket list (`bets:polymarket`) | every 30 min | 1 min | 0 | fresh |
| politics | Politics price history (`feed:feed:politics-history`) | every 3 h | 84 min | 0.5 | fresh |
| politics | Polls (VoteHub) (`feed:feed:votehub-polls`) | every 6 h | 54 min | 0.2 | fresh |
| nfl | Kalshi list (`bets:kalshi`) | every 30 min | 53 min | 1.8 | amber |
| nfl | NFL schedule and players (nflverse) (`kv:nfl-desk-core`) | every 6 h | 29 min | 0.1 | fresh |
| props | Kalshi list (`bets:kalshi`) | every 30 min | 53 min | 1.8 | amber |
| sports | Kalshi list (`bets:kalshi`) | every 30 min | 53 min | 1.8 | amber |
| sports | Polymarket list (`bets:polymarket`) | every 30 min | 1 min | 0 | fresh |
| holdings | Stored prices (`prices`) | every 2 h | 26 min | 0.3 | fresh |
| desk | Stored prices (`prices`) | every 2 h | 26 min | 0.3 | fresh |
| report | Daily check (`kv:daily-health`) | every 24 h | 12 h | 0.5 | fresh |

Alarms (more than two cadences late): []

The one amber source was the Kalshi list (53 min against 30). Cause and fix: see audit.md, "Kalshi and Polymarket".

## After: 2026-12-21 06:05 UTC, the same check 32 minutes later

Still before this branch is deployed: what changes is that the alarm now names the source. Kalshi refused the site's
server at 05:28 (HTTP 429, not asked again until 05:43); the list was 85 min old, 2.8 cadences, so the new alarm
fires for it on Bets, Kalshi, Weather, Politics, NFL, Props, Sports and Buy, and the health report raises it red.
That refusal is a real pause: nothing works around it.

| Tab | Main-figure source (server stamp) | Cadence | Age | Cadences old (open time) | Level |
|---|---|---|---|---|---|
| today | Stored prices (`prices`) | every 2 h | 29 min | 0.3 | fresh |
| today | Today's signals (`kv:signals1-today`) | each close | 6 h | 0 closes missed | fresh |
| today | Buying windows (`kv:buying-windows`) | each close | 27 min | 0 closes missed | fresh |
| today | Today's board (`kv:board-today`) | each close | 27 min | 0 closes missed | fresh |
| buy | Kalshi list (`bets:kalshi`) | every 30 min | 85 min | 2.8 | amber |
| buy | Polymarket list (`bets:polymarket`) | every 30 min | 33 min | 1.1 | fresh |
| buy | Big movers to watch (`kv:explosive4-view`) | each close | 27 min | 0 closes missed | fresh |
| buy | Nightly stock scan (`scan`) | each close | 2 d | 0 closes missed | fresh |
| board | Today's board (`kv:board-today`) | each close | 27 min | 0 closes missed | fresh |
| board | Alerts (`kv:alerts-today`) | each close | 27 min | 0 closes missed | fresh |
| windows | Buying windows (`kv:buying-windows`) | each close | 27 min | 0 closes missed | fresh |
| equity | Stored prices (`prices`) | every 2 h | 29 min | 0.3 | fresh |
| equity | Nightly stock scan (`scan`) | each close | 2 d | 0 closes missed | fresh |
| crypto | Stored prices (`prices`) | every 2 h | 29 min | 0.3 | fresh |
| crypto | Options volatility (Deribit) (`feed:feed:deribit-vol`) | every 30 min | 12 min | 0.4 | fresh |
| crypto | Bitcoin network (`feed:feed:mempool-network`) | every 30 min | 12 min | 0.4 | fresh |
| futures | Stored prices (`prices`) | every 2 h | 29 min | 0.3 | fresh |
| futures | Yield and futures curves (`feed:feed:macro-fin-curve`) | every 2 h | 12 min | 0.1 | fresh |
| fx | Stored prices (`prices`) | every 2 h | 29 min | 0.3 | fresh |
| fx | Central-bank rates (Fed H.10) (`feed:feed:sweep-h10`) | every 12 h | 8 h | 0.6 | fresh |
| commodities | Commodity prices (`feed:feed:commod-prices`) | every 30 min | 18 min | 0.6 | fresh |
| commodities | Futures curves (`feed:feed:commod-curve`) | every 2 h | 12 min | 0.1 | fresh |
| commodities | Positioning (CFTC) (`feed:feed:commod-cftc`) | every 12 h | 10 h | 0.8 | fresh |
| strategic | Strategic materials prices (`kv:strategic:prices`) | every 24 h | 6 h | 0.3 | fresh |
| live | Stored prices (`prices`) | every 2 h | 29 min | 0.3 | fresh |
| markets | Stored prices (`prices`) | every 2 h | 29 min | 0.3 | fresh |
| markets | Nightly stock scan (`scan`) | each close | 2 d | 0 closes missed | fresh |
| screener | Nightly stock scan (`scan`) | each close | 2 d | 0 closes missed | fresh |
| screener | Screen everything (`kv:screen-all`) | each close | 27 min | 0 closes missed | fresh |
| cheap | Under $10 lists (`kv:under10-wide-view`) | each close | 3 h | 0 closes missed | fresh |
| cheap | Short squeeze watch (`kv:squeeze-watch`) | each close | 27 min | 0 closes missed | fresh |
| cheap | Most likely to move big (`kv:explosive4-view`) | each close | 27 min | 0 closes missed | fresh |
| exploder | Today's 10 (`kv:explosive-today-view`) | each close | 27 min | 0 closes missed | fresh |
| exploder | Explosive board (`kv:explosive-board`) | each close | 57 min | 0 closes missed | fresh |
| exploder | Most likely to move big (`kv:explosive4-view`) | each close | 27 min | 0 closes missed | fresh |
| exploder | Breakout radar (`kv:breakout-radar`) | each close | 35 h | 0 closes missed | fresh |
| catalysts | Catalyst calendar (`kv:catalysts5-calendar`) | each close | 3 h | 0 closes missed | fresh |
| spikes | Volume spikes (`kv:spikes`) | each close | 2 d | 0 closes missed | fresh |
| swing | Swing ranking (`kv:swing2-today`) | each close | 2 d | 0 closes missed | fresh |
| swing | Bollinger squeeze (`kv:bb-squeeze`) | each close | 23 h | 0 closes missed | fresh |
| dividends | Dividends (`kv:dividends-view`) | each close | 27 min | 0 closes missed | fresh |
| setups | Chart patterns (`kv:setups`) | each close | 6 h | 0 closes missed | fresh |
| options | Options activity (`kv:options-board`) | each close | 2 d | 0 closes missed | fresh |
| options | Big and unusual calls (`kv:options-big-today`) | every 2 h | 2 d | 0 | fresh |
| options | Crypto options (Deribit) (`feed:feed:deribit-options-summary`) | every 30 min | 30 min | 1 | fresh |
| events | AI attention (Hugging Face) (`feed:feed:hf-trending`) | every 60 min | 60 min | 1 | fresh |
| events | Press-release wires (news pipeline) (`kv:feed:news-press`) | every 60 min | 28 min | 0.5 | fresh |
| events | Regulator notices (news pipeline) (`kv:feed:news-regulator`) | every 3 h | 28 min | 0.2 | fresh |
| macro | Treasury curve (`feed:feed:macro-tsy-curve`) | every 6 h | 60 min | 0.2 | fresh |
| macro | Secured rates (NY Fed) (`feed:rates-extra:nyfed-secured`) | every 2 h | 36 min | 0.3 | fresh |
| econ | Release calendar (`feed:feed:econ-calendar`) | every 12 h | 8 h | 0.7 | fresh |
| econ | Fed path (`feed:feed:fed-path`) | every 30 min | 30 min | 1 | fresh |
| bets | Kalshi list (`bets:kalshi`) | every 30 min | 85 min | 2.8 | amber |
| bets | Polymarket list (`bets:polymarket`) | every 30 min | 33 min | 1.1 | fresh |
| kalshi | Kalshi list (`bets:kalshi`) | every 30 min | 85 min | 2.8 | amber |
| polymarket | Polymarket list (`bets:polymarket`) | every 30 min | 33 min | 1.1 | fresh |
| polymarket | Price history (`feed:feed:polymarket-history`) | every 30 min | 30 min | 1 | fresh |
| weather | Kalshi list (`bets:kalshi`) | every 30 min | 85 min | 2.8 | amber |
| weather | Airport reports (METAR) (`feed:weather-live:metar`) | every 30 min | 6 min | 0.2 | fresh |
| weather | Weather alerts (NWS) (`feed:feed:nws-alerts`) | every 30 min | 6 min | 0.2 | fresh |
| politics | Kalshi list (`bets:kalshi`) | every 30 min | 85 min | 2.8 | amber |
| politics | Polymarket list (`bets:polymarket`) | every 30 min | 33 min | 1.1 | fresh |
| politics | Politics price history (`feed:feed:politics-history`) | every 3 h | 2 h | 0.7 | fresh |
| politics | Polls (VoteHub) (`feed:feed:votehub-polls`) | every 6 h | 2 h | 0.3 | fresh |
| nfl | Kalshi list (`bets:kalshi`) | every 30 min | 85 min | 2.8 | amber |
| nfl | NFL schedule and players (nflverse) (`kv:nfl-desk-core`) | every 6 h | 61 min | 0.2 | fresh |
| props | Kalshi list (`bets:kalshi`) | every 30 min | 85 min | 2.8 | amber |
| sports | Kalshi list (`bets:kalshi`) | every 30 min | 85 min | 2.8 | amber |
| sports | Polymarket list (`bets:polymarket`) | every 30 min | 33 min | 1.1 | fresh |
| holdings | Stored prices (`prices`) | every 2 h | 29 min | 0.3 | fresh |
| desk | Stored prices (`prices`) | every 2 h | 29 min | 0.3 | fresh |
| report | Daily check (`kv:daily-health`) | every 24 h | 12 h | 0.5 | fresh |

Alarms (more than two cadences late): ["bets:kalshi 2.8"]

## How to rebuild this table

Read `/api/health?detail=1`, then run `judgeTabs` from `src/lib/tab-freshness.ts` over the blocks' ages; the alarm
list is `staleAlarms(judgeTabs(book).tabs)`. The site does this itself on every health read (`tabFreshness.alarms`)
and in the nightly check (item "stale-figures").
