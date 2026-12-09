# Paid news search APIs: a one-page comparison (betsmedia2, 2026-12-09)

OWNER DECISION. Nothing here was bought, signed up for or accepted. Each provider's public pricing page and terms page
were read once on 2026-12-08/09; where a page did not load or did not state a figure, the cell says so.

Why this page exists: free, lawful supply is thin. With every free source the terms allow switched on, the cards still
have no on-question story for most political, sports and culture bets, because the outlets that report those (AP,
Reuters, NPR, Politico, ESPN, the trade press) either refuse automated readers, forbid them in their terms, or offer no
feed. A paid search API is the honest route to broad, robust coverage. What the site needs from one: search by a name
and a few words, results from the last 14 days, and the right to SHOW headline, outlet, time and link on a public page
and to STORE those four fields for 60 days.

| Provider | Cheapest plan for a public site | Requests | History | Coverage it states | May the site show and store headline + link? |
|---|---|---|---|---|---|
| **Event Registry (NewsAPI.ai)** | 5K: $90 a month | 5,000 searches a month, up to 100 articles each (recent news: 1 token a search) | since 2014 (archive searches cost more tokens) | "150,000+ news outlets in 50+ languages" | Yes, and the clearest: its terms say showing headlines, short excerpts, source names, dates and links is not the redistribution they forbid; storing is allowed; attribution not required |
| **GNews** | Essential: EUR 49.99 a month | 1,000 a day, up to 25 articles each, real time | since 2020 | "80,000+ sources" | Commercial use needs a paid plan; "reasonable caching" allowed; redistribution of the API itself barred; attribution optional. The free plan (in use now) is non-commercial only, 100 a day, 12 hours late |
| **Mediastack** | Standard: $24.99 a month | 10,000 a month | "historical data", depth not stated | "7,500+ news sources", 50+ countries, 13 languages | Pricing page lists "Commercial Use"; its licence text was not read (the link led to an index) |
| **TheNewsAPI** | Basic: $19 a month | 2,500 a day, 25 articles each | not stated | not stated | Unclear: its 2021 terms limit use to personal, non-commercial; a commercial public site would need it in writing |
| **NewsData.io** | price did not load | Basic 20,000 credits a month | not stated | not stated | Attribution REQUIRED ("Powered by NewsData.io API"); wording on business use is inconsistent |
| **NewsAPI.org** | Business: $449 a month | 250,000 a month, real time | 5 years | not stated | Plan is "for production and published commercial projects"; the 2020 terms bar republishing copyrighted material and say nothing explicit on headlines or storage. The free plan is development only (no production use at all) |
| **Brave Search API (news)** | $5 per 1,000 requests | pay as you go | not stated | not stated | NO for this site as built: its terms bar storing or caching results and redistribution; storage rights are a separate contract |
| **Bing News Search** | not available | - | - | - | Microsoft's page answers 404; reported retired in 2025. Not an option |

## Reading it

- For "possibly commercial, wants it robust": **Event Registry 5K ($90 a month)** is the only one whose terms plainly
  allow what the cards do (show headline, outlet, time, link; store them), with the widest stated coverage and one
  search returning up to 100 articles. 5,000 searches a month is about 165 a day: the 150 most traded uncovered events
  every day, or every open event about once a month.
- Cheapest step up from today: **GNews Essential (EUR 49.99)**. The reader for it is already built and running on the
  free plan behind the non-commercial switch; a paid key would lift it from 60 searches a day, 12 hours late, to 1,000
  a day in real time, and would stay lawful if the site ever became commercial. Its coverage is smaller than Event
  Registry's and its terms are less explicit about display.
- Not worth it here: NewsAPI.org (nine times the price for the same job), Brave (cannot store), TheNewsAPI and
  NewsData (terms unclear or attribution-bound), Bing (gone).
- None of these changes the quality bar. A paid result is stored as a headline and then passes the same relevance and
  quality rules as every other headline; most results of any search are not about the bet and are not shown.

## What the owner would do

1. Decide: stay on free sources (today), GNews Essential, or Event Registry 5K.
2. If a paid plan: sign up and accept its terms yourself (the site never does), put the key in Vercel
   (`GNEWS_API_KEY` exists already; Event Registry would be `EVENTREGISTRY_API_KEY`).
3. For GNews paid: one line changes (`GNEWS_EVENT_RULE.perDay`, and the non-commercial switch no longer gates it).
   For Event Registry: a reader of about the size of `src/lib/bet-media/search.server.ts` (a day's work), not built.

Sources read: newsapi.org/pricing, newsapi.org/terms, gnews.io/pricing, gnews.io/terms, newsdata.io/pricing,
newsdata.io/terms, newsapi.ai/plans, newsapi.ai/terms, brave.com/search/api, api-dashboard.search.brave.com/terms-of-service,
thenewsapi.com/pricing, thenewsapi.com/tos, mediastack.com/pricing. Prices are the providers' own, monthly billing.
