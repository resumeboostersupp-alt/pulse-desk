# Keys: what is saved, what could be added (2026-12-09)

Names only. No value was read, printed or entered by a builder; no account was created and no terms were accepted.
Lookups ignore letter case. "Vercel name" is the exact name to use for a new key.

## Saved already and used

| Service | Saved as | Read as | What it feeds | Limit the site keeps to |
|---|---|---|---|---|
| Alpaca market data | Alpaca_Key_Marketdata, Alpaca_secret_key | ALPACA_KEY_ID, ALPACA_SECRET_KEY | prices, news | 200 calls a minute |
| Alpha Vantage | Alphaadvantage_API_Key | ALPHA_VANTAGE_API_KEY | earnings calendar (one request a day), a company's long earnings record | 20 of 25 a day, 6 kept for the calendar |
| BEA | BEA_Data_API | BEA_API_KEY | release data | 100 a minute |
| BLS | BLS_DATA_KEY | BLS_API_KEY | jobs and prices series | 500 a day |
| CoinGecko (demo) | Coingecko_Test_API | COINGECKO_DEMO_API_KEY | coin supply, community figures | 8,000 of 10,000 a month |
| CollegeFootballData | COLLEGESPORTS_DATA | CFBD_API_KEY | college football lines, ratings | 780 of 1,000 a month |
| EIA | EIA_API_Key | EIA_API_KEY | energy, weekly gasoline | none published |
| FRED | Fred_Saintlouis_Key | FRED_API_KEY | macro series | 120 a minute |
| GNews | Gnews_API_Key | GNEWS_API_KEY | news (per-event search belongs to the bet-media builder) | 80 of 100 a day |
| api.data.gov (GovInfo, Congress.gov, openFEC) | GovInfo_DATA_KEY | DATA_GOV_API_KEY | bills, filings | 1,000 an hour |
| TMDB | MOVIEDB_DATA | TMDB_API_KEY | films now showing (kept six months at most) | none |
| The Odds API | Oddsbetting_API | THE_ODDS_API_KEY | bookmaker lines | 500 credits a month |
| Pyth | PYTH_DATA_KEY | (its own reader) | live prices | n/a |
| USDA NASS Quick Stats | Quickstats_DATA | NASS_API_KEY | farm prices, stocks, herds | about 9 a day |
| SEC contact | SEC_DATA | SEC_CONTACT | the contact line SEC asks for | n/a |
| Tiingo | Tiingo_MARKETDATA | TIINGO_API_TOKEN | research store only, shown nowhere | Starter limits |
| Tomorrow.io | Tomorrow_DATA | TOMORROW_API_KEY | a fourth forecast per settlement station, kept a day, shown nowhere (new 2026-12-09) | 18 a day |

Not found on the host: any BALLDONTLIE or Synoptic name (their readers say "key found: no").

## Could be added now (personal, non-commercial use; each reader is built and waits for its key)

| Service | Sign-up site | Exact Vercel name | What it unlocks | Limits |
|---|---|---|---|---|
| MySportsFeeds | mysportsfeeds.com/contact-us (ask for personal access; free or from $5 a month) | MYSPORTSFEEDS_API_KEY | NFL games, each finished game's box score, the injury list: the NFL desk's missing box-score source. Kept for the site's models, shown nowhere. Box scores need its DETAILS add-on | no published request limit; the site asks 12 to 16 a day |
| GridIron Data | gridirondata.com | GRIDIRON_API_KEY | each NFL player's injury status, once a day (shown nowhere) | 250 a month on its pages, perhaps 50; the site uses 30 |
| Massive (formerly Polygon.io), Stocks Basic | massive.com/pricing | MASSIVE_API_KEY | one-minute bars for twelve heavily traded names, kept as a daily summary for research (shown nowhere) | end of day, 2 years, about 5 calls a minute; the site asks 8 a day |
| Marketstack, Free | marketstack.com/signup/free | MARKETSTACK_API_KEY | end-of-day prices for 60 foreign listings | 100 a month; the site asks 2 a day |
| Xweather, developer tier | xweather.com/pricing/weather-api-pay-as-you-go | XWEATHER_CLIENT_ID and XWEATHER_CLIENT_SECRET (both) | one more forecast per settlement station | 15,000 a month; the site asks 18 a day |
| EODHD, Free | eodhd.com/pricing | EODHD_API_KEY | the latest close of twelve foreign listings, as a check (shown nowhere) | 20 a day; the site asks 8 |
| API-Ninjas, Free | api-ninjas.com/pricing | API_NINJAS_KEY | NFL final scores as a cross-check (shown nowhere) | 3,000 a month; the site asks 4 a day |
| TheSportsDB | thesportsdb.com/pricing | THESPORTSDB_KEY | the last final score in four leagues, as a cross-check (shown nowhere) | 30 a minute, one row an answer; 4 a day |
| The Guardian | open-platform.theguardian.com/access | GUARDIAN_API_KEY | headlines (reader exists; turns on with the key) | 500 a day |
| New York Times | developer.nytimes.com | NYT_API_KEY | article search (reader exists; turns on with the key) | 500 a day, 5 a minute |

## Could be added (terms allow a public site; from the earlier round)

| Service | Sign-up site | Exact Vercel name | What it unlocks | Limits |
|---|---|---|---|---|
| OpenWeatherMap | home.openweathermap.org/users/sign_up | OPENWEATHERMAP_API_KEY | a forecast per station (registered test) | 60 a minute |
| WeatherAPI.com | weatherapi.com/signup.aspx | WEATHERAPI_KEY | a forecast per station; kept 24 hours | 100,000 a month |
| Visual Crossing | visualcrossing.com/sign-up | VISUALCROSSING_API_KEY | a forecast per station | 1,000 records a day |
| BALLDONTLIE | app.balldontlie.io | BALLDONTLIE_API_KEY | NBA and NFL schedules and scores | 5 a minute |
| Synoptic Data | synopticdata.com | SYNOPTIC_TOKEN | 5-minute airport readings, research only | open tier is for .edu accounts |

## The one switch

If the site ever takes payment, shows advertising or gains paying users: set `SITE_NONCOMMERCIAL` to `0` on Vercel.
Every source in the second table, and Open-Meteo, Alpha Vantage, TMDB and Tomorrow.io, stops being read at once.

## Not worth a key

Financial Modeling Prep, Nasdaq Data Link, API-Sports, Benzinga (refused or unread hosts); SportsDataIO (scrambled
trial); OilPriceAPI and Tradier (nothing may be shown or passed on); Metals-API (Gold-API covers it without a key).
