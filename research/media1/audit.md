# media1 audit (2026-12-21)

Branch `builder/media1` from refs/remotes/origin/main f424dae9. Ranked list: candidates.md.

## How hosts were checked

From the builder's machine, one host at a time, User-Agent "PulseDesk/1.0 (personal research; feed format check)":
robots.txt, then (3 s later, only if robots.txt answered without a refusal or challenge) one read of the feed to check
its format. That is two requests per host. Terms pages were read with WebFetch (one page each, not from this Mac),
and searches were used where no terms page was known. No key, account or terms acceptance. No refused host was
contacted, by any route.

| Host | robots.txt | Feed | Terms read |
|---|---|---|---|
| blog.kraken.com | 200, disallows /u/ and /lp/ | 200 RSS (redirected to /rss/asset-listings.xml), 20 items | www.kraken.com/legal and /legal/global-terms |
| centerforpolitics.org | **403, "Just a moment..." bot check** | not asked | none |
| www.pewresearch.org | 200, disallows search paths | 200 RSS, 100 items, newest 2026-12-19 | /about/terms-and-conditions/ |
| news.ballotpedia.org | 200, disallows /wp-admin/ | 200 RSS, 20 items, newest 2026-12-20 | /republication-guidelines/ (a first guess, /terms-of-use/, answered 404) |
| www.mlbtraderumors.com | 200 | 200 RSS | none (already judged by betsmedia4) |
| www.natesilver.net | 200, blocks GPTBot, ClaudeBot and others by name | 200 RSS | substack.com/tos |
| news.polymarket.com | 200 | 200 RSS, weekly, cryptic titles | substack.com/tos |
| www.calculatedriskblog.com | 200 (empty) | 200, redirected to feeds.feedburner.com; newest 2026-01-12 | none |
| split-ticket.org | 200 | 200 RSS, newest 2025-10-20 | none |
| emersoncollegepolling.com | 200, every path allowed, crawl delay 10 s | 200 RSS, 10 items, newest 2026-12-10 | /terms-of-use/ answered 404; search found no terms page |
| maristpoll.marist.edu | 200, crawl delay 10 s | 200 RSS, column posts only | none |
| www.270towin.com | 200 (content signals as a condition of access) | guessed /news/rss answered 404 | none |
| finnhub.io | not asked | not asked | /terms-of-service |
| www.marketaux.com | not asked | not asked | /terms answered 404 |

Refused: **centerforpolitics.org** (403 with a bot check). Added to src/lib/ingest/refused-hosts.ts (scope builder
machine, since 2026-12-21) and to BET_NEWS_NOT_ADDED. Not asked again.

## What was built and where it shows

All three go into the event cards' general-news reader (bet-media/sources.ts BET_NEWS_SOURCES), the one the Bets tab
cards and question pages read ("What the media is saying"). Same rules as every feed there: one host per run, at most
two feeds a run, a 403/418/429/451 or a page instead of a feed pauses the host until a person clears it, headline,
outlet, time and link kept (never the summary or text), kept 60 days.

| Source | State | Interval | Tier (bet-media/quality.ts) | Data status row | Watch |
|---|---|---|---|---|---|
| Pew Research Center | read while the site is non-commercial (SITE_NONCOMMERCIAL) | 6 h | 2 | pew-research-rss | bet-news-refusals |
| Ballotpedia News | off until BET_NEWS_ON names `ballotpedia-news` | 3 h | 2 | ballotpedia-news-rss | bet-news-refusals |
| Emerson College Polling | off until BET_NEWS_ON names `emerson-polls` | 6 h (robots crawl delay 10 s) | 2 | emerson-polls-rss | bet-news-refusals |

- Freshness ("read clock"): the event-card reader keeps each source's last good read and marks a switched-on source
  QUIET after three intervals or two days without one (`mediaHealth`, shown under /api/health?detail=1, key betMedia.media.sources);
  the three sources join that without new code. They write no `feed:` key, so no FEED_MAX_AGE_HOURS rule is needed.
- Lineage: each headline is stored with its source id and outlet (`bet_news.source`, `.outlet`), and the card names
  the outlet; the Data status rows name the host, the file and the terms.
- Headline dedup across sources: the cards' `sameStory` rule folds copies of one headline (outlet suffixes, case,
  80% shared words on six-word titles) into one story. Tested on the stored copy: an Emerson release and a re-posted
  copy under another outlet's link are one story on a 2028 nominee card.
- Test: src/lib/outside/media1.test.ts (6 tests, picked up by the existing `src/lib/outside/*.test.ts` pattern, so
  package.json is untouched), on src/lib/__fixtures__/media1/*.xml (each feed cut to five items' title, link and date).
- Not added, with reasons, to BET_NEWS_NOT_ADDED (event cards) and NEWS_REFUSED (news pipeline: Kraken, Finnhub,
  Marketaux), so Sources › News sources says why.

## Measured: what the cards' matcher does with these headlines (N = 15 stored headlines, 3 sample cards)

Run locally on the stored copies against three Politics cards (Trump approval on Dec 31, Republican nominee 2028,
Texas Senate 2026), clocks set the day after each release: **0 of 15 placed on a card**. The matcher (frozen rules,
relevance.ts) asks for a candidate's full name and the office in its own words: "Rubio Leads 2028 GOP Nomination
Contest" is not matched; "Marco Rubio leads 2028 Republican presidential nomination poll" is. An approval-rating card
reads names, not figures, so "Trump Ends Year with 35% Job Approval" is not placed either. So the honest value today is
small: Pew adds background headlines, and Emerson and Ballotpedia would add few on-question stories until the matcher
reads "GOP" for Republican and surnames alone. That is a matcher change for a registered test, not done here.

## Checks (real exit codes)

- `node --experimental-strip-types --test` on media1.test.ts plus every test that greps or imports the files changed
  (bet-media suite, connections, source-watch, feeds3, feeds4, feed-max-age, feeds-health, tab-freshness, read-clock,
  news-pipeline, media7 sources, sources4, sources5, owneryes, unlock, health, sentiment-core, test-list and others;
  36 files): **exit 0, 498 pass, 0 fail**; under `NODE_OPTIONS="--import $PWD/scripts/clock-ahead.mjs"`: **exit 0,
  498 pass, 0 fail**.
- eslint on the changed files: exit 0. Full typecheck and build: CI.
- Diff grepped for the owner's name, local paths and email: none.

## What the integrator must do or run

1. After deploy, with the site non-commercial, the next bet-news runs read Pew; check
   `curl -s -H "Authorization: Bearer $CRON_SECRET" "<site>/api/health?detail=1"` at betMedia.media.sources:
   `pew-research` "on" with a lastOk, `ballotpedia-news` and `emerson-polls` "off".
2. Changelog lines (changelog.ts left to the integrator):
   - data: "Bet event cards: Pew Research Center headlines are read behind the site's non-commercial switch (headline, outlet, time and link only, credited to Pew), so a Politics, Economy or Culture card can show Pew's survey findings as background."
   - data: "Emerson College Polling releases and Ballotpedia News are built for the bet event cards but stay off until the owner names them in BET_NEWS_ON: Emerson has no terms page, and Ballotpedia's guidelines say not to scrape its site."
   - data: "Sources › News sources lists nine more entries checked and not added, each with its reason (Crystal Ball refused, Kraken and Finnhub terms, Substack newsletters, stale or column-only feeds)."

## Deliberately skipped as low value

- A matcher change so "GOP" reads as Republican and surnames alone count: the change that would make these feeds pay,
  but the matcher's rules are frozen behind registered tests; it needs its own registered test first.
- More poll and newsletter feeds (Quinnipiac, Marquette, Silver Bulletin mirrors): same matcher limit, and most have
  no readable terms.
- Exchange status pages (Kraken, Coinbase status): outages, not price-moving news; no card or tab asks.

## Owner decisions

1. Emerson College Polling: switch on (`BET_NEWS_ON=emerson-polls`)? No terms page exists; its releases are issued for
   the press to cite. Highest-value item of this pass.
2. Ballotpedia News: switch on (`BET_NEWS_ON=ballotpedia-news`)? Its guidelines say "Don't scrape the website".
3. Marketaux (MARKETAUX_API_TOKEN): only after reading its terms; nothing built.
