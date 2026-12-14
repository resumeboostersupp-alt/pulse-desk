# sentiment4 plan: hedge-fund-grade sentiment, bets first (Part 1, 2026-12-14)

Owner, verbatim: "can we upgrade our media sources and try to come up with a state of the art way to measure sentiment
analysis on everything"; "lets make an enterprise hedge fund grade sentiment analysis capability"; "apply our enterprise
grade sentiment analysis to kalshi and polymarket bets as well"; "Upgrade our kalshi and polymarket tabs and making sure
we're using sentiment analysis on each bet". Owner decided 2026-12-14: no GNews/Guardian/NYT keys, no Claude-API news
reading; free sources and free models in GitHub Actions only; Bing's free news feed at 400 a day (already the value in
`EVENT_READERS.bing.perDay`, search.server.ts: nothing to change).

Plain words first: the site already has a careful, rule-based reading of each headline's stance toward a bet's Yes
(betsmedia3, measured 0.90 on a held-out half where "always neutral" scores 0.674; weakest point: "supports Yes" is right
only 73% of the time). It reads headlines only, keeps no history of when a story was first linked, keeps no per-story
score history, and shows the balance only inside the opened drawer. Stocks have word-list tone (sentiment-core, 754
labelled pairs). Nothing has passed a test as a predictor. This plan adds a transformer stance model run free in
Actions, a point-in-time store, per-bet signals, one mood line on every card, and registered tests, bets first.

## 1. What is scored today

| Asset | Sources (stored) | Method | Accuracy measured | Shown | Tested as a signal |
|---|---|---|---|---|---|
| Kalshi + Polymarket | `bet_news` (headline, outlet, time, link): official feeds (Fed, ECB, BoE, agencies, CFTC soon), outlets' RSS where terms allow, Bing News RSS search 400/day, Hacker News, GNews 60/day (key present), Google News (paused to 12-15); matcher v5 (precision 0.915 on a fresh popular set; v6 in betsnext's patch, 0.950 in sample) | `bet-media/stance.ts` v1: per-frame rules (rates, level, results, side, event, exact) on the headline; balance over 7 d with 2-per-outlet cap | 421 hand-labelled pairs, split dev/holdout in advance: holdout acc 0.900, yes P 0.727 R 0.727, no P 0.886 R 1.0 | drawer "Stance toward ...", per-story tag | `bet-media-forward-v3..v6` (tone/spike/gap after fees), judged 2027-06-30; nothing judged |
| Stocks, funds | Yahoo per-company titles (40 reads/run), `news_items` (65% companies' own releases), Nasdaq.com RSS top-150 rotation | sentiment-core v1 stance rules (finance cues, negation, "despite/but"), outlet tiers, expert vs public | 754 labelled pairs (sentiment3 fixture) | "What people are saying" block, Sentiment sub-tab | sentiment3 forward tests filling in |
| Crypto | The Block, Decrypt (CoinDesk reader stopped after a refusal) | same core | same fixture (few crypto pairs) | same | same |
| Commodities, currencies, macro | few headlines; COT, EIA, central-bank rates are data, not text | same core | not per class | same | same |

Volume per day by asset type and bet category: not readable from this machine (needs the database). The new pending
route reports it on its first run (pairs by category and venue, stories per day) and Data status keeps it per run.
Known from betsread part 1 (deployed 4348cac): 18.5% of the 200 most traded open events had 3+ articles (Polymarket
8.3%, Kalshi 30.8%); Politics/Economy/Culture 0-4% of popular bets.

Known failure modes (seen in the labelled misses and betsread's wrong-article list): yes calls on previews and
questions ("could X win?"), "beats estimates but guides lower" (mixed, main-clause rule helps), negation scope ("not
expected to cut"), headline vs body (body is never stored: by design, copyright), entity mix-ups (another team with
the same nickname, a volleyball "Final Four"), stale price stories on one-day questions, syndicated copies counted
twice (folded by URL/title today), one outlet flooding a card (2-per-outlet cap).

How it is checked today: regression tests recompute STANCE_MEASURED from the fixture and fail on drift; matcher
precision re-labelled per version; register entries forward-only.

## 2. State of the art, free to run

Run in GitHub Actions (public repo: free CPU minutes), Python + `transformers` CPU, models cached with
actions/cache; no model on Vercel; scores written back through the authenticated job route (CRON_SECRET, existing
pattern), inside the database window (first 10 minutes of each half hour).

- **Stance toward a specific claim (bets): NLI cross-encoders.** Premise = headline; two hypotheses built by a pure,
  tested TS function from the question + outcome + frame ("Jon Ossoff will win the 2026 Georgia Senate race." and its
  negation). P(entail pro), P(entail con) -> yes / no / neutral by margins chosen on the dev half only.
  Candidates (licences to be confirmed from the model cards inside the eval run, recorded in its output):
  1. `MoritzLaurer/deberta-v3-base-zeroshot-v2.0` (MIT; 184M; trained for zero-shot with entail / not-entail).
  2. `MoritzLaurer/DeBERTa-v3-large-mnli-fever-anli-ling-wanli` (MIT; 435M; 3-way NLI; strongest public NLI of its size).
  3. `cross-encoder/nli-deberta-v3-xsmall` (Apache-2.0; 22M backbone; the speed floor).
  Plus the ensemble "rules first, model where rules say neutral" and "model with the rules' frame guard" (exact-range
  outcomes stay neutral). Compared on the existing 421-pair set (dev 200 / holdout 221, split before any model ran),
  then confirmed on a FRESH 300-pair set labelled from live cards after the config is frozen (held-out-2).
- **Financial sentiment toward a company (stocks, stage d):** FinBERT-class vs NLI-aspect ("This is good news for
  {company}"): `ProsusAI/finbert` (licence on the card to be confirmed in the eval; drop if unclear),
  `mrm8488/distilroberta-finetuned-financial-news-sentiment-analysis` (Apache-2.0), and candidate 1 above as an
  aspect-level NLI reader (sentiment toward THIS company, not the article). Same 754-pair fixture split.
- **Event tagging:** NLI zero-shot over a fixed label set (guidance cut/raise, downgrade/upgrade, lawsuit/probe, FDA
  decision, contract win, M&A, offering/dilution, management exit) checked against sentiment-core's rule tags; rules
  keep precedence where they fire.
- **Novelty:** near-duplicate fold (normalised title shingles, Jaccard >= 0.6 within 72 h) + "first seen" from the
  point-in-time link table; a story's novelty = 1 / (cluster size so far).
- **Source weighting:** fixed in advance from sentiment-core outlet tiers (wire/major 1.0, trade 0.7, blog/aggregator
  0.4, own-voice 0 for media). A *measured* reliability weight (outlet's past stance agreement with settlement) only
  after a registered test; never fitted on the outcomes it is then judged on.
- **Time decay:** half-life tied to the question's horizon: hours to close / 4, clamped 6 h .. 7 d (a game reads the
  last hours, an election the last weeks).
- **LLM option (owner decided NO, not built):** for the record, reading ~5k new (headline, question) pairs a day with a
  small Claude model would cost on the order of a few dollars a day; not proposed again.

## 3. Media sources

Free channels are nearly exhausted (sources2 note: about 200 hosts already read). What is left, by gap:
- Politics / Economy / Culture bets (0-4% covered): the lever is QUERY quality on the keyless Bing feed (400/day) and
  Google News when the pause lifts (12-15): one query per event built from the claim's entities, popular-200 first
  (betsread's queue). Official records: CFTC press (sources2-a), Senate roll-call votes (sources2-b) for confirmation and
  bill questions; House roll-calls when the file address is confirmed.
- Sports: official league/injury feeds already read; no new host proposed.
- Crypto: CoinDesk reader stopped after a refusal (do not retry); Cointelegraph terms unclear (not added).
- Not re-proposed: Fox (robots), Business Wire (terms), Upbit, Redfin, ABS/FAA/Baker Hughes (refused), reddit, Bluesky,
  GDELT, Google Trends, Wikipedia, apnews, benzinga API, nasdaq.com (refused hosts).
- Keys (owner said NO; listed only for what they would add): GNews paid (more than 100/day), Guardian (UK politics,
  full-text search, free key), NYT (US politics archive search, free key).
- GNews overrun (dataaudit4: 185 asks in 24 h on a 100/day plan): two callers counted separately and one counted per
  server instance in memory: `outside/gnews-news.ts` (gate 90/day PER INSTANCE) and `bet-media/search.server.ts`
  (60/day in `bet_news_asks`). Fix in stage a0: both take from one database counter (`takeQuota(sql, "gnews")`,
  api_quota, 90/day = 100 minus a margin of 10) before every request; Data status / health line names it.

## 4. Tests to register (before any outcome)

Bets (stage a, registered in this patch):
- T1 `2026-12-14-sentiment4-bet-stance-model`: the dev-chosen stance reader (model, template, margins, ensemble picked by
  dev macro-F1 with a fixed tie rule) is measured ONCE on the 221-pair holdout and later on held-out-2 (300 fresh live
  pairs labelled after the freeze). It replaces rules v1 on the cards only if holdout accuracy >= 0.90 (rules v1's
  figure) AND yes and no precision >= 0.80 on both sets; otherwise rules v1 stay and the model's scores are kept as a
  shadow record.
- T2 `2026-12-14-sentiment4-bet-leadlag`: does stance-weighted mood (or abnormal buzz) move ahead of the bet's price?
  Daily and intraday point-in-time marks; signal = mood change over the last 24 h; outcome = the leading outcome's mid
  change over the NEXT 24 h / 7 d (prices strictly after the mark time); trade after the taker fee at the ask/bid.
- T3 `2026-12-14-sentiment4-bet-gap`: mood-vs-price gap (mood leaning Yes while the price is below 50 and fell, and the
  mirror) predicts the next move after fees, and/or settlement: Brier of (price + k * gap) against Brier of the price
  alone, k fixed in advance (0.05), by category and venue.
- T4 `2026-12-14-sentiment4-mood-calibration`: when the card says "leans Yes", how often Yes settles vs the price
  at the mark (calibration table, N per band); display-only check.
Pass rules, minimum N, judge dates, BH correction and costs in the register entries (same bar style as
bet-media-forward: 2 grouped SE in both halves, BH q = 0.10 across cells).

Stocks and the other assets (stage e, registered before their recorder runs): next-day / 5-day return IC by horizon
of the new entity score vs the old sentiment-core score, by asset type, Newey-West t; decay curve 1..20 sessions;
turnover; event studies (downgrade, guidance, lawsuit, FDA, contract) by size band with costs, each registered before
reading; monthly decay re-check.

## 5. Stages (bets first)

- **a0** GNews: one shared database counter for every caller (failing-first test). Small.
- **a** Bet stance pipeline: migration 0112 (point-in-time: `sent_links` first-seen per story-event, `sent_bet_stance`
  append-only per story x outcome x model version, `sent_runs` lineage, `bet_mood` current + `bet_mood_marks` daily
  forward record with the price at that moment); claim builder (pure TS, tested); `/api/jobs?sentiment=pending|store`
  (CRON_SECRET, DB window); `.github/workflows/sentiment-score.yml` (hourly, cached models, popular-200 first, at most
  N pairs a run); mood computation (stance-weighted, decayed to the horizon, outlet-capped, tier-weighted, novelty,
  buzz vs own baseline, dispersion); mood line supplied to cards via `cardReadings` (`CardReading.mood`) and a
  `<MoodLine>` component betsnext places ("Recent coverage leans toward Yes: 7 of 9 articles, 3 new today" + "not
  tested yet"); bets with no articles say so. Model eval workflow (on push of the eval files) writes the comparison.
- **b** Bets view in a Sentiment tab (biggest mood-vs-price gaps, biggest buzz); Data status lineage (model version,
  items per run, publish-to-score latency, coverage by category, failures) and the health alert when scoring stops or
  coverage drops; held-out-2 labelling.
- **c** Entity resolution alias table (tickers, share classes, common-word tickers ALL/IT/NOW, renames, coins,
  commodities) with tests; ambiguous dropped.
- **d** Stocks/coins/commodities: FinBERT-class vs NLI-aspect comparison, Actions scoring of stored stock headlines,
  per-entity daily/intraday scores, buzz, dispersion; sector/market indices.
- **e** Registered stock tests + recorder, event studies, IC/decay; Track record forward lines.
- **f** Sentiment tab for assets (indices, movers in mood and buzz, each signal's status), monthly decay re-check.

## Owner decisions
- None blocking. Recorded: no paid keys, no LLM reading (decided). Model licences are MIT/Apache-2.0 (confirmed per
  card in the eval output before anything ships); a model whose card has no clear licence is not used.
- The repository secret CRON_SECRET is the only secret the scoring job needs (already used by 12 workflows).
