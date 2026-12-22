# sentiment6 audit (2026-12-22)

The owner asked for two more sentiment rounds ("Do two more sentiment rounds after this one"). This is the first.
Register entry: `2026-12-22-sentiment6-matching-and-asof` (amendment, commit a, written before the corpus was labelled
and before any code).

## 1. Corpus first: does "about this asset" hold for commodities and currencies?

**Corpus.** research/sentiment6/corpus.json, 574 headlines.
- **Pool.** Every item the store-only asset views of `/api/sentiment3` listed for the commodity and currency rows of
  `relevance.ts` MACRO, one per (asset, link). It comes from sentiment5's 18:30Z read and this round's 20:30Z read:
  1,070 items over 38 assets.
- **Draw.** For each asset, sort by `sha256('sentiment6|'+asset+'|'+url)` and keep the first 24.
- **Held-out third.** `int(sha256('holdout|'+url)[0:8],16) mod 3 == 0`, which put 184 headlines in the holdout.
- **Labels.** By hand, from the headline only (the asset views carry no summary), each with a one-line reason. Every
  label was written before any rules version's level was looked at.

**Label counts.**

| | train about | train not | held-out about | held-out not |
|---|---:|---:|---:|---:|
| commodity | 56 | 199 | 36 | 103 |
| currency | 2 | 133 | 0 | 45 |
| all | 58 | 332 | 36 | 148 |

**Rules v1 (what the site runs).** Scripts: `node --experimental-strip-types scripts/sentiment6-corpus.mjs` (output in
measure-v1.txt).

| | precision | recall |
|---|---:|---:|
| train, pooled | 0.401 | 0.983 |
| held-out, pooled | 0.515 | 0.944 |
| all 574, commodity | 0.473 (of 188 said) | 0.967 |
| all 574, currency | 0.100 (of 20 said) | 1.000 |

The page published "97% right on 48" for commodities and "100% on 10" for currencies. Both figures came from
sentiment3's first-pass holdout, which drew from a different mix of headlines. On the headlines the store actually
serves, v1 is right less than half the time it says "about" for commodities, and 1 time in 10 for currencies.

What goes wrong, on the train two-thirds:
- **Company names.** "1911 Gold Provides…", "Southern Copper (SCCO)…", "Beef 'O' Brady's…", "Royal Bank of
  Canada…", "Dollar Tree…".
- **A mining company's own project, deposit or financing.** "Copper-Gold Intercepts", "Silver Stream".
- **Product recalls.** "undeclared milk".
- **Awards.** "Double Gold", "Silver Level Certification", coffee-equipment awards.
- **Research on crops.**
- **A sum of money.** "multimillion-dollar".
- **A central bank's data release.** "Bank of Japan Accounts".
- **A coin named first.** "Bitcoin dips as strong dollar…".
- **A generic "grain" that is rice.**

**Rules v2 (written from the train two-thirds only).** These changes are kept in
`relevance-v2-not-shipped.patch`. They apply to MACRO rows only. Each one skips a match that is:
- part of a name (a release verb or a ticker follows, an organisation suffix, an appointment verb before it);
- a company's own project or deal;
- a sum of money;
- a commercial bank's name;
- a central bank data release;
- in a commodity headline that is a recall, an award, research, a consumer product or a company deal;
- in a currency or commodity headline where a coin is named first;
- "grain" when the headline names another crop.

| | precision | recall |
|---|---:|---:|
| v2, train | 0.838 | 0.983 |
| v2, held-out (measured once) | 0.618 | 0.944 |

**Registered bar** (rule 2): held-out pooled precision ≥ 0.85, and ≥ v1 + 0.10, with recall ≥ v1 − 0.05. v2 met
"+0.10" (0.618 against 0.615) and recall (0.944 against 0.894), but **not 0.85**. So, by the registered rule,
**v2 did not ship and v1 stays.** The holdout was not read after it was measured.

On sentiment3's old pairs v2 also scored commodity 1.000 and 1.000. That was a regression check only, not the bar.

**What shipped instead.**
- RELEVANCE_MEASURED for commodities and currencies is now the clean corpus figure: commodity 394 headlines, 47% / 97%;
  currency 180 headlines, 10% / 100%. It is marked "fresh" (labelled before the rule ran on them), and
  sentiment-core.test.ts recomputes both from corpus.json.
- The page's measured line therefore stops overstating. No stance gate opens or closes: the stance gate reads
  STANCE_MEASURED, which is unchanged.

**What the next round needs.** A larger corpus, so a v3 can be written from more than 390 training headlines and
tested on a fresh holdout, drawn after this round's store. The gap between train and held-out (0.84 against 0.62)
says this round's v2 learnt the training spellings. Per the corpus-first rule it is not patched from the held-out
misses.

## 2. Funds (register rule 3)

`FUND_UNDERLYING` in `sentiment-core/relevance.ts`:

| Underlying | Funds |
|---|---|
| gold GC=F | GLD, IAU, GLDM, SGOL, AAAU, BAR |
| silver SI=F | SLV, SIVR |
| crude oil CL=F | USO, USL |
| Brent BZ=F | BNO |
| natural gas NG=F | UNG, UNL |
| copper HG=F | CPER |
| platinum PL=F | PPLT |
| palladium PA=F | PALL |
| corn ZC=F | CORN |
| wheat ZW=F | WEAT |
| soybeans ZS=F | SOYB |
| Treasuries ZN=F | TLT, IEF, SHY, IEI, TLH, GOVT, EDV, VGLT, VGIT, SPTL |
| US stocks ES=F | SPY, VOO, IVV, SPLG, RSP, VTI, QQQ, QQQM, DIA, IWM |
| US dollar DX-Y.NYB | UUP |
| euro EURUSD=X | FXE |
| yen JPY=X | FXY |
| pound GBPUSD=X | FXB |
| Swiss franc CHF=X | FXF |
| Canadian dollar CAD=X | FXC |
| Australian dollar AUDUSD=X | FXA |

**How a mapped fund is read.** On the fund's page (`kind=equity` in sentiment3View), the view reads its row's stored
headlines, the same query as the row's own page, plus the stories tagged with its ticker.
- "About" is the row's matcher, the fund's ticker patterns, or its full name. It never uses the fund family's first
  word ("Invesco", "SPDR"); a test checks this.
- The view says `tracks: {row, short}`, and its "looked for" line says which market it reads.
- Its measured lines are that market's (the commodity or currency figures above), so a gold fund's page carries the
  47% figure honestly.

**What does not change.** Sector funds (XLE, XLK, GDX, SMH, HYG and the rest) keep the company matcher. The daily
record (`equityViews`) is not changed.

**Before and after (20:30Z reads).**
- **Before.** All 22 fund pages read: none had a counted story, and GLD, SLV, USO, UNG, TLT and IEF had none stored at
  all.
- **After**, from the row pages at the same moment:
  - GLD reads gold's 46 "about" and 12 independent.
  - SLV reads silver's 9 and 1.
  - USO reads oil's 27 and 18.
  - UNG reads gas's 40 and 33.
  - ZN=F and ES=F were not in that read.

These counts are v1's, so about half of the commodity "about" calls are wrong (section 1). Fund pages now say so in
their measured line.

## 3. Kept copies for page-view-only writers

| Kept copy | Key | Written by | Cadence | Hosts (feeds lane) |
|---|---|---|---|---|
| News tab board, keyless readers (BBC Business, CNBC top news, Bing News topic searches, Hacker News) | `feed:news-board` | collector warm step, job "news board" | 30 min, judged by feed-cadence (warmed); age limit 48 h | feeds.bbci.co.uk, search.cnbc.com, www.bing.com, hn.algolia.com |
| Coin tapes, BTC, ETH, SOL, XRP, DOGE | `feed:coin-tape:<COIN>` (exact keys beat the on-view prefix) | collector warm step, job "coin tapes" | warmed every 30 min (the beat); a page still reads through after 1 min | api.exchange.coinbase.com |

- **How the News board is read.** A page view reads `feed:news-board` store-only and asks only the keyed searches
  (Guardian, NYT, GNews), which keep their own daily allowance. The two are merged into one board. With no copy, or
  a copy older than 75 min, the page reads every reader itself, as before.
- **Refusals.** A refusal seen while the collector reads the board is rethrown, so the feed pauses like every kept
  feed and no host is asked again on the next run.
- **Lanes.** hn.algolia.com is now reached by the bets lane and the feeds lane, so it gets a SHARED_HOSTS entry
  (owner: bets). The other hosts were already feeds-lane or reached by no lane.
- **Other coins.** Every other coin's tape stays on view, and feeds3.test's on-view example coin is now ADA.
- **Not done: a question's news box.** It needs `betDetail`, which asks the exchanges, so only the bets lane can
  refresh it. A kept copy would have to store each question's search terms and be refreshed by a bets-lane warm job,
  with keyed readers skipped. That is left for a bets-lane round.

## 4. Undated items

Share per source, 37-day window, `/api/sentiment3?part=sources` read at 20:30Z:

| Source | Undated |
|---|---|
| federal-register | 144 of 151 (95%) |
| cfpb-news | 10 of 25 (40%) |
| nasdaq-ticker | 15 of 2,335 (1%) |
| every other news source and every bet-news source | 0% (prnewswire 0 of 5,599, benzinga 0 of 601, …) |

- **Federal Register cause.** Its API gives a date only, stored as T12:00Z. A read before noon UTC, or a document
  listed ahead of its publication day, put that stamp more than 5 minutes after the fetch, so `publishedOrNull` dropped
  it. Fix: `dayStampAt` in news-pipeline.ts. A Federal Register noon stamp that is at most 3 days after the fetch is
  dated at the fetch (the site's first sight). The stored `at` is the same as before (it already fell back to the
  fetch time), so no score moves; the item simply stops counting as undated.
- **cfpb cause.** The undated items are most likely older than 365 days (publishedOrNull's year cutoff). Not changed.
- **Rule 4 shipped.**
  - An undated counted story never sets a score's as-of or freshness: `newestCounted` and `viewEvidence`'s fallback
    skip undated items.
  - The evidence line says "N counted stories have no publish time and are left out of the as-of." This shows on the
    news sentiment line, stale or not.
  - The arithmetic is unchanged.

## 5. The coordinator's 20:30Z findings

- **coindesk, newest item 12-11.**
  - The 18:30Z health counts show only "api:sources" probes (2 a day, no refusals) and no requests from the news
    step. The news step skips a host held in kv `news-sources-refusals`, and that hold lasts for good by tested design
    ("a refusal pauses that host for good").
  - So coindesk was almost certainly refused once around 12-11 and has been held since. A parse failure would still show
    news-step requests in the health counts, and there are none. coindesk was not called from this Mac.
  - The source audit now prints `newsState` per source from kv: last try, last good read, note, and the pause (host,
    time, status, why), so the next window read shows the stored reason.
  - Lifting the hold is an integrator or owner decision.
- **federal-register, 144 of 151 undated.** Explained and fixed above.
- **Yahoo largestWithin24h 33/300.**
  - The tail runs only inside the OCC window (from the OCC fetch to `windowShutsAt` the next morning), 40 reads a run,
    after the options lists. So 33 at 20:30Z, before tonight's window, is what the schedule gives.
  - To check after the overnight runs: the collector note "largest-stock tail N read, M over a day old left", and
    largestWithin24h at the next morning's window read.
- **nasdaq-ticker, refused 12-14, 2,335 items still counted.**
  - The 37-day window and the 7-day decay go by `at` (the publish time), so these items weigh less every week and
    leave the window by about 2027-01-20.
  - The stale guard (168 h) already marks a stock's score stale when its newest counted story is older than a week.
  - Nothing more was needed. Coverage will fall as they age out (section 6).
- **Lags of 100 h or more (newsroom, boj, snb, cfpb, fda-press, ema, bis).**
  - Their dates parse correctly on the fixtures. The lag comes from the first read of a slow feed, which stores its
    archive (items published weeks before the first fetch).
  - The source audit now prints `backlog` (items published more than a day before the source's first fetch in the
    window) and `lagNewP50Hours` (the median lag without them).
  - cfpb's p50 of 3,064 h is that archive.

## 6. Coverage of stocks

**Before.** sentiment5 counted 1,564 stocks tagged in 37 days, 832 with an independent story and 281 with three.
`/api/sentiment3?part=gaps` (read at 21:00Z; its cached snapshot is from 18:30Z) gives stocks with an independent story
in 37 days, by size:

| Size | Independent story / listings | Share |
|---|---|---:|
| $10B and over | 455 / 904 | 50% |
| $2B to $10B | 175 / 1,063 | 16% |
| $300M to $2B | 101 / 1,377 | 7% |
| under $300M | 20 / 594 | 3% |

Stories carrying a ticker tag, by source:

| Source | Stories | Tickers | Kind |
|---|---:|---:|---|
| nasdaq-ticker | 2,265 | 897 | independent |
| prnewswire | 1,175 | 588 | company voice |
| benzinga | 491 | 303 | media |
| newsroom | 235 | 113 | company voice |
| federal-register | 46 | 24 | |
| newswire-ca | 35 | 36 | |
| everything else | under 30 each | | |

**The finding that matters.** Nasdaq.com by ticker carries most of the mid-cap independent coverage, but it has been
refused since 12-14. Its stories leave the 37-day window by about 2027-01-20, so **mid- and small-cap coverage will
fall** to roughly what Benzinga alone carries, whatever is added below.

**Sources looked at.**

| Source | Licence and terms | Why not added |
|---|---|---|
| SEC 8-K item text (efts.sec.gov full-text search; the collector already reads SEC) | US government work, public domain; SEC fair-access limit of 10 requests a second with a declared user agent | An 8-K is the company's own filing, so under the counting rules it is company voice and can never be an independent story. It would add "a story" for many mid caps, not "three independent". sec.gov is never read from the builders' machine, so its format was not read here. It is worth adding as company voice for the catalyst and own-release lines, in the stocks lane. |
| Exchange notices (Nasdaq Trader halts and corporate actions, www.nasdaqtrader.com, already in the stocks lane) | Nasdaq Trader's public files | Exchange notices, not reporting: not an independent story. Not read again. |
| Press-release feeds already read (PR Newswire, GlobeNewswire, Cision Canada) | as in NEWS_SOURCES | Company voice by design; already in the store. |
| A replacement per-ticker media feed for Nasdaq.com | | Not looked for. Replacing Nasdaq's per-ticker news with another host's per-ticker news after Nasdaq refused is the host switch the rules forbid. |

**After.** No new source was read or added this round, so coverage is unchanged: 281 stocks with three independent
stories at sentiment5's count, and the tier table above. Moving the figure needs an owner decision:
- either a licensed per-ticker news source,
- or counting a company's own filings toward a separate "company says" line, which the counting rules keep apart
  today and which is not a score.

## Dry-run route (integrator, window only)

`GET /api/sentiment3?part=sources` (read-only; minutes :00–:09 or :30–:39). After the deploy it should print:
- per news source `backlog` and `lagNewP50Hours` beside the old lag figures;
- for federal-register, an undated count falling towards 0 as new documents come in (the old items keep their flag
  until they leave the window);
- a `newsState` array with one row per news source. coindesk's row should show `paused` with the host, time, status
  and reason stored at the refusal.

Then:
- `GET /api/sentiment3?symbol=GLD&kind=equity` should print `tracks: {"row":"GC=F","short":"gold"}`, cls
  "commodity", and gold's stored headlines.
- `GET /api/sentiment3?symbol=GC%3DF&kind=futures` should print the measured relevance line "right 47% of the time it
  was said … (394 headlines labelled by hand before the rule ran on them)".
- After the first collector run, the feed check should list `feed:news-board` and `feed:coin-tape:BTC` (and ETH,
  SOL, XRP, DOGE) as warmed and fresh.

No write to live data is made by this round. No workflow file or schedule was changed.

## Changelog lines (English; the integrator adds them to changelog.ts)

- { kind: "fix", text: "Commodity and currency pages now publish how often \"about this asset\" is really right on the headlines the site stores: 47% for commodities and 10% for currencies (574 hand-labelled headlines), not the 97% and 100% shown before." }
- { kind: "feature", text: "A fund that holds one market (gold, silver, oil, gas, Treasuries, the S&P 500 or a currency) now reads that market's headlines on its page, as well as its own." }
- { kind: "fix", text: "A story with no publish time no longer makes a sentiment score look newer than it is; the evidence line says how many were left out of the as-of." }
- { kind: "data", text: "Federal Register notices are dated at the site's first sight of them instead of being stored as undated." }
- { kind: "data", text: "The News tab's headline board and the five largest coins' trade tapes are now kept fresh by the collector every half hour, so they no longer depend on someone opening the page." }
- { kind: "data", text: "The news source audit now shows each feed's last good read, any pause after a refusal, and its lag without the archive a feed sends on its first read." }
- { kind: "fix", text: "The Mastodon hashtag table on the sentiment gauges has row headers for screen readers." }

## Not verified

- **Live behaviour.** None of the new reads ran against live data: the kept copies, the fund view and the audit's
  `newsState` are tested with fakes and PGlite only.
- **coindesk.** The cause is read from health counts and code, not from the kv row itself. The next `part=sources`
  read after the deploy shows it.
- **Yahoo tail.** Not checked overnight.
- **Fund counts.** They come from the row pages, not from fund pages read after the change.

## Left for the next round

- **Matcher.** A larger corpus and a fresh holdout for a commodity and currency matcher (v3). This round's v2 patch
  is a starting point to be measured again, not shipped.
- **A question's news box.** A kept copy written by a bets-lane warm job.
- **Coindesk.** The hold decision (integrator or owner).
- **Coverage.** See section 6.
