# Unlock round: what "personal, non-commercial" allows (2026-12-09)

Owner, 2026-12-09, asked whether the site is commercial: **"Personal non commercial"**.

The switch is `src/lib/site-terms.ts` (`SITE_NONCOMMERCIAL`, true; `SITE_NONCOMMERCIAL=0` on the host turns it off).
With it off, every reader of a source marked `personal` in `src/lib/sources4/catalog.ts` is off, and the one place
every server request passes (`net-meter.ts`) refuses their hosts, Open-Meteo, Alpha Vantage and TMDB included.

The decision changes licences, not refusals. Terms were re-read on each provider's own public pages on 2026-12-08/09
(a few polite requests per host, no account, no key, no terms accepted, no API endpoint asked). Quotes were relayed by
a page-reading tool and some are clipped: re-read the cited page before relying on one for a legal decision.
Earlier quotes: `research/sources4-verdicts.md`.

## Verdict changes

| Source | Was | Now | Env name(s) | Shown? | Other limits that still apply (quoted) |
|---|---|---|---|---|---|
| Tomorrow.io | HOLD | **BUILT, ON** (key saved as `Tomorrow_DATA`) | TOMORROW_API_KEY, TOMORROWIO_API_KEY, Tomorrow_DATA | no (internal) | "Commercial use is strictly prohibited ... in connection with self-generated accounts originated on Company's website"; must not "store or otherwise collect or copy the unaltered Datafeed"; "shall prominently display the message "Powered by Tomorrow.io" in a legible manner near such data". The terms do not say what a free account may show in public, so nothing is shown. Free rate limits are not on the pages that could be read (second-hand: 500 a day, 25 an hour). |
| Marketstack (free) | built off, "non-commercial label" caution | **allowed**, off until key | MARKETSTACK_API_KEY, MARKETSTACK_ACCESS_KEY | with credit | Pricing page: Free = "Non-Commercial Use", "100 Requests / mo", "End-of-Day Data", "1 Year History". No storage, display or credit clause for the free plan was found (marketstack.com/terms redirects to APILayer's legal hub; its SaaS agreement PDF was not opened). |
| Xweather | HOLD | built, off until both credentials | XWEATHER_CLIENT_ID + XWEATHER_CLIENT_SECRET | with credit | "The Developer tier is for non-commercial use only"; "All products ... require proper attribution" with the text "powered by Vaisala Xweather" and a link; caching allowed "provided that caching does not exceed the validity period indicated by the standard HTTP caching headers". Not stored; working copy dropped after 24 h. |
| MySportsFeeds | HOLD | built, off until key | MYSPORTSFEEDS_API_KEY | no (internal) | "It's even free for limited personal/private use!"; pricing page: "PERSONAL Pricing ... NFL ... starting at $5 per month for CORE feeds and Non-Live access"; "By default, an API subscription grants you access to the two most recent seasons"; box scores and play-by-play sit in the DETAILS add-on. No licence text on public display, credit or storage was found, and its API documentation page is a sign-in form: the reader's addresses and field names are NOT from a page read. |
| GridIron Data | HOLD | built, off until key | GRIDIRON_API_KEY | no (internal) | Prohibited: use "in a product that earns money without a commercial license"; "Resell or redistribute API data without authorization". Free: "250 requests/month" (a change log is reported to say 50): the reader uses one a day, cap 40 a month. |
| Massive (Polygon.io) | HOLD | built, off until key | MASSIVE_API_KEY, POLYGON_API_KEY | no (internal) | "solely for your own personal, non-commercial, and non-business purposes"; "license to access, download, store and use the Information ... solely for your own personal, non-business and non-commercial use"; "This license does not permit you to share Information with anyone else"; on the plan ending "delete it promptly, and in any event within thirty (30) days". Stocks Basic: "End-of-day", "2 years". The calls-a-minute figure and the API host name are not on the pages read. |
| EODHD | HOLD | built, off until key | EODHD_API_KEY | no (internal) | "permitted to store, manipulate, and analyze the data for private, non-commercial purposes"; prohibited: "Selling, reselling, retransmitting, redistributing, displaying, or granting access to the Information or Services". Free: 20 calls a day, 1 year. |
| API-Ninjas | HOLD | built, off until key | API_NINJAS_KEY | no (internal) | "you may use the Services and Output solely for personal, non-commercial purposes" and may not "share, distribute, or make available any Output ... to any third party in any form". Free: 3,000 a month, 100 an hour. |
| TheSportsDB | HOLD | built, off until key | THESPORTSDB_KEY | no (internal) | "You may use the free API to look up data and artwork while developing and testing your projects"; "Commercial apps and services ... require a Small Business subscription"; "You may import data from our official API endpoints and store it locally". The free key answers one row per request. |
| Open-Meteo | already read, owner question | already read, **question settled** | none | with credit | "You may only use the free API services for non-commercial purposes". Now behind the switch. |
| Alpha Vantage | already read, owner question | already read, **question settled** | ALPHA_VANTAGE_API_KEY, Alphaadvantage_API_Key | see note | "for personal, non-commercial use". Now behind the switch. Note: its terms count use as commercial when it goes beyond activities "private and individual in nature"; the site shows the calendar's dates. If the owner wants certainty, premium@alphavantage.co can confirm. |
| TMDB | already read, owner question | already read, **question settled** | TMDB_API_KEY, MOVIEDB_DATA | with its notice | May not "Cache, for longer than 6 months, any information obtained": enforced (below). |

## Still held, whatever the answer

| Source | Why |
|---|---|
| Tiingo (display) | Internal use only on every plan without its redistribution licence (`research/tiingo-terms.md`). The research store runs; nothing is shown. |
| Synoptic (display) | Its terms limit public data to internal purposes. Kept for research, shown nowhere. |
| OilPriceAPI | Third-party prices are for internal use only on every plan; nothing may be shown, and its EIA series are read from EIA directly. |
| Tradier | Needs a brokerage account, and data may not be passed to anyone without their own account. |
| Financial Modeling Prep, Nasdaq Data Link, IMF, API-Sports, apnews.com, Benzinga's API page, USDA FAS | Refused or unread hosts: a licence answer does not lift a refusal. |
| SportsDataIO | Trial data is scrambled. |
| SiftingIO | Its terms page did not serve; its data sources are unnamed. |
| Metals-API / Commodities-API | Skipped: 50 calls once, and Gold-API covers spot metals without a key. |

## Storage limits enforced (`src/lib/sources4/unlock.ts` KEEP_LIMIT_HOURS; `purgeLimited` runs with every sources job)

| Kept copy | Limit | Provider's words |
|---|---|---|
| feed:s4-weatherapi-forecast | 24 hours | "forecast data — maximum 24 hours" |
| feed:s4-tomorrow-forecast | 24 hours | must not "store or otherwise collect or copy the unaltered Datafeed" (a working copy only; nothing in the long store) |
| feed:s4-xweather-forecast | 24 hours | caching may not "exceed the validity period indicated by the standard HTTP caching headers" |
| feed:tmdb-films | 183 days | may not "Cache, for longer than 6 months" |
| feed:s4-massive-minutes | 30 days after the last read | "delete ... within thirty (30) days" of the plan ending |

A live reader rewrites its copy well inside each limit; the purge removes the copy of a reader that has stopped.

## The extra-forecast test and Tomorrow.io

`2026-12-08-s4-extra-forecasts` names three providers in its claim ("OpenWeatherMap, WeatherAPI.com or Visual
Crossing, whichever have keys"). It is not widened. Tomorrow.io has its own entry,
`2026-12-09-unlock-tomorrow-forecast` (family `unlock-2026-12-09`), written before the reader ran anywhere. Because
the feed may not be stored, the test keeps only a derived error per station-day, and that recorder is not built yet:
no station-day counts until it is. Xweather joins no test yet.

## Not built from a page read (check on the first live read)

- MySportsFeeds: v2.1 addresses (`/v2.1/pull/nfl/current/games.json?date=from-…-to-…`, `…/games/{YYYYMMDD-AWAY-HOME}/boxscore.json`, `/v2.1/pull/nfl/injuries.json`), HTTP Basic sign-in (key as user, `MYSPORTSFEEDS` as password) and field names are from general knowledge of that API. A different shape gives an empty read, never a wrong figure.
- Massive: the host `api.massive.com` and the `Authorization: Bearer` header are not on the documentation page read (the path, parameters and fields are).
- EODHD exchange suffixes (`.LSE`, `.XETRA`, `.PA`, `.AS`, `.SW`, `.TO`) and TheSportsDB league ids (4391, 4387, 4424, 4380) are from general knowledge.
- Tomorrow.io's hourly field (`timelines.hourly[].values.temperature`) was seen in the documentation's sample; the daily fields were not confirmed, so the reader works out each station's standard-time day from the hourly steps.
