# Tiingo: what its terms allow (read 2026-12-09)

Owner, 2026-12-08: "I already added the tiingo app in vercel and it says it has access to 30 years of market data. It
also adds a lot of stocks so add this."

## Verdict

**Research only. Nothing from Tiingo may be shown on the site, on any plan the key can be on today.** Every plan
Tiingo sells without a separate redistribution licence, the free one, the $30 one and the $50 one, is labelled
"Internal Use Only". More stocks on the site, 30-year charts and a third price-check source all mean showing Tiingo's
data to visitors, so none of them was built. What was built is the part the terms allow: a store of daily history,
including companies that no longer trade, kept for the site's own tests and read by no page.

## How it was read

Five plain page reads of www.tiingo.com on 2026-12-09, one at a time, no account, no key, no terms accepted, no API
request. One address (`/about/terms-of-use`) answered 404, which is a missing page, not a refusal; nothing answered
403 or 429. Vercel's listing page for the integration was read once and had not loaded its content ("Loading
integration…"), so **which plan the Vercel integration gave the key is not known from reading**. The probe step
(below) is what will say. The quotes were extracted by a page-reading tool and may be clipped: re-read the page before
relying on any of them for a legal decision.

## The lines

| Page | Quote |
|---|---|
| tiingo.com/about/pricing, the "License" row, Starter and Power | "Internal Use Only" |
| same page | "Internal use means you may only use the data for your own personal use" |
| same page | "you may not display or share the data with another person or organization" |
| same page | "It is simply $30/month (or $300/year) for individuals and $50/month (or $499/year) for internal commercial use." |
| same page | "For redistribution use, our pricing is explicit and predictable on our Product pages." |
| tiingo.com/documentation/general/overview, section 1.1.6 "Permitted Use of Our Data" | "For Basic and Power accounts, data is for internal and personal use only." |
| same section | "You may not redistribute the data in any form." |
| same section | "For Commercial accounts, data is licensed for internal commercial usage." |
| same page, section 1.1.3 "Usage Limits" | "We do not rate limit to minute or second, so you are free to make your requests as you desire." |
| tiingo.com/documentation/appendix/symbology | "Tiingo supports delisted data for tickers that have not yet been recycled." |
| same page | "You may see some delisted data that ends in a digit." "These are typically tickers that are stored in our database, but we do not yet have price data." |
| tiingo.com/products/end-of-day-stock-price-data, the redistribution licence | "$250/Month for Start-ups" and "$500/Month for Enterprise" |

## Plans and stated limits

| Plan | Price | Requests an hour | A day | Different symbols a month | Download a month | Licence |
|---|---|---|---|---|---|---|
| Starter | $0 | 50 | 1,000 | 500 | 1 GB | Internal Use Only |
| Power | $30 a month, individuals | 10,000 | 100,000 | 110,684 | 40 GB | Internal Use Only |
| Commercial | $50 a month, a business's internal use | 20,000 | 150,000 | not stated on the pages read | 100 GB | Internal Use Only |
| Redistribution (display) | $250 a month start-ups, $500 a month enterprise | page lists 80,000 and 1,200,000 without saying which is which | | | 1 TB | may be shown |

"30+ Years" of daily history is on every plan; fundamentals history is "5 Years" on Starter and "15+ Years" on Power.

## The reading, and what each part of the request becomes

1. **Showing Tiingo data to visitors is not allowed** on Starter, Power or Commercial: "you may not display or share
   the data with another person or organization". That covers prices, charts built from them and a price check that
   names Tiingo's print. Not built: more stocks from Tiingo, 30-year charts, a third price-check source, dividends and
   splits from Tiingo on a page, and `closesfill` stays on its present route.
2. **Keeping the data for the site's own tests is allowed** as internal use. Built: the store and its collector step.
3. **Whose internal use?** The individual plans are "for internal and personal use only"; a business's internal use
   is the Commercial plan ($50 a month). Whether the site is commercial is the owner's open question from the sources
   round. So the collector ships switched **off**. Switching it on is the owner's statement that this research is his
   own personal use, or that the key is on the Commercial plan.
4. **Publishing test results.** A verdict ("the rule's gap was 0.4% a month, t 1.1, on 2,400 companies of which 1,500
   later stopped trading") is a statistic about the data, not the data. The terms read do not mention derived
   results. The registered tests are designed to publish only such totals: no ticker's price, return or bar, and no
   list of tickers with figures. Whether even that is "sharing the data" is a question the owner may want to put to
   Tiingo before the first result is published; it is listed as an owner decision.
5. **The supported-tickers file** (apimedia.tiingo.com/docs/tiingo/daily/supported_tickers.zip) is public and needs no
   key. No terms for it were found on the pages read. It is treated as Tiingo data: read once by the deployed server,
   kept in the research store, shown nowhere.

## What would allow display

Tiingo's redistribution licence: $250 a month for start-ups, $500 a month for enterprise, by its product page (the
terms themselves are agreed with Tiingo, not read here). No purchase was made and no terms were accepted. That is an
owner decision; the items in point 1 are what it would unlock.

## Limits the site keeps

80% of each stated limit, taken from a count in the database before every request (`api_quota`, ids `tiingo`,
`tiingo-symbols`, `tiingo-kb`):

| | Starter (default) | Power or Commercial |
|---|---|---|
| Requests an hour | 40 | 240 (the site's own ceiling, far under 8,000) |
| Requests a day | 800 | 2,400 (own ceiling) |
| Different symbols a month | 400 | 88,547 |
| Download a month | 800 MB | 32,000 MB |

The caps follow Starter until someone sets the plan with `/api/jobs?tiingo=plan&name=power` (or `commercial`). A 403,
429 or challenge page pauses every Tiingo request for a day; a 401 stops the step until it is switched on again. The
key is sent only in the `Authorization` header and is written to no log, note or row. On Starter the binding limit is
symbols: 400 a month, so the 2,400-ticker sample the tests wait for takes six months; on Power it takes a day or two.
