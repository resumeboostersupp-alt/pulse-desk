# sentiment7 audit (2026-12-22)

The second of the two extra sentiment rounds. Every rule here was registered first, in part a (register family
`sentiment7-2026-12-22`): the no-lean rule and the v3 corpus (amendment), the corpus pool widening (amendment), the
live record of the shown tone, and the two descriptive reads.

## What changed

1. **No-lean rule** (`toneGate`, src/lib/sentiment-core/measured.ts). A class shows a tone only when its headline
   matching was measured on fresh hand labels, on 30 pairs or more, at 80% precision or better. On the figures as they
   stand (sentiment6's corpus), **stocks (equity) and coins (crypto) show a tone; commodities, currencies, indexes and
   rates show none.** Their pages, folds, boards and plain lines say "Headline matching is right only N% of the time
   for this market; no tone is shown." in place of the score, the lean word, the up/down counts, the 24-hour and 7-day
   moves, the stance chips, the trend, the comparison and the media6 features. Funds that hold one market (GLD, USO and
   the rest) read as that market on their pages, so they show no tone either. The daily records are unchanged.
2. **Agreement display** (src/lib/sentiment7/agreement.ts, in the saying block). "Against the other readings" lists
   each reading by name and value as agreeing or disagreeing with the media score. Nothing is averaged. A reading under
   20 has "no clear lean", a stale or missing one is "not read", and a media score under 20 is "mixed". It is display
   only.
3. **Stopped-source note** (`stoppedSourceLine`, sentiment3.ts). When more than half of a stock's counted stories came
   from Nasdaq.com's per-ticker feed (refused since 2026-12-14), the page says that those stories leave the window by
   about 2027-01-20.
4. **Live record** (src/lib/sentiment7/live.ts, live.server.ts). This runs as its own job (/api/sentiment7?mode=live)
   and its own workflow (.github/workflows/sentiment7-live.yml), in a separate commit. **The new schedule is 21:33 and
   23:03 UTC on weekdays**, and the job waits for the database window. The first record is the 2026-12-28 session, and
   the **first grade is the 2027-01-05 close**. It is judged on 2027-06-30. PRIMARY is L5(equity). Expected: no edge.
   The registration names the job /api/jobs?mode=sentiment7-live. It is served at /api/sentiment7?mode=live instead,
   with its own function (JOB_ROUTES), because outside2 changes src/routes/api/jobs.ts this round. The rule, the
   window, the workflow and the record are the same.
5. **Descriptive reads.** /api/sentiment3?part=events (score change across earnings, sentiment4 events and 8-Ks) and
   ?part=betstance (bet stance against the price move before and after the site first saw the story). Both are window
   only and read only, with no BH. Neither result has been read yet, because the routes are not deployed.
6. **Corpus route.** /api/sentiment3?part=corpus&symbol=GC=F returns one market row's stored headlines with no
   matching fields (amendment 2026-12-22-sentiment7-corpus-pool-widened), so the 600-headline corpus can be drawn.

## v3 matcher: not measured this round

At the 22:30Z read, the pool of rule 3 held 404 fresh items over 18 assets, short of the 600 required. The asset
views list only the newest 60 headlines per row. As registered (amendment, before any label), the pool also takes the
part=corpus answers once they are deployed. **No headline was labelled and no v3 measurement was taken.** The draft
v3 (macro context words), written from sentiment6's corpus only, is kept outside the repo. On that training corpus
alone, pooled commodity+fx precision was 0.84 and recall 0.95 (v1 0.44 / 0.97). That is training-set fit, not a
result. RELEVANCE_MEASURED is unchanged.

## Dry-run routes (integrator, window only)

- `GET /api/sentiment3?part=live` should print `{ok:true, part:"live", live:{firstDay:"2026-12-28", firstGrade:"2027-01-05", judgeOn:"2027-06-30", records:0, ...}}` until the 2026-12-28 session closes.
- `GET /api/sentiment7?mode=live` (Bearer CRON_SECRET, window only, 409 outside). Before 2026-12-28 it should answer `{ok:true, wrote:"records start with the 2026-12-28 session", graded:0, ...}` and write nothing.
- `GET /api/sentiment3?part=corpus&symbol=GC=F` should list up to 400 `{title,url,outlet,at}` with no level or stance fields; a stock symbol gives 404.
- `GET /api/sentiment3?part=events` should give `change.cells` (all, earnings, 8-K, sentiment4 kinds) with `meanAbsChange` and the `base`; `sources` counts each feed.
- `GET /api/sentiment3?part=betstance` should give `models[].result.pooled.follows/leads` Wilson shares, per venue.

## Changelog lines

- feature: Commodity, currency, index and rates pages no longer show a news tone, because headline matching for them is right less than 80% of the time; you see the stories and the reason instead.
- feature: A stock's or coin's news block now names each other reading (options, short interest, crowd price, analysts) as agreeing or disagreeing with the news tone, instead of averaging them away.
- data: A stock whose news came mostly from Nasdaq.com's ticker feed now says that source has stopped and its stories leave the window by about January 20, 2027.
- model: The news tone each page shows is now written down every session and graded five sessions later, so you can check from January 5, 2027 whether it ever led the price.

## Skipped as low value

- A v4 matcher (the registration rules out a v4 this round).
- An averaged agreement score (rule 6 forbids it).
- Showing the media6 features on hidden classes.
