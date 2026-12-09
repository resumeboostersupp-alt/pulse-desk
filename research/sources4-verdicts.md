# Sources round 4, stage 2: verdict per API (2026-12-08/09)

One row per API named in briefs/sources4-brief.md (the owner's five screenshots, the keys said to be saved, and stage 1's
build-now list as narrowed by the advantage map). Generated from `src/lib/sources4/catalog.ts`, which the Sources tab also
shows. Terms were read on each provider's OWN pages on 2026-12-08/09 by three reading passes (a few polite requests per
host, no account, no key, no terms accepted); the quotes with their page addresses are in the three appendices below.

How far to trust the quotes: they were extracted by a page-reading tool, so some are clipped. Re-read the cited page
before relying on any of them for a legal decision. "Second-hand" marks anything not read on the provider's own page.

New refusals met while reading (stopped, no other route tried): **api-sports.io 403**, **www.benzinga.com 403** (its API
page; note the site's news lane reads www.benzinga.com from the deployed server), **support.tomorrow.io 403**,
**data.worldbank.org 403**. docs.tradier.com answered 404 on every page (not a refusal; nothing read first-hand).
Not asked at all, by rule: any usda.gov host, any imf.org host, Nasdaq hosts, financialmodelingprep.com.

## Verdict table

| API | Verdict | Env name(s) looked for | Provider's stated limit | Site's own cap | Commercial use and display (provider's page) | May be shown? | Adds over what the site reads | Registered test |
|---|---|---|---|---|---|---|---|---|
| BALLDONTLIE (NBA and NFL games) | BUILT (reads when its key is found, or keyless) | BALLDONTLIE_API_KEY, BALLDONTLIE_KEY, BDL_API_KEY, BALLDONTLIE_DATA, BASKETBALL_DATA, BASKETBALL_API_KEY | Free: 5 requests a minute; teams, players and games only. Injuries, standings and stats need ALL-STAR ($9.99 a month per league); box scores and odds need GOAT ($39.99) | 4/min, 200/day | Commercial use and display allowed, no credit required; may not be rebuilt into a competing data feed | yes | Schedules, live state and final scores for NBA and NFL from a source whose terms allow a public site; the tier check records which paid endpoints the key returns (On the free tier it is NOT a box-score or injury source: those endpoints need a paid tier) |  |
| Synoptic Data (5-minute airport observations) | BUILT (reads when its key is found, or keyless) | SYNOPTIC_TOKEN, SYNOPTIC_API_TOKEN, SYNOPTIC_API_KEY, SYNOPTIC_DATA, AIRPORTWEATHER_DATA, AIRPORT_WEATHER_DATA, AIRPORT_WEATHER_API_KEY | Open Access is now for accredited US educational institutions; no request count is published | 100/day, 3000/month | Its terms limit public data to internal purposes unless Synoptic gives written consent; commercial use without consent ends the account | internal; credit: "Data Aggregated by Synoptic" | The running high and low between hourly reports at the nine settlement stations, kept for research only (Kept in the store and never shown on a page until the owner confirms the account's terms allow display) | 2026-12-08-s4-weather-observed-in-reference |
| CollegeFootballData (ratings, every book's line, win chance) | BUILT (reads when its key is found, or keyless) | CFBD_API_KEY, COLLEGESPORTS_DATA | Free: 1,000 calls a month. Game weather needs a paid tier | 40/day, 800/month | Commercial use is permitted on every tier; reasonable portions may be displayed inside a larger product; credit appreciated, not required | yes | SP+, Elo and FPI ratings, each bookmaker's line with its opening line, and the provider's pregame win chance: a college football reference chance per game | 2026-12-08-s4-cfb-reference |
| TMDB (films) | ALREADY READ | TMDB_API_KEY, MOVIEDB_DATA | About 40 requests a second | n/a | Its licence does not permit commercial use; its logo and notice are required; nothing may be kept longer than 6 months | with-credit; credit: "This product uses the TMDB API but is not endorsed or certified by TMDB." | Nothing new this round: TMDB alone cannot price box-office or review-score questions (it carries no weekend grosses and no critics' scores), and the 6-month limit rules out a long history (Fuller use waits for an owner decision on the non-commercial clause) |  |
| Gold-API (spot gold, silver, platinum, palladium) | BUILT (reads when its key is found, or keyless) | none (no key) | No key; its page allows several requests a second | 8/min, 120/day | Commercial use always permitted; no credit clause. The operator and its price sources are not named and it gives no accuracy guarantee | yes | Spot metals where the site had only futures; shown as a cross-check, labelled with its source |  |
| NASA GISTEMP (global monthly temperature) | BUILT (reads when its key is found, or keyless) | none (no key) | One small file | own cadence | US government work; credit NASA GISS/GISTEMP | with-credit; credit: "NASA GISS / GISTEMP v4" | The file global-temperature questions settle on, kept with every revision from now (NASA rewrites past months and keeps no vintages) | 2026-12-08-s4-global-temperature |
| Copernicus Climate Pulse (ERA5 daily global mean) | BUILT (reads when its key is found, or keyless) | none (no key) | One 1.2 MB file | own cadence | Copernicus products are free to use with visible credit to the Copernicus programme | with-credit; credit: "Generated using Copernicus Climate Change Service information" | A daily read on the month in progress, two days behind, for the same questions | 2026-12-08-s4-global-temperature |
| EIA weekly retail gasoline and diesel | BUILT (reads when its key is found, or keyless) | EIA_API_KEY, EIA_API_Key | Free key, already held | own cadence | Public domain; EIA named as the source | with-credit; credit: "Source: U.S. Energy Information Administration" | Regular gasoline and diesel US averages each Monday, stored with their release time (before: read through FRED and not stored) | 2026-12-08-s4-eia-retail-gasoline |
| Deribit, Hyperliquid and Kraken Futures funding history | BUILT (reads when its key is found, or keyless) | none (no key) | Public endpoints; one request at a time per venue | own cadence | The venues' public market-data endpoints, already read by the site | yes | Daily funding back to each venue's start for BTC and ETH, so the carry tests already registered (sig-04) have history |  |
| NOAA National Blend of Models, probabilistic bulletin (NBP) | BUILT (reads when its key is found, or keyless) | none (no key) | NOAA open data; small byte ranges of a 20-35 MB file | own cadence | US government work, free for any use | yes | The 10th, 50th and 90th percentile of each station's daily high and low, beside the blend's single figure | 2026-12-08-s4-nbm-percentiles |
| World Bank Pink Sheet (monthly commodity prices) | ALREADY READ | none (no key) | One workbook a month | n/a | CC BY 4.0, commercial use included, credit required | with-credit; credit: "World Bank Commodity Price Data (The Pink Sheet)" | Already read by the Commodities tab since 2026-12-07 (fertilisers and minerals included); nothing new to build |  |
| OpenWeatherMap (5-day forecast) | BUILT, OFF until a key is found | OPENWEATHERMAP_API_KEY, OPENWEATHER_API_KEY | Free: 60 calls a minute, 1,000,000 a month | 48/min, 40/day | Open licence (ODbL), commercial use permitted, credit required | with-credit; credit: "Weather data provided by OpenWeather" | A third forecast of each settlement station's daily high and low, as a candidate model input only | 2026-12-08-s4-extra-forecasts |
| WeatherAPI.com (3-day forecast) | BUILT, OFF until a key is found | WEATHERAPI_KEY, WEATHERAPI_API_KEY | Free: 100,000 calls a month, 3 forecast days | 40/day, 80000/month | Free for commercial use; free users credit WeatherAPI.com by name; forecasts kept at most 24 hours | with-credit; credit: "Powered by WeatherAPI.com" | Another forecast of the stations' daily high and low, candidate input only (Its 24-hour limit on keeping forecasts means only the forecast error, not the forecast, is kept for the test) | 2026-12-08-s4-extra-forecasts |
| Visual Crossing (timeline forecast) | BUILT, OFF until a key is found | VISUALCROSSING_API_KEY, VISUAL_CROSSING_API_KEY | Free: 1,000 records a day | 40/day | Commercial use allowed on the free plan with credit; raw data may be shown to the public only where it is not readily exportable. Keyless use is not defined on its pages, so a key is required | with-credit; credit: "Weather data by Visual Crossing" | Another forecast of the stations' daily high and low, candidate input only | 2026-12-08-s4-extra-forecasts |
| Marketstack (end-of-day prices, world exchanges) | BUILT, OFF until a key is found | MARKETSTACK_API_KEY, MARKETSTACK_ACCESS_KEY | Free: 100 requests a month, end of day only, 1 year of history | 3/day, 80/month | Its pricing page labels the Free plan "Non-Commercial Use"; the first plan with commercial use is Basic, $9.99 a month for 10,000 requests | with-credit; credit: "Marketstack, end of day" | End-of-day prices for foreign listings no other allowed source covers (Built because the owner asked for it; whether the free plan fits this site is the open question "is the site non-commercial?") |  |
| Open-Meteo | ALREADY READ | none (no key) | Free: under 10,000 calls a day, 5,000 an hour, 600 a minute | n/a | "You may only use the free API services for non-commercial purposes"; sites with subscriptions or advertisements count as commercial | with-credit; credit: "Weather data by Open-Meteo.com (CC BY 4.0)" | Already read. The licence line is an owner decision: is the site non-commercial? |  |
| Alpha Vantage | ALREADY READ | ALPHA_VANTAGE_API_KEY, ALPHAVANTAGE_API_KEY, Alphaadvantage_API_Key | Free: 25 requests a day | n/a | Free keys are for personal, non-commercial use unless agreed in writing | no | Already read for the earnings calendar. Same owner question |  |
| Tomorrow.io | HOLD (owner decision) | TOMORROW_API_KEY, TOMORROWIO_API_KEY | Free limits not read on its own page (its help site answered 403) | n/a | Commercial use is prohibited for self-made (free) accounts; storing the feed is barred | no | One more forecast; three allowed ones are built instead |  |
| Xweather | HOLD (owner decision) | XWEATHER_CLIENT_ID, XWEATHER_CLIENT_SECRET | Free developer tier: 15,000 accesses a month | n/a | The developer tier is for non-commercial use only | no | One more forecast |  |
| OilPriceAPI | HOLD (owner decision) | OILPRICEAPI_KEY, OIL_PRICE_API_KEY | Free: 50 requests a day, latest prices only | n/a | Third-party prices are for internal use only; no plan allows showing them publicly. Only its EIA series are public domain, and the site reads EIA directly | no | Nothing that may be shown; no EU carbon code was found in its list |  |
| Metals-API and Commodities-API | SKIPPED | METALS_API_KEY, COMMODITIES_API_KEY | 50 calls once, then paid from $19.99 a month | n/a | The free plan may not be used for any commercial or public use | no | Spot metals, which Gold-API covers without a key |  |
| Massive (formerly Polygon.io) | HOLD (owner decision) | MASSIVE_API_KEY, POLYGON_API_KEY | Free Stocks Basic: about 5 calls a minute, 2 years of history | n/a | Free and paid individual plans are for personal, non-commercial, non-business use | no | Minute history and delisted tickers, for research only if the owner accepts the personal-use terms |  |
| SiftingIO | HOLD (owner decision) | SIFTING_API_KEY, SIFTINGIO_API_KEY | Free: 10,000 calls a month per market, 5 symbols | n/a | Its terms page did not serve; its data sources are not named | no | A price cross-check of unknown accuracy |  |
| Tradier (option chains) | HOLD (owner decision) | TRADIER_API_TOKEN, TRADIER_SANDBOX_TOKEN | Needs a Tradier brokerage account; sandbox data is 15 minutes delayed | n/a | Market data may not be passed on to anyone without their own Tradier account; its API pages could not be read (404) | no | Option chains, for a research-only implied-move test if the owner opens an account and accepts those terms |  |
| EODHD | HOLD (owner decision) | EODHD_API_KEY | Free: 20 calls a day, 1 year of history | n/a | Personal plans may not display or redistribute the data; a public site needs a commercial plan priced on request | no | Spot checks of delisted and foreign tickers |  |
| USDA FAS export sales | HOLD (owner decision) | USDA_FAS_API_KEY, API_DATA_GOV_KEY | Free api.data.gov key | n/a | Not read: usda.gov answered 403 to an earlier builder, so its pages were not asked again | n/a | Weekly export sales for grains and oilseeds; the owner or the deployed server would have to read the documentation first |  |
| IMF Primary Commodity Prices | HOLD (owner decision) | none (no key) | Monthly | n/a | Not read: www.imf.org refused the site earlier, and the site does not go around a refusal by another IMF address | n/a | Monthly indices the World Bank Pink Sheet largely covers |  |
| TheSportsDB | HOLD (owner decision) | THESPORTSDB_KEY | Free key: 30 requests a minute, 1 to 15 rows an answer | n/a | The free key is for developing and testing; commercial apps and services need the $20-a-month plan | no | Schedules across sports; the free key's row caps cannot carry a schedule anyway |  |
| API-Sports | HOLD (owner decision) | API_SPORTS_KEY | Not read | n/a | Its site answered 403 to the builder's reading of its documentation, so nothing was read and nothing is built | n/a | Unknown: nothing about it could be read |  |
| API-Ninjas (NFL) | HOLD (owner decision) | API_NINJAS_KEY | Free: 3,000 calls a month | n/a | Free tier: commercial use "No"; output may not be made available to any third party | no | Schedules and standings the site already has from nflverse; no injuries or odds endpoint |  |
| GridIron Data (NFL) | HOLD (owner decision) | GRIDIRON_API_KEY | Free: 250 requests a month on its pages (its change log is reported to say 50) | n/a | Data may not be used in a product that earns money without its commercial licence ($49 a month) | no | Per-player injury status and last week's stats |  |
| MySportsFeeds | HOLD (owner decision) | MYSPORTSFEEDS_API_KEY | Free on request | n/a | Free access is for personal, private use | no | Box scores and injuries: the best box-score source if the site counts as personal |  |
| SportsDataIO | HOLD (owner decision) | SPORTSDATAIO_API_KEY | 30-day trial | n/a | Trial data is scrambled and may not be used for analysis or display | no | Nothing usable |  |
| Benzinga APIs | HOLD (owner decision) | BENZINGA_API_KEY | Trial keys | n/a | Its API page answered 403; a trial key would go dark. Alpaca's news (owner key) already carries Benzinga headlines | n/a | Analyst ratings and calendars would need a paid plan |  |
| Financial Modeling Prep | HOLD (owner decision) | none (no key) | Not read | n/a | Refused host: never contacted | n/a | Nothing until the owner clears the refusal |  |
| Nasdaq Data Link | HOLD (owner decision) | NASDAQ_DATA_LINK_API_KEY | Not read | n/a | Nasdaq's own service; api.nasdaq.com refused the site on 2026-12-08 and the site does not go around a refusal | n/a | Open macro and futures datasets |  |
| Philadelphia Fed Survey of Professional Forecasters | SKIPPED | none (no key) | Quarterly workbooks | n/a | No reuse wording; "Copyright 2026. All rights reserved."; cite and link | with-credit | Vintage macro references. Not built this round: the files are Excel workbooks only and the reader is left for the next round |  |

## Stage 1's top 15, as built or deferred

| # | Stage 1 item | This round |
|---|---|---|
| 1 | NBM probabilistic text (NBP) | Built (`feed:s4-nbm-nbp`, test s4-nbm-percentiles). Verified first: the bucket holds `blend_nbptx` for cycles 00/01/07/12/13/19; the NBS reader did not parse it. |
| 2 | GISTEMP + ERA5 daily | Built (both; test s4-global-temperature). |
| 3 | EIA weekly retail gasoline/diesel | Built (API v2, stored with release times; test s4-eia-retail-gasoline). Before: read through FRED (GASREGW), not stored. |
| 4 | Deribit/Hyperliquid/Kraken funding history | Built for perpetual funding (three venue readers). Deribit EXPIRED dated futures not built: the docs do not say expired names are accepted, and it was not tested. |
| 5 | Philadelphia Fed SPF / ADS | Not built: Excel workbooks only; left for the next round (needs the xlsx sheet reader the Pink Sheet uses). |
| 6 | Chicago Fed unemployment forecast | Deferred (advantage map narrowed stage 2). |
| 7 | Fed calendar | Deferred. |
| 8-15 | Zillow, Taiwan revenue, LAMP, Macau, SCE/ACM, ENSO, careers feeds, Revelio | Deferred by the advantage map ("defer Macau/Zillow/Taiwan/ENSO/careers"); LAMP's archive host (vlab.noaa.gov) is refused. |

## Owner decisions this table raises

1. **Is the site non-commercial?** One answer decides: Open-Meteo (already read), Alpha Vantage (already read), TMDB
   (already read; its licence bars commercial use), Marketstack free (built, off), Massive, EODHD, Tomorrow.io, Xweather,
   API-Ninjas, TheSportsDB, GridIron Data, MySportsFeeds.
2. **Synoptic**: its terms limit public data to internal use and its open tier is for .edu accounts. The reader keeps the
   readings for research and shows nothing. To show them: written consent from Synoptic, or a commercial plan.
3. **Marketstack**: the free plan is labelled "Non-Commercial Use"; Basic is $9.99 a month (10,000 requests, commercial
   use). Save MARKETSTACK_API_KEY to switch the reader on; no purchase was made.
4. **BALLDONTLIE paid tier**: injuries, box scores and odds (the NFL desk's missing box-score source) need ALL-STAR
   ($9.99 a month per league) or GOAT ($39.99). Its terms allow commercial use and display.
5. **Tradier**: needs a brokerage account, and its data may not be passed on to anyone without their own account, so
   it could only ever be research-only.
6. Free keys the owner could create now (terms allow a public site, with credit): OpenWeatherMap, WeatherAPI.com,
   Visual Crossing.
7. Holds that stay holds: FMP (refused), Nasdaq Data Link (Nasdaq refused), IMF PCP (www.imf.org refused), API-Sports
   (refused), Benzinga (trial; refused), USDA FAS (usda.gov not asked), SportsDataIO (scrambled trial data).


---

# Appendix A: sports and film APIs (quotes and addresses)

## S4 — sports / film API providers: terms and technical facts

Read 2026-12-08 with WebFetch, docs/pricing/terms pages only. No account, key, or keyed endpoint touched.

Caveat on quotes: WebFetch returns the page through a small summarising model. Quoted strings below are as that tool relayed them (some are clipped mid-sentence). Re-read the cited URL before pasting any quote into a legal ledger. Anything tagged SECOND-HAND or NOT READ did not come from the provider's own page.

---

### 1. BALLDONTLIE

URLs read
- https://docs.balldontlie.io/ — 200 (159k chars, read in 2 chunks)
- https://www.balldontlie.io/ — 200
- https://www.balldontlie.io/terms.html — 200
- https://nfl.balldontlie.io/ — 200 (268k chars, read in 3 chunks)
- WNBA / NCAAB / NCAAF docs: NOT READ (not linked in the text returned).

Quotes
- Commercial use (terms.html §6 "Permitted Use of Data; No Approval Required"): "You may use Data you lawfully obtain for any lawful personal or commercial purpose, subject to these Terms."
- Display / redistribution (§6): "Permitted uses include free or paid apps, displaying stats alongside your own projections, media and livestreams," ...; "This includes copying, caching, storing, archiving, modifying, combining, analyzing, publishing, displaying, distributing," ...; "These Terms impose no fixed retention or deletion deadline for lawfully obtained Data."
- The one carve-out (§6): "You may not use Data to build or operate a sports-data API or equivalent data feed that serves as a substitute" ...
- Attribution (§6): "No attribution, case-by-case review, written confirmation, separate commercial license from us, or additional" ... (i.e. none required)
- Keys (§5): "API keys and account credentials may not be shared, sold, transferred, or distributed to third parties except as" ...
- Rate limits (§7 prohibited): "bypass security controls, evade rate limits or subscription restrictions, or gain unauthorized access to the Services;"
- Termination (§17): "We may suspend or terminate your access to the Services at our sole discretion, without prior notice,"
- Quota (docs + homepage): Free 5 req/min, ALL-STAR 60 req/min ($9.99/mo), GOAT 600 req/min ($39.99/mo). Homepage: "ALL-STAR and GOAT pricing is per league." ALL-ACCESS $299.99/mo all leagues. NFL docs: during a 7-day trial requests are capped at 5 req/min. Free plan row on the homepage shows "Leagues: 1".

Technical facts
- Base: `https://api.balldontlie.io`. Auth: `Authorization: YOUR_API_KEY` (raw key, no "Bearer").
- NBA prefix `/v1/...` (also `/nba/v1/...`); odds at `/v2/odds` (also `/nba/v2/...`). NFL prefix `/nfl/v1/...`.
- WNBA `/wnba/v1`, NCAAB `/ncaab/v1`, NCAAF `/ncaaf/v1`: SECOND-HAND (my memory; not read).
- Pagination: cursor. `?cursor=<meta.next_cursor>&per_page=` (default 25, max 100). Response `{data:[...], meta:{next_cursor, per_page}}`. `next_cursor` omitted at the end.

NBA tier gating (docs.balldontlie.io)
- Free: Teams, Players, Games.
- ALL-STAR adds: Game Player Stats (`/v1/stats`), Active Players, Player Injuries.
- GOAT adds: Season Averages, Team Season Averages, advanced/tracking stats, Box Scores (`/v1/box_scores`, `/v1/box_scores/live`), Lineups, Shot Charts, Team Standings, Leaders, Betting Odds, Player Props, DFS, Contracts, Plays, Win Probabilities.

NBA shapes
- `GET /v1/games` (and `/v1/games/<ID>`): `id, date, season, status, status_state, period, time, postseason, postponed, home_team_score, visitor_team_score, datetime, home_q1..home_q4, home_ot1..home_ot3, home_timeouts_remaining, home_in_bonus, visitor_q1..visitor_q4, visitor_ot1..visitor_ot3, visitor_timeouts_remaining, visitor_in_bonus, ist_stage, home_team{}, visitor_team{}`; team = `id, conference, division, city, name, full_name, abbreviation`.
- `GET /v1/player_injuries` (params `cursor, per_page, team_ids, player_ids`): `player{id, first_name, last_name, position, height, weight, jersey_number, college, country, draft_year, draft_round, draft_number, team_id}, return_date, description, status`.
- `GET /v1/standings?season=` (required): `team{}, conference_record, conference_rank, division_record, division_rank, wins, losses, home_record, road_record, season`.
- `GET /v1/leaders?stat_type=&season=` (+ `season_type`): `player{}, value, stat_type, rank, season, games_played`.
- `GET /v2/odds` (need `dates` or `game_ids`; `cursor, per_page`): `id, game_id, vendor, deeplinks{event{url,url_template}, selections{}}, spread_home_value, spread_home_odds, spread_away_value, spread_away_odds, moneyline_home_odds, moneyline_away_odds, total_value, total_over_odds, total_under_odds, updated_at`. Opening odds `/nba/v2/odds/opening` (GOAT).
- `GET /v2/odds/player_props?game_id=`: `id, game_id, player_id, vendor, deeplinks, prop_type, line_value, market{type, odds | over_odds, under_odds}, updated_at`.

NFL tier gating (nfl.balldontlie.io)
- Free: Teams, Players, Games.
- ALL-STAR adds: Player Injuries, Active Players, Team Standings, Snap Counts, Stats, Season Stats, Team Stats, Team Season Stats.
- GOAT adds: Advanced rushing/passing/receiving, Plays, Betting Odds, Player Props, DFS / Fantasy, Player Designations, Team Roster.

NFL paths and shapes
- `/nfl/v1/teams`, `/teams/<ID>`, `/teams/<ID>/roster`, `/players`, `/players/<ID>`, `/players/active`, `/player_injuries`, `/player_designations`, `/games`, `/games/<ID>`, `/stats`, `/season_stats`, `/standings`, `/team_stats`, `/team_season_stats`, `/snap_counts`, `/advanced_stats/{rushing|passing|receiving}`, `/plays`, `/odds`, `/odds/opening`, `/odds/player_props`, `/odds/player_props/opening`, `/fantasy/...`.
- games: `id, visitor_team{}, home_team{}, summary, venue, updated_at, week, date, season, postseason, status, status_state (scheduled|in_progress|final|postponed|canceled|delayed|suspended|abandoned|unknown), home_team_score, home_team_q1..q4, home_team_ot, visitor_team_score, visitor_team_q1..q4, visitor_team_ot`; team = `id, conference, division, location, name, full_name, abbreviation`.
- player_injuries: `player{id, first_name, last_name, position, position_abbreviation, height, weight, jersey_number, college, experience, age, team{}}, status, comment, date`.
- standings (no `meta`): `team{}, win_streak, points_for, points_against, playoff_seed, point_differential, overall_record, conference_record, division_record, wins, losses, ties, home_record, road_record, season`.
- odds `GET /nfl/v1/odds` (params `season`+`week` together, `season_types[]` 1/2/3, `game_ids[]`, `cursor`, `per_page`): same field set as NBA odds.

---

### 2. CollegeFootballData (CFBD)

URLs read
- https://collegefootballdata.com/ — 200
- https://collegefootballdata.com/api-tiers — 200 (detailed comparison table was cut off; tier cards read)
- https://collegefootballdata.com/terms — 200
- https://api.collegefootballdata.com/api-docs.json — 200 (OpenAPI, 285k chars, 3 chunks)

Quotes (terms)
- Commercial: "Commercial use is permitted." / "Your subscription tier determines your API usage quota, not whether you may use the API commercially." / §3 "Standard API tiers provide the same commercial-use rights."
- Display (§4): "display reasonable portions of factual API Data as part of a larger product;"
- Redistribution (§5, prohibited): "sell, sublicense, publish, or provide API Data as a standalone dataset or bulk download;"
- Attribution (§6): "Attribution is appreciated but not required." / "When practical, we recommend "Data provided by CollegeFootballData.com.""
- Quota (§3): "Requests to CFBD and CBBD count against the same shared quota pool for your subscription tier." / "Exceeding the shared quota or another usage restriction may result in temporary or permanent suspension of access."
- Keys (§2): "API keys are non-transferable and may be used only by the individual or organization to whom they are issued." / "You may not give third parties direct or programmatic access to your key or to stored raw API responses."
- (§4) "Scraping, excessive polling, or activity that degrades the Services is prohibited."

Tiers (api-tiers; calls per month, shared CFB + CBB)
- Free 1,000 · Academic 3,000 (.edu/.ac.uk) · Tier 1 $1 5,000 · Tier 2 $5 30,000 · Tier 3 $10 75,000 · Tier 4 $15 125,000 · Tier 5 $20 200,000 · Tier 6 $30 500,000.
- Free card: core endpoints, historical data, team/player stats, recruiting, betting lines, advanced metrics (EPA, PPA, win probability).
- Tier 1 adds: opponent-adjusted metrics (the `/wepa/...` paths), weather, live scoreboard. Tier 2 adds live play-by-play. Tier 3 adds GraphQL.
- "Every API key and tier covers college football and college basketball, with one shared monthly call limit."

Technical facts (OpenAPI)
- Server `https://api.collegefootballdata.com/`. Auth: HTTP bearer — `Authorization: Bearer <key>` ("CollegeFootballData API key supplied as a bearer token.").
- Only `/games/weather` carries "Requires Patreon." in the spec among the eight paths asked about. `/ratings/sp`, `/ratings/elo`, `/ratings/fpi`, `/ratings/srs`, `/lines`, `/stats/season`, `/metrics/wp/pregame` have no Patreon note → free tier (consistent with the tier card).
- `/ratings/sp` (`year` or `team`) → TeamSP: `year, team, conference, rating, ranking, secondOrderWins, sos, offense{pace, runRate, passingDowns, standardDowns, passing, rushing, explosiveness, success, rating, ranking}, defense{havoc{db, frontSeven, total}, passingDowns, standardDowns, passing, rushing, explosiveness, success, rating, ranking}, specialTeams{rating}`.
- `/ratings/elo` (`year, week, seasonType, team, conference`; all optional) → TeamElo: `year, team, conference, elo`.
- `/ratings/fpi` (`year` or `team`, `conference`) → TeamFPI: `year, team, conference, fpi, resumeRanks{gameControl, remainingStrengthOfSchedule, strengthOfSchedule, averageWinProbability, fpi, strengthOfRecord}, efficiencies{specialTeams, defense, offense, overall}`.
- `/ratings/srs` (`year` or `team`, `conference`) → TeamSRS: `year, team, conference, division, rating, ranking`.
- `/lines` (`gameId` or `year`; `seasonType, week, team, home, away, conference, provider`) → BettingGame: `id, season, seasonType, week, startDate, homeTeamId, homeTeam, homeConference, homeClassification, homeScore, awayTeamId, awayTeam, awayConference, awayClassification, awayScore, lines[]`; GameLine: `provider, spread, formattedSpread, spreadOpen, overUnder, overUnderOpen, homeMoneyline, awayMoneyline`.
- `/metrics/wp/pregame` (`year, week, seasonType, team`; all optional) → `season, seasonType, week, gameId, homeTeam, awayTeam, spread, homeWinProbability`.
- `/games/weather` (Patreon; `year` or `gameId`, `seasonType, week, team, conference, classification`) → `id, season, week, seasonType, startTime, gameIndoors, homeTeam, homeConference, awayTeam, awayConference, venueId, venue, temperature, dewPoint, humidity, precipitation, snowfall, windDirection, windSpeed, pressure, weatherConditionCode, weatherCondition`.
- `/stats/season` (`year` or `team`, `conference, startWeek, endWeek`) → TeamStat[] (field names NOT READ; from memory `season, team, conference, statName, statValue` — SECOND-HAND).

---

### 3. TMDB

URLs read
- https://www.themoviedb.org/api-terms-of-use — 200
- https://developer.themoviedb.org/docs/faq — 200
- https://developer.themoviedb.org/docs/rate-limiting — 200
- https://developer.themoviedb.org/reference/discover-movie — 200
- https://developer.themoviedb.org/reference/movie-details — 200
- /reference/movie-release-dates: NOT READ (host budget spent).

Quotes
- Commercial (terms §2.A): "The license in Paragraph 1.A above does not permit any commercial use of TMDB, the TMDB APIs, or TMDB Content." / commercial use "is only permitted under a separate written agreement between You and TMDB."
- FAQ: "Our API is free to use for non-commercial purposes as long as you attribute TMDB as the source of the data and/or images." / "Your project is considered commercial if the primary purpose is to create revenue for the benefit of the owner." (licensing: sales@themoviedb.org)
- Attribution (terms §3): "You must use the TMDB logo to identify Your use of TMDB, the TMDB APIs, or TMDB Content." Notice: "This [website, program, service, application, product] uses TMDB and the TMDB APIs" "but is not endorsed, certified, or otherwise approved by TMDB." Logo must be "less prominent than the logos or marks that primarily describe or identify Your Application." FAQ version: "This product uses the TMDB API but is not endorsed or certified by TMDB."
- Caching (§1.C, prohibited): "Cache, for longer than 6 months, any information obtained through or from TMDB or the TMDB APIs."
- Redistribution (§1.C, prohibited): "Sell, lease, or sublicense the TMDB APIs, access to the TMDB APIs, or TMDB Content." / "Make derivatives of the TMDB APIs or TMDB Content."
- Rate limit (rate-limiting doc): "we have disabled the original API rate limiting (40 requests every 10 seconds.)" / "They sit somewhere in the 40 requests per second range." / "respect the `429` if you receive one."

Technical facts
- Base `https://api.themoviedb.org/3`. Auth `Authorization: Bearer <read access token>` (the `?api_key=` v3 query form is SECOND-HAND, not on the pages read).
- `GET /discover/movie`: `primary_release_date.gte`, `primary_release_date.lte` (YYYY-MM-DD), `release_date.gte/.lte`, `primary_release_year`, `year`, `region`, `with_release_type` (1–6, `,` AND / `|` OR), `sort_by` (default `popularity.desc`; also `revenue.*`, `primary_release_date.*`, `vote_average.*`, `vote_count.*`, `title.*`, `original_title.*`), `page`. results[]: `adult, backdrop_path, genre_ids, id, original_language, original_title, overview, popularity, poster_path, release_date, title, video, vote_average, vote_count`.
- `GET /movie/{movie_id}` (`append_to_response` comma list, 20 max; `language`): `budget, revenue, popularity, vote_average, vote_count, release_date, status, runtime, imdb_id, genres, title, original_title, production_companies, production_countries, belongs_to_collection, origin_country, ...`.
- `GET /movie/{movie_id}/release_dates` → `results[]{iso_3166_1, release_dates[]{certification, iso_639_1, note, release_date, type}}`: SECOND-HAND (memory; reachable via `append_to_response=release_dates`).

---

### 4. TheSportsDB

URLs read
- https://www.thesportsdb.com/documentation — 200
- https://www.thesportsdb.com/pricing — 200
- https://www.thesportsdb.com/docs_terms_of_use.php — 200
- https://www.thesportsdb.com/free_sports_api — 200

Quotes
- Free key (documentation): "The current free API key is: `123`" ("3" not mentioned).
- Free use (terms): "You may use the free API to look up data and artwork while developing and testing your projects."
- Commercial (terms): "Commercial apps and services that use TheSportsDB API data require a Small Business subscription." ($20/mo) / "Publishing an app that uses the API on an app store requires the paid plan appropriate to the app's use."
- Display (terms, under the paid plan): "You may display API data to your users and monetise your app under this plan,"
- Redistribution: "You cannot resell our API in any way without specific permission." / "You can scrape, copy and modify content returned from the API using the official end points,"
- Attribution: "We do not require attribution for TheSportsDB API data,"
- Caching: "You may import data from our official API endpoints and store it locally," / "Your use of cached data is subject to the same subscription plan,"
- Artwork: "Artwork marked unknown must not be used in app store submissions or publicly,"
- Rate: Free "30 requests per minute", Premium ($9) "100 requests per minute", Business ($20) "120 requests per minute". "You will recieve a "429" http header if you breach the limit,"
- Premium-only: "V2 is only for premium subscribers and will be the only version developed going forward." Livescores are V2 only. free_sports_api: "$9 monthly supporters get a dedicated production API key as well as access to the V2 API".
- Not stated anywhere read: an explicit yes/no on a non-commercial public website using key 123. Terms frame free as development/testing.

Technical facts
- v1 base `https://www.thesportsdb.com/api/v1/json/{key}/...`; v2 `https://www.thesportsdb.com/api/v2/json/...` (premium; header auth — NOT READ).
- `eventsnextleague.php?id=<leagueId>` (free returns 1 row / premium 20)
- `eventspastleague.php?id=<leagueId>` (1 / 20)
- `eventsseason.php?id=<leagueId>&s=2014-2015` (15 / 3000)
- `eventsday.php?d=YYYY-MM-DD` (3 / 1500)
- `lookuptable.php?l=<leagueId>&s=2020-2021` (5 / 100; "Limited to featured soccer leagues ONLY.")
- Free row caps make the free key nearly useless for full schedules.

---

### 5. API-Sports — REFUSED

- https://api-sports.io/documentation/nfl/v1 — 403
- https://api-sports.io/pricing — 403 (sent in the same batch)
- Stopped. No other route tried (no api-football.com, no dashboard, no archive).
- NOT READ / SECOND-HAND only (search-result snippet of an api-football.com post, plus memory): free plan 100 requests/day per API; header `x-apisports-key`; hosts `v1.american-football.api-sports.io`, `v2.nba.api-sports.io` / `v1.basketball.api-sports.io`; free plan restricted to a limited set of seasons. Terms on commercial use / display / attribution: not found. Treat every item here as unverified.

---

### 6. API-Ninjas

URLs read
- https://api-ninjas.com/pricing — 200
- https://api-ninjas.com/api — 200
- https://api-ninjas.com/tos — 200
- https://api-ninjas.com/api/american-football — 200

Quotes
- Pricing table: Free = 3,000 API calls per month; "Commercial use" row = "No"; "100 API calls per hour." Developer $39/mo 100,000; Business $99/mo 1,000,000; Professional $199/mo 10,000,000. "All paid plans (Developer, Business, Professional, Enterprise) are premium plans."
- TOS §3.1 (free plan): "you may use the Services and Output solely for personal, non-commercial purposes" and may not "share, distribute, or make available any Output or content from the Services to any third party in any form"
- Attribution: none required; §5.4 bars using their branding without consent.
- Limits (§1): "the maximum number of API Requests and other restrictions applicable to your Subscription Plan"

Technical facts
- Base `https://api.api-ninjas.com/v1/`, header `X-Api-Key`.
- `/americanfootballgames` (`league` nfl|ncaaf, `date`, `team`, `season`, `season_type`, `status`, `game_id`, `offset`; `limit` premium only): `game_id, league, sport, season, season_label, season_type, week, event, conference_game, date, start_time, status, status_detail, period, clock, home_team, away_team, home_score, away_score, period_scores, decided_in, winner, venue, neutral_site, original_date, updated_at`.
- `/americanfootballstandings` (`league, season, conference, division, subdivision, poll, week`), `/americanfootballteams`, `/americanfootballplayers`.
- Free: live in-game values masked ("This field is for premium subscribers only."), current season only. No injuries or odds endpoint.
- Other sports: `/api/basketball`, `/api/baseball`, `/api/football` (soccer), `/api/hockey`.

---

### 7. GridIron Data — found

URLs read
- https://www.gridirondata.com/ — 200
- https://www.gridirondata.com/pages/docs.html — 200
- https://www.gridirondata.com/pages/terms.html — 200
- Commercial licence page (pages/commercial-license.html): NOT READ.

Operator: "Built and run by Aaron VanSledright at 45Squared." Footer 45Squared LLC, Chicago, IL.

Quotes
- Quota: Free "250 requests/month", 10 req/min, no card. Basic $9/mo or $59/yr, 5,000/mo, 30/min. Pro $29/mo or $249/yr, 50,000/mo, 100/min. Pro + Commercial $49/mo or $490/yr.
  - Conflict: search snippets of the vendor's own changelog / free-tier page say 50 requests/month since 2026-09-28 (SECOND-HAND, pages not read). Homepage and docs read today both say 250.
- Commercial (terms §5, prohibited): use of data "in a product that earns money without a commercial license." §10: "Commercial use is governed by the Commercial License." §6: Pro + Commercial covers "companies under USD $250,000 in yearly revenue,"
- Redistribution (§5): "Resell or redistribute API data without authorization."
- Rate (§5/§6): "Circumvent rate limits or usage quotas." / "Exceeding rate limits may result in temporary throttling."
- Attribution: none in the terms. Display: not addressed directly in the terms; homepage says projections may be shown in your app with Pro + Commercial.

Technical facts
- Base `https://api.gridirondata.com/api/v1`, header `x-api-key`. OpenAPI at `/openapi.json` (not read).
- Free: `GET /players`, `/players/search`, `/players/{player_id}` (profile + `injury_status`), `/projections/{week}` (current week only), `/stats/{player_id}/{season}` (last completed week only).
- Basic adds all weeks, `/schedule` (no odds), `/byes`, `/news/...`, `/snaps`, `/matchups`. Pro adds `/injuries/changes`, `/depth-charts`, `/inactives`, `/props`, `/defense`, odds on `/schedule`.
- Player: `player_id, player_name, position, team, espn_player_id, ids{gsis,pfr,pff,nfl,espn,sleeper}, injury_status, injury_status_raw, available`.
- Schedule odds (Pro): `odds{provider, spread_home, over_under, home_moneyline, away_moneyline, implied_home_points, implied_away_points, captured_at}`.
- It is a fantasy/player API: no team standings or game-scores feed on the free plan.

---

### 8. MySportsFeeds

URLs read
- https://www.mysportsfeeds.com/ — 200
- https://www.mysportsfeeds.com/feed-pricing/ — 200
- https://www.mysportsfeeds.com/terms-use/ — 200 (site terms only; no API licence text)
- https://www.mysportsfeeds.com/faq/ — 200

Quotes
- Homepage: "Affordable and FREE options for API access for personal/private use also available." / "It's even free for limited personal/private use!"
- Pricing: "If you're researching for your own use, betting, etc." → "Contact us to start your free trial." / "If you qualify, you will be provided with even lower personal pricing for individual use."
- FAQ: "Our costs are covered by our commercial subscribers." / "we don't charge for historical data."
- The exact phrase "non-commercial" was NOT FOUND on the four pages read; the wording is "personal/private use". No attribution or rate-limit clause found.

---

### 9. SportsDataIO

URLs read
- https://sportsdata.io/free-trial — 200
- https://sportsdata.io/developers/getting-started — 200

Quotes
- "The scrambled free trial lets developers check response structures, fields, and integration code using scrambled data."
- "Scrambled but structurally identical data for exploring the API and building integration code."
- "Player names, scores, and stats are scrambled — realistic but not real"
- "Data is not real — cannot be used for analysis or display"
- "Small daily call limit" / "All endpoints and all 13 sports available" / 30-day trial, "instant access, no credit card required."
- "Production access is only available as part of a commercial licensing discussion with our Sales team"
- "Last season only": NOT FOUND as a statement; the trial form has a checkbox "I need access to historical data beyond the previous season," which implies it. "Personal use" wording: NOT FOUND.
- Header `Ocp-Apim-Subscription-Key`: SECOND-HAND (not on pages read).


---

# Appendix B: weather, commodities and public files (quotes and addresses)

## S4: provider terms + technical facts (weather, commodities, keyless files)

Read 2026-12-08/09 (UTC). Pages were read through WebFetch (a small model extracts text, so quotes are short excerpts as that tool returned them; re-check wording before putting any in legal copy). Raw files/PDFs were read directly. "Second-hand" = from a search summary, not read on the provider's page. No accounts, no keys, no keyed API calls.

Hosts that refused: support.tomorrow.io (403), data.worldbank.org (403). 404s: xweather.com/pricing/weather-api, openweathermap.org/licensing, climate.copernicus.eu/climate-pulse, philadelphiafed.org/terms-of-use. JS-only/no content: pulse.climate.copernicus.eu, commodities-api.com home + pricing.

---

### 1. Synoptic Data

URLs read
- https://synopticdata.com/pricing/ (200)
- https://synopticdata.com/pricing/open-access-pricing/ (200)
- https://synopticdata.com/tcs (200) "Terms and Conditions", updated November 2026
- https://docs.synopticdata.com/services/time-series (200)
- https://docs.synopticdata.com/services/latest (200)
- https://docs.synopticdata.com/services/statistics (200)
- https://docs.synopticdata.com/services/api-performance-and-limits (200)

Quotes
- Commercial tier is for "start up companies, large corporations, local, state, and federal government" and any for-profit operations (pricing/).
- Open Access eligibility: "members of accredited U.S. educational institutions who register with a valid .edu email address." (open-access-pricing/)
- Open Access limits: "1 simultaneous API response with access to Synoptic's observation network via the standard API."; "Up to 1 year of historical weather observations for your approved geographic region."; "Access is valid for one year and must be renewed annually." (open-access-pricing/)
- Custom requests must "serve a defined non-commercial research purpose." (open-access-pricing/)
- Attribution: "All Open Access participants are asked to credit Synoptic Data in any published output from their research." (open-access-pricing/)
- T&Cs recitals: "free, non-commercial, open access Data Access Service" (tcs)
- T&Cs 2.2(d)(i): "all usage of Public Data Content is limited to internal purposes unless prior written consent is received from Synoptic" (tcs)
- T&Cs 2.2(d)(ii): "a Client may display a map containing Public Data Content for a non-commercial purpose so long as" prior written consent is obtained and "proper attribution to Synoptic is displayed on the Client's website." Attachment A wording: "Data Aggregated by Synoptic" (tcs)
- T&Cs 2.2(d)(iii): if "Synoptic discovers that Public Data Content is being used for any commercial purpose" without consent, access may be terminated (tcs)
- T&Cs 2.3(c)(iii): "Client shall not have the right to redistribute the Restricted Data Content" without written approval (tcs)
- Limits doc: "Our system allows up to 20 requests at a time."; timeseries "limited to 100,000 station-hours per request."; "The Statistics service is limited to 2 million station-hours."; "The Latest service is limited to 75,000 stations"; Open Access: "API Performance can vary widely" (api-performance-and-limits)

Not found on pages read: requests per month, "service units", whether 5-minute ASOS or 1-minute HF-ASOS is in Open Access (open-access page only says networks "not covered by the standard Open Access tier" are case-by-case).

Verdict: Open Access is now an academic (.edu) non-commercial research programme with internal-use-only data; NOT usable for a public dashboard. Commercial contract needed.

Technical facts
- Base: https://api.synopticdata.com/v2 ; auth `token=` query parameter.
- Time series: GET /stations/timeseries?stid=kslc&start=201501030000&end=201501032359&vars=air_temp&token=...
  - `stid` comma list; `start`/`end` = YYYYmmddHHMM, always UTC; `recent` = minutes (instead of start/end); `vars=air_temp`; `units=metric` (default) | `english` with overrides e.g. `english,speed|mph` (so `units=temp|F` style override); `obtimezone=UTC` (default) | `local`; `output=json|csv|xml|geojson` (csv single stid only).
  - Response: SUMMARY{...}, STATION[]{ ..., OBSERVATIONS{ date_time[] ("2015-01-03T00:00:00Z"), air_temp_set_1[] }, QC_FLAGGED }, QC_SUMMARY. Keys follow `<variable>_set_<n>`.
- Latest: GET /stations/latest?token=&stid=&vars=air_temp&units=&within=60&minmax=3&obtimezone=&output=
  - OBSERVATIONS key `{variable}_value_1` = { date_time, value }. `minmax` = "Integer for number of days to show daily minimium and maximum values."
  - SUMMARY: RESPONSE_CODE (1 OK, 2 Zero Results, 200 Authentication failure, 400 Violates a rule of the API), RESPONSE_MESSAGE, NUMBER_OF_OBJECTS, RESPONSE_TIME. Top-level UNITS{}.
- Statistics: GET /stations/statistics?stid=kslc&vars=air_temp&period=day&start=20250101&end=20250131&token=...
  - `period=day|month` (start/end YYYYmmdd or YYYYmm), `statistic=all|min|max|mean|count` (parameter is `statistic`, not `type`), `obtimezone` used "for calculating statistics".
  - Response: STATION[]{ID,STID,NAME,STATUS,STATE,TIMEZONE,PERIOD_OF_RECORD,UNITS,SENSOR_VARIABLES,STATISTICS{air_temp_set_1:[{min,max,mean,count,min_time,max_time,time_period{type,value,timezone}}]}}, SUMMARY{NUMBER_OF_OBJECTS,RESPONSE_CODE,RESPONSE_MESSAGE,VERSION}.

---

### 2. OpenWeatherMap

URLs read
- https://openweathermap.org/price (200)
- https://openweathermap.org/faq (200)
- https://openweathermap.org/licensing (404)

Quotes
- Free: "60 API calls/minute, 1,000,000 calls/month" (price). Included: "Current Weather API", "3-hour Forecast (5 days)", "Air Pollution API", "Weather Maps (15 layers)", "Geocoding API" (price).
- One Call: "1,000 API calls free every day." (shown for One Call v4.0); "One Call 3.0 is also included for compatibility with existing integrations. Soon be deprecated." (price). FAQ: "The first 1,000 API calls per day are free."; "Payment details are required because One Call supports usage beyond the free daily allowance." (faq)
- Licence: "ODbL licence · Commercial use permitted · Attribution required" (price). "All standard API subscriptions support commercial use under the terms of the Open Database Licence (ODbL)." (faq)
- "Attribution is mandatory for subscriptions provided under the Open Database Licence (ODbL), including Free," (faq)
- "Display the following attribution in a visible part of your application:" credit text "Weather data provided by OpenWeather", link https://openweathermap.org, plus the OpenWeather logo (faq)
- CC BY-SA 4.0: not mentioned on either page read.

Verdict: commercial public display allowed on Free under ODbL with visible attribution (text + link + logo). ODbL share-alike applies to derived databases (licence text itself not read here).

Technical facts (not re-read this session; standard): api.openweathermap.org/data/2.5/weather and /forecast with `appid=` (second-hand/from memory, not confirmed on a page today).

---

### 3. WeatherAPI.com

URLs read
- https://www.weatherapi.com/pricing.aspx (200)
- https://www.weatherapi.com/terms.aspx (200)
- https://www.weatherapi.com/docs/ (200)
- https://www.weatherapi.com/docs/forecast-api/ (200)

Quotes
- Free: "100,000 calls a month" ; "3-day forecast, past day of history"; 10 requests/sec (pricing table) (pricing.aspx)
- "100,000 calls a month, free for commercial use." (signup banner)
- "You may access, view and make copies of the data in the API for your personal or commercial use" (terms)
- Free users: "you will credit WeatherAPI.com by name or brand logo as the source of the data." (terms); "On the Free plan, we'd appreciate a link back to WeatherAPI.com." (pricing)
- "You agree not to sell our weather data to any third party." (terms)
- "a single API key/subscription may be used in respect of one online or mobile application/service only" (terms)
- End users: "you must display a clear, conspicuous, and intelligible disclaimer to those end users" (terms)
- Caching: "current conditions data — maximum 60 minutes; forecast data — maximum 24 hours; historical data — no restriction." (terms)

Verdict: commercial display allowed on Free; must credit WeatherAPI.com by name/logo, show an end-user disclaimer, respect cache caps (forecast 24 h).

Technical facts
- Base https://api.weatherapi.com/v1/ ; auth `key=` query param ("pass your API key with the key parameter on every call").
- GET /forecast.json?key=...&q=<city|lat,lon|postcode>&days=N&aqi=&alerts= (free: 3 days).
- Fields confirmed: forecast.forecastday[].date, .date_epoch, .day.maxtemp_f, .day.mintemp_f, .day.maxtemp_c, .day.mintemp_c, .hour[].time, .hour[].temp_f. current.temp_f / current.last_updated not on the page read (Realtime page not read).

---

### 4. Tomorrow.io

URLs read
- https://www.tomorrow.io/weather-api/ (200)
- https://www.tomorrow.io/legal/terms-of-service/ (200; "Last updated: 28 October 2026")
- https://docs.tomorrow.io/reference/rate-limiting (200; no numbers)
- https://docs.tomorrow.io/reference/weather-forecast (200; first 100k chars only)
- https://support.tomorrow.io/hc/en-us/articles/20273728362644-Free-API-Plan-Rate-Limits : REFUSED (403). Stopped.

Quotes
- Free plan: "For individuals or teams just getting started"; "5-Day Forecast", "24 hours Historical Weather Data" (weather-api/)
- "Commercial use is strictly prohibited in the case of evaluation, proof of concept" and self-generated website accounts (ToS s1.5)
- "commercial applications require an agreement in which the Company is named a third-party beneficiary" (ToS s1.5)
- "shall prominently display the message 'Powered by Tomorrow.io' in a legible manner near such data" (ToS s2.1)
- "The Solution may not be distributed, shared, or offered on a standalone basis" (ToS s1.5)
- Must not "store or otherwise collect or copy the unaltered Datafeed" (ToS s8.1.14)
- Rate limits: "According to your plan, you are limited to a certain amount of requests per hour and day to any of the API endpoints." (docs; no numbers)
- SECOND-HAND (search summary of the refused support article): free = 500 requests/day, 25/hour, 3/second.

Verdict: self-signup/free accounts are non-commercial; not usable for this site without a commercial agreement. Attribution "Powered by Tomorrow.io" required.

Technical facts
- GET https://api.tomorrow.io/v4/weather/forecast?location=<lat,lon|city|zip>&apikey=...&timesteps=1h|1d&units=metric|imperial
- Response: timelines.hourly[].time, timelines.hourly[].values.temperature confirmed. timelines.daily[].values.temperatureMax/temperatureMin NOT confirmed (page truncated).

---

### 5. Xweather (Vaisala)

URLs read
- https://www.xweather.com/pricing (200; no detail)
- https://www.xweather.com/pricing/weather-api (404)
- https://www.xweather.com/products/weather-api (200)
- https://www.xweather.com/legal/data-and-maps (200, PDF "Xweather API and Maps Service Description", DOC261003-B, 8 July 2026; read in full)
- https://www.xweather.com/pricing/weather-api-pay-as-you-go (200; reached via 308 from signup.xweather.com/developer)

Quotes
- "The free tier includes 15,000 API accesses per month with full access to every endpoint."; "No credit card required, and it never expires." (products/weather-api)
- "The Developer tier is a free option for testing and developing with the Xweather API and Maps. It includes a set number of free API accesses per month at no charge. The Developer tier is for non-commercial use only; commercial use requires a Pay-as-you-go or Prepay plan." (Service Description 4.1)
- "The Pay-as-you-go plan is available to customers in the United States and Canada and may be used for commercial purposes." ... "Each Pay-as-you-go plan includes a set number of free API accesses per month, and a valid credit card is required to go beyond those free accesses." (4.2)
- "The first 15,000 accesses each month are free across all services."; base rate "$0.0006" per access; PAYG "available in the US and Canada only." (pricing/weather-api-pay-as-you-go)
- "Developer tier and Pay-as-you-go: starting at 100 requests per minute." (4.5)
- "Customer agrees to attribution guidelines and data source credit requirements." (3; linked guidelines not read)
- Caching: allowed "provided that caching does not exceed the validity period indicated by the standard HTTP caching headers" (4.6)
- 30-day trial: SECOND-HAND (search summary of an Xweather FAQ/blog); pages read describe a non-expiring free tier, not a trial.

Verdict: a real free tier exists (15,000 accesses/month, never expires) but Developer tier is non-commercial; commercial use needs Pay-as-you-go (US/Canada, card on file; first 15,000/month still free) or Prepay. Attribution required.

---

### 6. Visual Crossing

URLs read
- https://www.visualcrossing.com/weather-data-editions/ (200; table columns came through misaligned)
- https://www.visualcrossing.com/resources/documentation/weather-api/timeline-weather-api/ (200)
- https://www.visualcrossing.com/weather-services-terms/ (200; last updated November 2026)

Quotes
- Pricing table (as extracted): Free = 1,000 records/day (the extract showed "30,000"/month and "1,000 records/day" in shifted columns; Free limit applies to "any 24 hour period"), 1,000 records per query, concurrency 1; "Commercial use" = Yes for Free; "No attribution required" = No for Free (i.e. attribution required). (weather-data-editions)
- "Attribution for all Visual Crossing Weather Data usage is required at the Pay-as-you-go and Pro license level." (weather-data-editions notes)
- Raw data "may only be shown to the general public for viewing purposes where the data is not readily exportable"; "Raw Weather Data may never be shared or distributed publicly for download"; Derived Results "may be shared, displayed, and incorporated into externally-shared products or services" "provided that applicable attribution requirements are observed." (terms s11)
- "The data produced by the Service Components may be stored in any database or other storage and retrieval system." (terms s10)
- "The use of the Service Components may require the provisioning of an API Key for you by Visual Crossing." (terms s4)
- Keyless: docs list "key (required) – your API key." but also say "For supported free requests, no API key is necessary." (timeline docs). Which requests are "supported free requests" is not defined on the page; treat a key as required. Not tested (no API call made).

Verdict: commercial display allowed on Free with attribution; show values for viewing only, no public raw download. Exact attribution wording not found on pages read.

Technical facts
- https://weather.visualcrossing.com/VisualCrossingWebServices/rest/services/timeline/[location]/[date1]/[date2]?key=...&unitGroup=us|uk|metric|base&include=days,hours,current,alerts&elements=...&contentType=json|csv
- Response: queryCost, latitude, longitude, resolvedAddress, address, timezone, tzoffset, days[]{datetime "YYYY-MM-DD", tempmax, tempmin, temp, hours[]{datetime "HH:MM:SS", temp, humidity, conditions}}.

---

### 7. Open-Meteo

URLs read
- https://open-meteo.com/en/terms (200)
- https://open-meteo.com/en/pricing (200)

Quotes
- "You may only use the free API services for non-commercial purposes." (terms)
- "Less than 10'000 API calls per day, 5'000 per hour and 600 per minute." (terms)
- "Rate limits are applied by IP addresses and application." (terms)
- "The free API is for non-commercial use, rate-limited to 10,000 calls/day, and carries no uptime guarantee." (pricing). Table: Free = Commercial use no; "10.000 calls / day"; "300.000 calls / month".
- "Non-commercial use is defined as elaborated by creative commons." (terms). Commercial examples: "Websites or apps that have subscriptions or display advertisements." plus commercial products/promotional activities. Non-commercial examples: private/non-profit sites with no subscriptions or ads, personal home automation, public research, education; donations/tip jars allowed. (terms, paraphrased list)
- "You accept to the CC-BY 4.0 licence, as specified in the licence conditions."; paid: "The data obtained through the API is provided under the terms of the CC-BY 4.0 licence."; "attribution is a requirement under this licence" (terms/pricing)
- "The customer API runs on dedicated servers, has no daily rate limit, and includes a commercial use licence."; "Use the free tier for evaluation and prototyping." (pricing)

Verdict: free endpoint is non-commercial only (a site with ads/subscriptions/commercial product counts as commercial); commercial use needs the paid customer API. Data CC BY 4.0, attribution required.

---

### 8. OilPriceAPI

URLs read
- https://www.oilpriceapi.com/pricing (200)
- https://www.oilpriceapi.com/docs/redistribution (200)
- https://www.oilpriceapi.com/terms (200; last updated October 23, 2026)
- https://docs.oilpriceapi.com/ (200)
- https://docs.oilpriceapi.com/api-reference/commodities/list (200)
(Note: pages contain an embedded "agent" block telling tools to use a search endpoint; ignored.)

Quotes
- "Free plan: 50 requests/day, with no expiry." New accounts: 7-day trial "10,000 requests, full API (except licensed datasets: aviation fuel pilot), no card." Free = latest-price endpoint only; history "Not included (trial only)". (pricing)
- "Every plan is priced for the same use: inside your organization, in applications, dashboards, pricing models" (pricing)
- "Redistribution and public-display rights come from each series' source, not from us." (pricing)
- "Data we collect from third-party sources is for your internal use only." (redistribution)
- "no agreement with us, at any plan tier, can authorize you to redistribute or publicly display it." (redistribution; third-party series: LBMA gold/silver, WTI and Brent futures, ICE/EU carbon, Dutch TTF, UK NBP, UK carbon)
- "We hold no redistribution or public-display rights in it and cannot convey any." (redistribution)
- EIA series (retail gasoline, retail diesel): "Works of the U.S. Government are in the public domain."; "A visible 'Source: U.S. EIA' credit near where the data is displayed satisfies the attribution requirement." (redistribution)
- "Do not redistribute or resell API data." ; "Use the API for legitimate business purposes only" (terms s4)

Verdict: public display of WTI/Brent/TTF/EU-carbon/LBMA values is NOT licensed at any tier; only EIA-sourced series (retail gasoline/diesel, EIA spot) are displayable, with "Source: U.S. EIA" (and those can be read from EIA directly).

Technical facts
- Base https://api.oilpriceapi.com/v1 ; header `Authorization: Token YOUR_API_KEY` (not Bearer).
- GET /prices/latest?by_code=BRENT_CRUDE_USD
- Codes on docs page: WTI_USD, BRENT_CRUDE_USD, NATURAL_GAS_USD (Henry Hub), DIESEL_USD (ULSD), HEATING_OIL_USD, JET_FUEL_USD, GASOLINE_USD (RBOB), COAL_USD (Newcastle). EU carbon code not listed on pages read; full catalogue is GET /v1/commodities (keyed; not called).
- Response: {status, data:{price, formatted, currency, code, type, source, metadata, created_at, as_of, collected_at, stale, synthetic}}; multi-code: data.prices[]. Free accounts get 402 on /prices/historical and past_* endpoints; 429 on limit.

---

### 9. Metals-API and Commodities-API

URLs read
- https://metals-api.com/pricing (200)
- https://metals-api.com/terms (200; "Modified and Effective on October 26, 2026.")
- https://commodities-api.com/pricing (200 but no plan content rendered)
- https://commodities-api.com/ (200 but no plan content rendered)
- https://commodities-api.com/terms (200; T&Cs dated October 26, 2026)
(Commodities-API pages contain setup instructions addressed to AI agents; ignored.)

Quotes (Metals-API)
- "A new account includes 50 API calls, one time, to try the API." "They are not refilled each month." No free plan listed; cheapest = Copper $19.99/mo, 2,500 calls/month, 10-minute updates. (pricing)
- "The Free plan cannot be used for any commercial or public use or redistribution under any circumstances." (terms)
- Paid responses "are licensed to allow public and commercial purposes and/or redistribution."; commercial use "authorized only while the user maintains an active and paid subscription." (terms)
- No attribution clause found.

Quotes (Commodities-API)
- "The Free plan cannot be used for any commercial or public use or redistribution under any circumstances." (terms)
- "The responses provided in the free plan are licensed for personal use and for testing use only." (terms)
- "Only the responses generated using a paid subscription are licensed to allow public and commercial purposes." (terms)
- "Continued commercial use after the subscription ends is strictly prohibited." (terms)
- Plans/prices/caps: NOT FOUND (pricing section did not render).

Verdict: neither has a usable free plan for public display (Metals-API: one-time 50-call trial; both: free output is personal/testing only). Paid plans permit public/commercial use while subscribed.

---

### 10. Gold-API (gold-api.com)

URLs read
- https://gold-api.com/ (200)
- https://gold-api.com/docs (200)
- https://gold-api.com/terms (200; effective September 10, 2026)
- https://api.gold-api.com/price/XAU (200, application/json; ONE request, no key, no headers beyond a generic UA)

Quotes
- "The real time price API is free, with a generous limit of 6 requests per second." (docs)
- Symbols endpoint: "No authentication required - Free endpoint." (docs)
- "We have CORS enabled, so you can contact our API directly from your website." (docs)
- "Commercial use of the API is always permitted." (terms)
- Operator "makes no guarantees regarding the accuracy, completeness, or reliability of any Data." (terms)
- "If one of our data providers go down, the system will fallback to the next source." (home; no provider named)
- Terms also prohibit sending "multiple requests per second" (conflicts with the 6/s line; poll slowly).
- Operator: NOT NAMED ("GOLD PRICE API", © 2026; governing law Utah). Data source: not named. Attribution: none required. Historical = paid ("Premium").

Verdict: keyless confirmed; commercial use explicitly permitted; no attribution; but anonymous operator, unnamed upstream sources, no accuracy warranty: label as indicative.

Technical facts
- GET https://api.gold-api.com/price/XAU (no key) returned exactly:
  `{"currency":"USD","currencySymbol":"$","exchangeRate":1.0,"name":"Gold","price":3759.110107,"symbol":"XAU","updatedAt":"2026-12-09T01:24:56Z","updatedAtReadable":"a few seconds ago"}`
- GET https://api.gold-api.com/symbols -> [{symbol, name}] (documented; not called).

---

### 11. World Bank Pink Sheet

URLs read
- https://www.worldbank.org/en/research/commodity-markets (200)
- https://www.worldbank.org/en/about/legal/terms-of-use-for-datasets (200, but content returned was the general site Terms, not the dataset terms)
- https://datacatalog.worldbank.org/public-licenses (200)
- https://data.worldbank.org/summary-terms-of-use : REFUSED (403). Stopped.
- https://api.worldbank.org/v2/sources?format=json&per_page=200 (200)
- https://api.worldbank.org/v2/sources/15/indicators?format=json&per_page=1000 (200)

Current file URLs (December 2026 edition, dated 12/02/2026; next update January 5, 2027; the hash path segment changes every month, so scrape the landing page for the link)
- Monthly: https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/related/CMO-Historical-Data-Monthly.xlsx
- Annual: https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/related/CMO-Historical-Data-Annual.xlsx
- Pink Sheet PDF: https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/related/CMO-Pink-Sheet-December-2026.pdf
(xlsx bodies not fetched.)

CSV/JSON/API alternative
- The commodity-markets page mentions no CSV, API or Data360 alternative.
- api.worldbank.org/v2/sources lists 71 sources; none is a commodity-price source (no id 89; name search for "commod"/"price" matched only: 15 Global Economic Monitor, 76/77 Remittance Prices Worldwide, 88 Food Prices for Nutrition). Source 15 has 36 indicators (CPI, trade, etc.); none match urea/DAP/potash/crude/gold/fertilizer. So: NO JSON API for Pink Sheet prices via api.worldbank.org. The xlsx is the only confirmed machine-readable source. Data360: not checked.

Quotes
- CC BY 4.0 "allows users to copy, modify and distribute data in any format for any purpose, including commercial use." Users are "only obligated to give appropriate credit (attribution)" and indicate changes; CC BY 4.0 is the default licence for World Bank-produced datasets. (datacatalog.worldbank.org/public-licenses)
- The commodity-markets page links "Data Access and Licensing" to datacatalog.worldbank.org/public-licenses#cc-by.
- Attribution format "The World Bank: Dataset name: Data source": NOT CONFIRMED on pages read (second-hand/memory).
- API: "You may not use the APIs in a manner that exceeds reasonable request volume or constitutes excessive or abusive usage." (worldbank.org legal terms)
- Caveat: the general site Terms say Site content is for "informational and non-commercial purposes only, unless otherwise stated"; the dataset licence (CC BY 4.0) is the "otherwise stated". Pink Sheet prices come from third-party sources (not checked per series).

Verdict: displayable commercially under CC BY 4.0 with credit, e.g. "Source: World Bank Commodity Price Data (The Pink Sheet)"; monthly xlsx only.

---

### 12. NASA GISTEMP v4

URLs read
- https://data.giss.nasa.gov/gistemp/ (200; page updated Nov 13, 2026)
- https://data.giss.nasa.gov/gistemp/data_v4.html (200)
- https://data.giss.nasa.gov/gistemp/graphs_v4/ (200; truncated before file links)
- https://data.giss.nasa.gov/gistemp/tabledata_v4/GLB.Ts+dSST.csv (200, text/csv, 12,887 bytes)
- https://data.giss.nasa.gov/gistemp/graphs_v4/graph_data/Monthly_Mean_Global_Surface_Temperature/graph.csv (206 on a 600-byte Range, text/csv)

File URLs
- https://data.giss.nasa.gov/gistemp/tabledata_v4/GLB.Ts+dSST.csv (fetched) and .../GLB.Ts+dSST.txt (linked on data_v4.html; not fetched). Also NH., SH., ZonAnn. variants.
- https://data.giss.nasa.gov/gistemp/graphs_v4/graph_data/Monthly_Mean_Global_Surface_Temperature/graph.csv (fetched head); graph.txt sibling not confirmed.

GLB.Ts+dSST.csv first lines (verbatim)
```
Land-Ocean: Global Means
Year,Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct,Nov,Dec,J-D,D-N,DJF,MAM,JJA,SON
1880,-.19,-.25,-.10,-.17,-.10,-.21,-.19,-.11,-.15,-.23,-.22,-.18,-.18,***,***,-.12,-.17,-.20
...
2026,1.08,1.23,1.30,1.16,1.13,1.18,1.24,1.42,1.39,1.55,***,***,***,***,1.12,1.20,1.28,***
```
- Line 1 = title; line 2 = header; values in deg C (no leading zero: ".87", "-.19"); missing = `***`; latest month Oct 2026. Base: "deviations from the corresponding 1951-1980 means." (data_v4.html)

graph.csv first lines (verbatim)
```
Monthly Mean Global Surface Temperature
Year+Month,Station,Land+Ocean,Land_Only,Open_Ocean
1880.04,-0.28,-0.19,-0.85,-0.03
1880.13,-0.49,-0.25,-1.32,0.02
```
- Year+Month is a decimal year (.04 = Jan, .13 = Feb, ... .96 = Dec).

Citation / usage
- "GISTEMP Team, 2026: GISS Surface Temperature Analysis (GISTEMP), version 4." "NASA Goddard Institute for Space Studies. Dataset accessed 20YY-MM-DD at https://data.giss.nasa.gov/gistemp/."
- Graphics "do not require permission for you to use elsewhere, but acknowledgment of their source should be given." Credit: "NASA's Goddard Institute for Space Studies" or "NASA GISS/GISTEMP."

Verdict: free to display with credit "NASA GISS/GISTEMP".

---

### 13. Copernicus Climate Pulse (ERA5 daily global 2 m temperature)

URLs read
- https://pulse.climate.copernicus.eu/ (200, JS app: only the title "Climate Pulse – Near real-time updates of global climate variables" came through)
- https://climate.copernicus.eu/climate-pulse (404)
- https://sites.ecmwf.int/data/climatepulse/data/series/era5_daily_series_2t_global.csv (200, text/plain; charset=utf-8, 1,200,075 bytes)

File header (verbatim, 18 comment lines starting "#", then header)
```
## Description: This file contains daily global mean near-surface (2m) air temperature
##  data from ERA5 from 1940 to 2026 as well as daily temperature anomalies relative to
##  the 1991-2020 reference period.
## Data source: The original ERA5 gridded hourly data used to generate the time series can be
##  downloaded from the C3S Climate Data Store (CDS) at the following link:
##  https://cds.climate.copernicus.eu/datasets/reanalysis-era5-single-levels
## Data availability: The ERA5 data available in the CDS are updated with a 5-day delay (120 hours)
##  behind real-time. Note that the time series below includes values based on ERA5 data not yet
##  available in the CDS (for days 2 to 5 behind real-time).
## Status: Can be preliminary or final. If preliminary, the values will likely change (slightly)
##  once the final ERA5 data for the day are available (typically 3 days behind real-time).
## Columns:
##  2t: Daily mean absolute temperature based on hourly values from 00 to 23 UTC
##  clim_91-20: Daily climatology for 1991-2020
##  ano_91-20: Daily anomaly relative to the 1991-2020 daily climatology
##  status: Preliminary or final
## Units: deg. C
## Last updated: 08 Dec 2026
date,2t,clim_91-20,ano_91-20,status
1940-01-01,11.718,12.480,-0.762,FINAL
...
2026-12-05,13.879,12.830,1.049,FINAL
2026-12-06,13.813,12.810,1.004,PRELIMINARY
```
- Latest row 2 days behind; status values FINAL / PRELIMINARY (uppercase).

Licence / attribution
- NOT FOUND on Climate Pulse's own pages (JS-rendered). The file names its source as ERA5 from the C3S Climate Data Store.
- SECOND-HAND (search summary of ECMWF Copernicus Knowledge Base, not read): C3S products fall under the "Licence to Use Copernicus Products", whose clause 5 requires a credit such as "Generated using Copernicus Climate Change Service information [Year]" (or "Contains modified Copernicus Climate Change Service information [Year]"). ERA5 itself has since moved to CC BY 4.0 on the CDS (memory; unverified today). Commonly used chart credit "Data: ERA5. Credit: C3S/ECMWF" also unverified today.

Verdict: file is public and keyless; reuse with Copernicus/C3S/ECMWF credit is the standing norm, but the exact licence wording was not readable this session.

---

### 14. Philadelphia Fed: SPF and ADS

URLs read (all www.philadelphiafed.org)
- /surveys-and-data/real-time-data-research/survey-of-professional-forecasters (200)
- /surveys-and-data/real-time-data-research/mean-forecasts (200)
- /surveys-and-data/real-time-data-research/ads (200)
- /surveys-and-data/data-files (200)
- /terms-of-use (404)

File URLs (xlsx bodies not fetched)
- Mean, levels: https://www.philadelphiafed.org/-/media/FRBP/Assets/Surveys-And-Data/survey-of-professional-forecasters/historical-data/meanLevel.xlsx?sc_lang=en&hash=A51C49A6FCF80FE18F2CE81D903F4970 (552 KB)
- Mean, growth: .../historical-data/meanGrowth.xlsx?sc_lang=en&hash=0F651C29D8FE2E04AB86BC7DD7EDAD2E (140 KB)
- Median: page /surveys-and-data/real-time-data-research/median-forecasts (not read; by analogy medianLevel.xlsx / medianGrowth.xlsx, unconfirmed)
- Per-variable pages: /surveys-and-data/cpi-spf, /corecpi, /pce, /unemp, /rgdp, /tbill, /tbond (file names on those pages not read; "Mean_CPI_Level.xlsx" pattern unconfirmed)
- Release dates (plain text): /-/media/FRBP/Assets/Surveys-And-Data/survey-of-professional-forecasters/spf-release-dates.txt
- Documentation: .../spf-documentation.pdf (62 pp., updated Nov 20, 2026)
- ADS most current: https://www.philadelphiafed.org/-/media/FRBP/Assets/Surveys-And-Data/ads/ADS_Index_Most_Current_Vintage.xlsx?la=en&sc_lang=en&hash=C8661B0DEA6B9436ECDCBEFC187B7997
- ADS all vintages: .../ads/ADS_All_Vintages-zip.zip?... (5.1 MB zip)
- The `?hash=` query strings are as shown on the page; whether the bare path works without them was not tested.

CSV/plain text: none for forecasts. "This data set is in Excel format." (mean-forecasts). Only spf-release-dates.txt is text.

Reuse wording
- No data licence/terms found on the pages read. Footer: "Copyright 2026. All rights reserved. Federal Reserve Bank of Philadelphia". /terms-of-use is 404.
- "The historical values of Moody's Aaa and Baa rates are proprietary and, therefore, not available" (mean-forecasts)
- ADS citation: Aruoba, Diebold and Scotti (2009), "Real-Time Measurement of Business Conditions," Journal of Business and Economic Statistics 27:4, pp. 417-27.

Verdict: freely downloadable, xlsx only; no explicit reuse licence found (footer says all rights reserved); cite "Source: Federal Reserve Bank of Philadelphia, Survey of Professional Forecasters".

---

### 15. NOAA NBM text bulletins (s3 noaa-nbm-grib2-pds)

URLs read
- https://www.weather.gov/mdl/nbm_text (200)
- https://www.weather.gov/media/notification/pdf2/scn22-131_nbm_v4.1.pdf (200; SCN 22-131, Dec 16 2022; read in full)
- https://www.weather.gov/media/notification/pdf_2026/scn26-24_Updated_NBM_V5.0_aac.pdf (200; SCN 26-24 Updated, Apr 28 2026; NBM v5.0 effective April 30, 2026; read in full)
- https://noaa-nbm-grib2-pds.s3.amazonaws.com/?list-type=2&prefix=blend.20261207/13/text/&max-keys=20 (200)
- https://noaa-nbm-grib2-pds.s3.amazonaws.com/blend.20261207/13/text/blend_nbptx.t13z (206, Range 0-3999)
- vlab.noaa.gov NOT contacted (the text card v5.0 lives there: vlab.noaa.gov/web/mdl/nbm-textcard-v5.0).

Bucket listing for blend.20261207/13/text/ (5 keys)
- blend_nbetx.t13z (20.8 MB), blend_nbhtx.t13z (28.4 MB), blend_nbptx.t13z (34.7 MB), blend_nbstx.t13z (29.6 MB), blend_nbxtx.t13z (20.1 MB)
- Key pattern: blend.YYYYMMDD/HH/text/blend_nb{h,s,e,x,p}tx.tHHz. Files are 20-35 MB for all stations: use Range requests or stream-and-scan; do not download whole on every poll.

Documentation quotes
- "deterministic-based Hourly (NBH), Short-term (NBS), Extended (NBE), Super Extended (NBX), and probabilistic Extended (NBP) station text bulletin" (SCN 26-24 s4)
- File names (SCN 26-24): "a. blend_nbhtx.t[hh]z [where hh=00,01,02,...,23]" ... "e. blend_nbptx.t[hh]z [where hh=00,01,07,12,13,19]" (v4.1 SCN listed nbptx for all 24 hours; weather.gov/mdl/nbm_text says its viewer has bulletins only for 01Z, 07Z, 13Z, 19Z).
- Percentile labels (SCN 22-131 s3): "TXNP1 - Daily Maximum and Minimum temperature (10th Percentile)", "TXNP2 ... (25th Percentile)", "TXNP5 ... (50th Percentile)", "TXNP7 ... (75th Percentile)", "TXNP9 ... (90th Percentile)". Same P1/P2/P5/P7/P9 = 10/25/50/75/90 scheme for W24P* (max 24-h wind speed, 0600-0600 UTC) and G24P* (gust).
- v5.0: "the Daily Maximum and Minimum temperature values, dewpoint temperature values, and significant wave height forecasts now represent the mean of the QM distribution." "The associated standard deviation values are also derived from the QM solution space." (SCN 26-24 s4) -> TXNMN = mean, TXNSD = standard deviation (labels seen in the file; the card defining them is on vlab, not read).
- WMO header for NBP: "FEUS18 KWNO Probabilistic extended bulletin (12-192 hours)".
- Also on NOMADS: https://nomads.ncep.noaa.gov/pub/data/nccf/com/blend/prod/

Sample (verbatim, first station block of blend_nbptx.t13z, 2026-12-07 13Z; file starts with a line "1" and a blank line; temperature rows only, wind/precip rows omitted)
```
 086092  NBM  NBP GUIDANCE    12/07/2026  1300 UTC
    TUE 08| WED 09| THU 10| FRI 11| SAT 12| SUN 13| MON 14| TUE 15| WED 16| 
 UTC    12| 00  12| 00  12| 00  12| 00  12| 00  12| 00  12| 00  12| 00  12| 00 
 FHR    23| 35  47| 59  71| 83  95|107 119|131 143|155 167|179 191|203 215|227
 TXNMN  71| 82  72| 81  71| 82  59| 66  58| 76  70| 79  72| 80  71| 79  66| 79
 TXNSD   1|  1   2|  1   1|  2   3|  3   4|  2   3|  2   2|  3   4|  4   6|  4
 TXNP1  70| 80  69| 79  69| 79  55| 63  53| 74  65| 77  68| 76  67| 74  56| 74
 TXNP2  70| 81  71| 81  70| 81  57| 65  55| 75  68| 78  70| 78  69| 77  63| 77
 TXNP5  71| 82  72| 82  71| 82  59| 66  57| 76  70| 79  71| 81  71| 79  68| 79
 TXNP7  72| 82  73| 82  71| 83  60| 68  60| 77  71| 80  73| 82  74| 81  72| 81
 TXNP9  72| 83  73| 83  72| 84  62| 71  63| 78  72| 81  74| 83  75| 83  73| 83
```
- Full row label order in a block: TXNMN, TXNSD, TXNP1/2/5/7/9, WSPP1/2/5/7/9, W24P1.., G24P1.., Q24P1.., S24P1.., I24P1.., SLPP1/2/5/7/9. Blocks separated by a whitespace-only line.
- Layout: station id at cols 2-7 of the header line (here a numeric id "086092"; ICAO ids like KNYC appear the same way), then "NBM  NBP GUIDANCE", date MM/DD/YYYY, "HHMM UTC". Fixed-width: 6-char label, then 3-char fields, with "|" replacing the leading space of each new day. 12-hourly columns: valid times 12 UTC and 00 UTC, FHR row gives the forecast hour. In this sample the 12 UTC column holds the lower value (min) and the 00 UTC column the higher (max); that pairing is an inference from the values, the card defining it was not read.

Verdict: US Government open data, keyless; no restriction found. Credit NOAA/NWS MDL National Blend of Models.


---

# Appendix C: market-data APIs and funding endpoints (quotes and addresses)

## S4 — provider terms and technical facts (read 2026-12-08)

Method: each provider's own pages read with WebFetch (a small model extracts quotes from the page, so quotes are short fragments; re-check the exact sentence before relying on one in a legal decision). Three keyless crypto endpoints got one live request each. Anything labelled **second-hand** came from a search summary; anything labelled **memory** is general knowledge not read on the provider's page today. No account, key, sign-in or keyed call was made.

Hosts that refused or could not be read:
- `www.benzinga.com` — **refused (403)** on the first request; stopped.
- `docs.tradier.com` — 4 requests, all **404** through the fetcher (`/docs/rate-limiting`, `/docs/faq`, `/docs/market-data`, `/llms.txt`); `documentation.tradier.com` only 308-redirects to those same paths. Tradier docs therefore NOT read first-hand.
- `docs.apilayer.com` (Marketstack docs) — 4 pages read; the OpenAPI definition file (5th request) was blocked by the local permission layer, so the `/eod` response schema was not read.
- `sifting.io` — every path (pricing, terms-of-use, docs) returned the same machine-readable overview; the actual terms-of-use text was never served.

---

### 1. Massive (formerly Polygon.io)

URLs read
- https://massive.com/pricing — 200 (JS page; the Stocks Basic card was not in the served text)
- https://massive.com/pricing?product=stocks — 200 (same)
- https://massive.com/legal/terms — 200 (index of agreements)
- https://massive.com/legal/individuals-terms-of-service — 200
- https://massive.com/docs/rest/stocks/tickers/all-tickers — 200
(5 requests to massive.com — one over the "about 4" budget. Not read: /legal/market-data-terms-of-service, /legal/businesses-terms-of-service.)

Quotes
- Individual terms scope: "govern your personal, individual, non-business use of the Services described below" (individuals-terms, preamble)
- "If you use the Services for a business or commercial purpose or on behalf of an organization ... you may not use a personal-use plan for that purpose." (preamble; middle of the sentence elided by the extractor)
- §2: "we grant you a non-exclusive, non-transferable, non-assignable, worldwide, limited right to access and use the Services" ... "solely for your own personal, non-commercial, and non-business purposes."
- §2: "You may use supported interfaces to build and run your own personal applications and analyses, subject to the Agreement."
- §7 (third-party services you connect): "you may not let them use Information for their own purposes or make it available to anyone else."
- §6.1(f)(ix): "using the Services, without Massive's express written consent, for any commercial or unauthorized purpose"
- §1: "Data that Massive calculates or derives from Third-Party Data remains Third-Party Data"
- "These Terms apply to free and paid individual plans, their add-ons and legacy versions" (preamble)
- §4.3/§8.4 defer storage/after-termination rules to "Section 8 of the Market Data Terms of Service" (not read).
- https://massive.com/legal/terms: individual terms "apply to your personal, individual, and non-business use of any service or product labeled for \"Individual Use\""; business terms "apply to your individual, business, or commercial use of any service or product labeled for \"Business Use\"."
- Pricing page marks individual plans "Individual use only." and points businesses to /business#plans.
- The words "publish", "redistribut", "end users" do not appear in the individuals terms; there is no attribution clause.

Limits
- Docs plan table (all-tickers page): "Included in all Stocks plans." Stocks Basic | Included | Updated daily | **2 years** history. Plans named: Stocks Basic, Starter, Developer, Advanced, Business.
- Stocks Advanced "$199/month" (pricing page).
- **Second-hand (search summary of massive.com pricing + knowledge base):** Stocks Basic $0/month, "5 API Calls / Minute", 2 years historical data; "free tier subscriptions come with a limit of 5 API requests per minute"; Stocks Starter $29/month, unlimited calls, 15-minute delayed. End-of-day-only / minute-aggregates on Basic: **not found first-hand**.

Technical facts
- Base host now: `https://api.massive.com` (docs sample `next_url` uses it). api.polygon.io not mentioned on the page (memory: still answers as an alias — unverified).
- `GET /v3/reference/tickers` params: `ticker`, `type`, `market`, `exchange`, `cusip`, `cik`, `date` (point in time), `search`, `active` ("Specify if the tickers returned should be actively traded on the queried date. Default is true."), `ticker.gte/gt/lte/lt`, `order`, `sort`, `limit` (default 100, max 1000). Response: `count`, `next_url`, `request_id`, `status`, `results[]{ticker, name, market, locale, primary_exchange, type, active, currency_name, cik, composite_figi, share_class_figi, last_updated_utc, delisted_utc}`. Field note: `active` — "False means the asset has been delisted." So `active=false` returns delisted names (inferred from the field text; not stated in so many words). Paginate by following `next_url`.
- Auth: **not on the page read.** Memory: `apiKey=` query parameter or `Authorization: Bearer <key>`; `next_url` needs the key re-attached.
- Splits / dividends / ticker details on Basic: **not read** (memory: `/v3/reference/splits`, `/v3/reference/dividends`, `/v3/reference/tickers/{ticker}`; aggregates `/v2/aggs/ticker/{t}/range/{mult}/{timespan}/{from}/{to}`).

Verdict: free/individual plans are personal, non-business only; putting the data in front of site visitors is outside the grant. A public dashboard needs a Business plan.

---

### 2. Marketstack (apilayer / Idera)

URLs read
- https://marketstack.com/pricing — 200
- https://marketstack.com/documentation_v2 — 301 → docs.apilayer.com
- https://marketstack.com/terms — 301 → https://www.ideracorp.com/legal/APILayer
- https://docs.apilayer.com/marketstack/docs/api-documentation — 200 (overview)
- https://docs.apilayer.com/marketstack/docs/getting-started — 200
- https://docs.apilayer.com/marketstack/docs/marketstack-api-v2-v-2-0-0 — 200 (endpoint index only; bodies are client-rendered)
- https://www.ideracorp.com/legal/APILayer — 200 (list of agreements only)
- https://www.ideracorp.com/Legal/APILayer/Marketplace-Terms-of-Use — 200

Quotes (pricing page)
- Free: "$0 per month", "Free forever.", "100 Requests / mo", "End-of-Day Data", "1 Year History", "HTTPS Encryption", "Splits & Dividends", "Stock Tickers Info", "2700+ Stock Exchanges Info", "Currencies & Timezones", **"Non-Commercial Use"**, "No Support". FAQ: "up to 12 months of history".
- Basic: "$9.99 per month or $8.99 if billed yearly", "10,000 Requests / mo", "10 Years History", **"Commercial Use"**, "IEX Intraday Data (US)".
- Professional: "$49.99 per month or $43.99 if billed yearly", "100,000 Requests / mo", "15+ Years History", "Real-Time Updates", "Commodity Prices".
- Business: "$149.99 per month or $127.99 if billed yearly", "500,000 Requests / mo".
- Docs overview: "From 100 free requests/month to 500,000+ on paid plans."
- Marketplace terms §3.1: "usage of APIs is subject to the license or subscription terms"; §3.3: "APIs are provided on a license or subscription basis, not sold." No clause found on display, redistribution, caching or attribution (the governing "Master Software as a Service Subscription Agreement" was not read).

Technical facts (getting-started page)
- Base URL: `https://api.marketstack.com/v2`. "Marketstack uses HTTPS for secure API communication"; HTTPS base marked "Available on: All Plans." (v1 is "API Endpoints v1 (legacy)".)
- Auth: `access_key` query parameter on every call.
- Rate: "The API allows up to 5 requests per second."
- Pagination: `limit` default 100, max 1000; `offset`.
- Symbols: comma-separated (`AAPL,MSFT,GOOGL`) on global EOD/intraday endpoints; **no maximum stated**, and nothing says multi-symbol is barred on Free. (Memory: v1 docs said max 100 symbols — unverified today.)
- Errors: 401 `unauthorized`; 403 `function_access_restricted` ("Endpoint not available on your current plan"); 406 `data_not_available`; 429 `too_many_requests` ("Monthly request quota exceeded"); 429 `rate_limit_reached`; 500 `internal_error`.
- v2 endpoint names in the index: End-of-Day Data, Latest End-of-Day Data, End-of-Day Data for a Specific Date, Ticker End-of-Day Data (+latest, +date), Exchange End-of-Day Data (+latest, +date), List Tickers (`get_tickerslist`), Ticker by Symbol, Ticker Information (`get_tickerinfo`), Tickers for an Exchange, Stock Exchanges, Stock Exchange by MIC, Stock Splits, Stock Dividends, Supported Timezones/Currencies. Schemas: `Pagination`, `EODBar`, `EODResponse`, `TickersListResponse`, `ExchangeMicTickersResponse`, `ApiError`.
- Exact paths and `/eod` response fields: **not read first-hand.** Memory (v1/v2 docs as previously published): `/eod`, `/eod/latest`, `/eod/{date}`, `/tickers/{symbol}/eod`, `/tickerslist` (v2; v1 was `/tickers`), `/tickers/{symbol}`, `/exchanges`, `/exchanges/{mic}`, `/exchanges/{mic}/tickers`, `/splits`, `/dividends`; params `symbols`, `exchange`, `sort` (ASC|DESC), `date_from`, `date_to`, `limit`, `offset`; response `{pagination:{limit,offset,count,total}, data:[{open,high,low,close,volume,adj_open,adj_high,adj_low,adj_close,adj_volume,split_factor,dividend,symbol,exchange,date}]}` (v2 adds name/exchange_code/asset_type/price_currency). Verify with one keyed call before coding against it.

Verdict: Free plan is "Non-Commercial Use" — not usable for a site that is not clearly non-commercial. Cheapest commercial plan: Basic $9.99/mo, 10,000 requests.

---

### 3. Tradier

URLs read
- https://docs.tradier.com/docs/rate-limiting — 404
- https://docs.tradier.com/docs/faq — 404
- https://docs.tradier.com/docs/market-data — 404
- https://docs.tradier.com/llms.txt — 404
- https://documentation.tradier.com/brokerage-api/overview/market-data, /endpoints, /rate-limiting — 308 → the docs.tradier.com paths above (not followed past budget)
- https://tradier.com/businesses/fintechs — 200

First-hand quotes (tradier.com/businesses/fintechs)
- Market data is "not sold or repackaged as a standalone data product."
- Market data "cannot be redistributed to anyone without an active Tradier account."
- "the Brokerage and Advisor APIs both connect to an active Tradier Brokerage account." "That's true whether it's your own account for testing or an end user's account once you're live."
- "API access itself doesn't require anything beyond an active Tradier Brokerage account."
- "Every account has paper trading endpoints, so you can validate your integration against real market conditions"
- "Larger integrations may involve a custom agreement — talk to our team to find out what applies to your specific build."
- Legal index: https://tradier.com/legal (not read). No standalone API/developer terms page was found.

**Second-hand** (search summaries of docs.tradier.com pages; not read directly)
- FAQ: "Unless you are a Tradier Partner, Tradier APIs are entitled for personal use only."
- Endpoints page: you need "a Tradier Brokerage account, be a Tradier Partner, or a Tradier Advisor to use these APIs."
- Sandbox: a paper-trading account for testing integrations with delayed market data; "Delayed 15 minutes"; no streaming in sandbox.
- Rate limiting page: worked example uses "120 requests per minute"; limit breach returns 400 with a Quota Violation body, with `X-Ratelimit-*` headers. Sandbox-specific number **not found** (memory: sandbox 60/min for market data and standard — unverified).
- Attribution guidelines page exists (docs.tradier.com/docs/attribution-guidelines): displaying data calls for attribution, typically the Tradier logo linking back.

Technical facts — **memory, not read today**
- Sandbox host `https://sandbox.tradier.com/v1`, production `https://api.tradier.com/v1`. Headers `Authorization: Bearer <token>`, `Accept: application/json`.
- `GET /v1/markets/options/chains?symbol=&expiration=YYYY-MM-DD&greeks=true` → `options.option[]{symbol, description, underlying, strike, option_type, expiration_date, expiration_type, bid, ask, last, volume, open_interest, bidsize, asksize, contract_size, root_symbol, greeks{delta,gamma,theta,vega,rho,phi,bid_iv,mid_iv,ask_iv,smv_vol,updated_at}}` (greeks from ORATS, hourly).
- `GET /v1/markets/options/expirations?symbol=&includeAllRoots=&strikes=` → `expirations.date[]`.
- `GET /v1/markets/quotes?symbols=&greeks=`; `GET /v1/markets/timesales?symbol=&interval=&start=&end=`.
- Single-item results come back as an object rather than a one-element array.

Verdict: NOT usable for a public dashboard. Tradier's own page says market data cannot be redistributed to anyone without an active Tradier account; second-hand FAQ wording says personal use only unless a Partner. A sandbox token also requires a Tradier account (cannot be obtained under this task's rules).

---

### 4. EODHD

URLs read
- https://eodhd.com/pricing — 200
- https://eodhd.com/financial-apis/terms-conditions — 200
- https://eodhd.com/financial-apis/api-for-historical-data-and-volumes — 200

Quotes
- Terms, "PERSONAL AND COMMERCIAL USE OF INFORMATION": "A Non-Professional User is an individual who views or uses EOD Historical Data Information solely in a personal capacity."
- "Non-Professional Users are permitted to store, manipulate, and analyze the data for private, non-commercial purposes."
- Prohibited for personal use: "Sharing access to their account with others, including within groups." and "Selling, reselling, retransmitting, redistributing, displaying, or granting access to the Information or Services"
- Professional User: "any individual, company, or corporate entity that does not meet the criteria" — includes use "On behalf of a group, organization, or any other individual or business."
- Pricing tabs: "Personal Plans Personal use" vs "Commercial / B2B Plans Startups · Teams · Business".
- No attribution clause found; terms do not mention the free plan separately.

Limits (pricing page)
- Free: 20 API calls/day, 20 requests/minute, one-time 500-call welcome bonus, EOD history "1 yr"; includes dividends and splits, commodities, US Treasury yields, news; live data 15-minute delayed; no intraday, fundamentals, macro, technicals.
- Paid personal: EOD Historical All-World $19.99/mo (100,000 calls/day, 1,000/min, 30+ yrs); EOD+Intraday $29.99; Fundamentals $59.99. Commercial plans: custom.

Technical facts
- `GET https://eodhd.com/api/eod/{SYMBOL.EXCHANGE}?api_token=...&fmt=json` (default output is CSV; unknown `fmt` silently falls back to CSV).
- Params: `fmt` (csv|json), `period` (d|w|m), `order` (a|d), `from`, `to` (YYYY-MM-DD, inclusive).
- Symbol: `AAPL.US`, `BP.LSE`, `SAP.XETRA`; `.US` may be omitted.
- Fields: `date, open, high, low, close, adjusted_close, volume`.
- `api_token=demo` works without signup for AAPL.US, TSLA.US, BTC-USD.CC, VTI.US, AMZN.US, EURUSD.FOREX only.

Verdict: free and personal plans forbid "displaying"; a public site needs a Commercial/B2B plan (price on request).

---

### 5. SiftingIO

URLs read (all 200, all returning the same machine-readable site overview)
- https://sifting.io/pricing
- https://sifting.io/pricing.md
- https://sifting.io/legal/terms-of-use (terms text itself NOT served)
- https://sifting.io/docs

It is a real provider site at sifting.io.

Quotes
- "SiftingIO is operated by SaltingIO LLC, a Wyoming, USA company." (no address given)
- "A free API key works (10,000 REST calls a month, 60 requests a minute, full historical depth)."
- Sources: "Where multiple independent sources are available, prices are aggregated across them"; "SiftingIO does not expose raw upstream market data or upstream timestamps." No upstream source or exchange is named.
- Use: "Applicable plan, agreement, and source terms govern data use." — no wording read on commercial use, display or redistribution.
- "provides real-time market data through REST snapshots and WebSocket streams, depending on the data feed and plan."
- pricing.md: "The canonical schema, SLA, and tier limits are identical across every market."
- **Second-hand** (a directory listing): free access "for internal, non-commercial use". Not confirmed on sifting.io.

Limits (pricing.md) — per market (Crypto, DEX & DeFi, Forex, Commodities, US Stocks)
- Free: 10,000 REST calls/mo, 60 req/min, 1 WebSocket connection, 5 symbol subscriptions, history "Up to 25+ years", best-effort SLA.
- Builder: $99/mo ($129 for US Stocks and DEX), 250,000 calls, 100 req/sec, 3 WS, 100 symbols. Pro $299/$399; Ultra $799/$1099.

Technical facts
- REST base `https://api.sifting.io`; auth `X-API-Key` header or `?api_key=`.
- WebSocket `wss://stream.sifting.io/ws/v1` (`?key=` or an initial auth message).
- OpenAPI spec advertised at https://sifting.io/openapi.yaml (not fetched; budget). Endpoint paths and field names: not read.

Verdict: UNKNOWN — terms could not be read; the data source is undisclosed and the operator is a small LLC. Do not put it on a public page until the terms-of-use text is read by a person.

---

### 6. Alpha Vantage

URLs read
- https://www.alphavantage.co/terms_of_service/ — 200 (PDF, read in full)
- https://www.alphavantage.co/premium/ — 200

Quotes (terms PDF)
- §2a: "Alpha Vantage grants the right to install, use, access, display and run the software on any computer or mobile device, where applicable, that you own or control, for personal, non-commercial use, unless you and Alpha Vantage have agreed otherwise in writing"
- "Usage falls under “commercial use” if any of the following criteria apply to you:" ... (ii) "You are using the Alpha Vantage Platform as or on behalf of a corporation, firm, partnership, trust or any other association and not as an individual." (iii) "You plan to use or provide information accessed through the Alpha Vantage Platform as part of any type of commercial activity that allows individuals or entities other than User to access information directly or indirectly even if the scope of such activity falls outside of the securities industry."
- "If you are interested in using the Alpha Vantage Platform for commercial purposes, please contact us at: premium@alphavantage.co"
- §3: "a non-exclusive, non-sublicensable, non-transferable, non-assignable, revocable license" effective when "User clicks “Get Free API Key”".
- §20: Economic Indicators and Commodities APIs "use the FRED® API" and bind you to the FRED API Terms of Use.
- No attribution clause; no explicit "redistribution" word.

Limits (premium page): free = "standard API usage limit" of 25 API requests per day; premium from "75 requests/min + premium support: $49.99/month" up to 1200/min at $249.99/month; "No daily limits."

Technical facts (memory): `https://www.alphavantage.co/query?function=...&apikey=...`.

Verdict: default licence is personal, non-commercial; giving other people access to the information as part of commercial activity is "commercial use" and needs a written agreement. A public non-clearly-non-commercial dashboard is not covered by a free key (nor automatically by a premium key).

---

### 7. Benzinga APIs

- https://www.benzinga.com/apis/ — **refused (403)**. Stopped; no other route tried.
- Not confirmed from Benzinga's own page. Only incidental first-hand evidence: Massive's pricing page sells "Partner datasets" (Benzinga, TMX, ETF Global) at "$99/month per dataset".
- Memory (unverified): keys are issued via a sales/trial flow; no perpetual free tier.

---

### 8. Crypto funding-rate history (keyless)

### (a) Deribit
URLs read
- https://docs.deribit.com/api-reference/market-data/public-get_funding_rate_history — 200
- https://docs.deribit.com/api-reference/market-data/public-get_tradingview_chart_data — 200
- https://docs.deribit.com/api-reference/market-data/public-get_instruments — 200
- Live: `GET https://www.deribit.com/api/v2/public/get_funding_rate_history?instrument_name=BTC-PERPETUAL&start_timestamp=..&end_timestamp=..` — 200

Facts
- `public/get_funding_rate_history`: params `instrument_name`, `start_timestamp`, `end_timestamp` (ms, all required); PERPETUAL instruments only; hourly rows. Response `result[]{timestamp, index_price, prev_index_price, interest_1h, interest_8h}` plus envelope `jsonrpc, usIn, usOut, usDiff, testnet`. Live 4-hour window returned 4 rows (hourly), e.g. `interest_8h: -1.1187e-05`, `interest_1h: -2.18e-07`.
- Max span / max rows per call: **not stated** in docs. (Memory: capped around 744 rows / 31 days — unverified; page in ≤30-day windows to be safe.)
- `public/get_tradingview_chart_data`: params `instrument_name`, `start_timestamp`, `end_timestamp`, `resolution` ('1','3','5','10','15','30','60','120','180','360','720','1D'/'D'). Response `result{ticks[], open[], high[], low[], close[], volume[] (base ccy), cost[] (quote ccy), status: ok|no_data}`. "Block Trades and Block RFQ trades are not included in chart prices or volume." **Docs say nothing about expired instruments**; not tested (the one live request was spent on funding history). Unconfirmed.
- `public/get_instruments`: `currency` (BTC, ETH, USDC, USDT, EURR, any) required; `kind` (future, option, spot, future_combo, option_combo, any); `expired` (bool, default false) — when true returns only instruments still in the live table with state `delivered`, i.e. **recently expired only, not the full archive**. Fields `instrument_name, expiration_timestamp, creation_timestamp, is_active, settlement_period, kind`. "Sustained rate: 1 request/second."; responses "are cached for about 1 minute".
- Deribit terms on market-data display: **not read** (no terms page fetched).

### (b) Hyperliquid
URLs read
- https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint/perpetuals — 200
- https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint — 200
- Live: `POST https://api.hyperliquid.xyz/info` — 200

Facts
- Body `{"type":"fundingHistory","coin":"BTC","startTime":<ms, inclusive, required>,"endTime":<ms, inclusive, optional, defaults to now>}`, header `Content-Type: application/json`.
- Response: array of `{coin, fundingRate (string), premium (string), time (ms int)}`; hourly. Live: `{"coin":"BTC","fundingRate":"0.0000125","premium":"-0.0003918686","time":1796767200047}`.
- "Responses that take a time range will only return 500 elements or distinct blocks of data." "To query larger ranges, use the last returned timestamp as the next `startTime` for pagination." → 500 rows ≈ 20.8 days per call.
- HIP-3 dex coins are named like `xyz:XYZ100`.

### (c) Kraken Futures
URLs read
- https://docs.kraken.com/api/docs/futures-api/trading/historical-funding-rates — 200
- Live: `GET https://futures.kraken.com/derivatives/api/v4/historicalfundingrates?symbol=PF_XBTUSD` — 200

Facts
- Documented path today: `GET https://futures.kraken.com/derivatives/api/v3/historical-funding-rates?symbol=PF_BTCUSD` (public, `security: []`). The older `v4/historicalfundingrates` path still answers 200 with the same shape.
- Response `{result:"success", serverTime, rates:[{timestamp (ISO-8601 UTC), fundingRate, relativeFundingRate}]}`, "sorted ascending by timestamp". `fundingRate` = "The absolute funding rate for the listed time period"; `relativeFundingRate` = "The relative funding rate" (use this one as the percentage rate).
- Live: 8,892 hourly rows in one response, 2025-12-03T09:00:00Z → 2026-12-09T01:00:00Z (about one year; no paging parameters). Timestamp format live is `2025-12-03T09:00:00Z` (no milliseconds; docs example shows `.000Z`).
- 400 = "Symbol is invalid or does not reference a perpetual market."

