# sentiment4 hand-back: Part 1 + stages a0 and a (bets first), 2026-12-14

Patch: patches/sentiment4-a.patch (8 commits on refs/remotes/origin/builder/integrator a095f994; branch sentiment4,
pushed as builder/sentiment4). Plan: research/sentiment4-plan.md (sent early).

## a0: GNews one counter (dataaudit4's 185 asks in a day)
Cause: two callers, counted apart. `outside/gnews-news.ts` kept an in-memory gate of 90 a day PER SERVER INSTANCE;
`bet-media/search.server.ts` counted its own 60 a day in bet_news_asks. Nobody called the database quota "gnews".
Fix: both take one request from `takeQuota(sql, "gnews")` (api_quota, every instance) before asking
(`outside/gnews-quota.ts`); the rule is 90 a day = the plan's 100 minus 10; their own caps still apply under it. The
quota line on Data status names it ("the site stops at 90, one shared count for every caller"). Failing-first:
research/sentiment4-data/a0-failing-first.log (4 of 4 failed before). Bing: already 400 a day (no change).

## a: bet stance and mood
- Point-in-time store, migration **0112_sentiment4** (additive; Data status row "bet-stance"): `sent_links` (first time
  this site saw a story linked to an event; never updated), `sent_bet_stance` (append-only per event x outcome x story
  x model revision x claim version: probabilities + stance), `sent_runs` (lineage: model, pairs, scored, failed, ms,
  publish-to-score latency p50/p90), `bet_mood` (current), `bet_mood_marks` (forward record, one per event/outcome/day
  from 12:00 UTC, never rewritten; prices joined at grading time strictly after the mark).
- Claim builder `sentiment4/claim.ts`: question + outcome -> PRO/CON sentences, frame taken from the rule reader so the
  two never disagree on what an outcome wants; ranges, totals, weather, negative outcomes, "who will X pardon" make no
  claim (neutral). 39 of 209 fixture targets have no claim.
- Mood `sentiment4/mood.ts`: half-life = a quarter of the time to close, clamped 6 h..7 d, window 3 half-lives (max 21 d);
  a story counts only from its first_seen (its age runs from its own earlier date); copies folded (word-pair Jaccard
  >= 0.6 within 72 h); <= 2 per outlet; tier weights 1/0.7/0.4; score, buzz vs the event's own usual day (needs 3
  earlier days), dispersion. Line e.g. 'Recent coverage leans toward "Marine Le Pen": 3 of 4 articles, 2 new today.' +
  "not tested yet" linked to 2026-12-14-sentiment4-bet-leadlag. No coverage: "Coverage mood: no matched coverage yet."
- Job route: `GET /api/jobs?sentiment=pending[&limit]` (stamps links, refreshes the moods of the 1,500 most traded covered
  events, returns unscored pairs), `?sentiment=status`, `POST ?sentiment=store` (<= 400 KB); all CRON_SECRET, pending and
  store only in the DB window.
- Workflows: `sentiment-score.yml` hourly at :48 (driver waits for the :00 window; 2,000 pairs a run; batches of 400;
  models cached; never on Vercel) and `sentiment-eval.yml` (the registered check; on push of its inputs or by hand).
- Cards: `cardReadings` attaches `media.mood` (one bet_mood read per page); `MediaSection` shows `<MoodLine>` above
  "About this question" on every opened card and drawer that uses it. `src/components/mood-line.tsx` (with `compact`) is
  for betsnext to place on the collapsed card; I did not restyle cards.

## Registered BEFORE any model ran or any mark existed (register.json append-only + test-ledger rows)
2026-12-14-sentiment4-bet-stance-model, -bet-leadlag, -bet-gap, -mood-calibration (judge date 2027-06-30 for the three
forward ones; BH q=0.10 across 7 cells; fees counted).

## Result of the stance-model check (Actions run 49222781279; research/sentiment4-data/stance-check-1.json)
| reader (holdout, 221 pairs) | accuracy | yes P | no P | speed on the runner |
|---|---|---|---|---|
| rule reader v1 (reference) | 0.900 | 0.727 | 0.886 | - |
| chosen on dev: deberta-v3-base-zeroshot-v2.0 (MIT), rules first, tau 0.5, margin 0.6 | 0.891 | 0.706 | 0.867 | 8.6 pairs/s |
| DeBERTa-v3-large-mnli-fever-anli-ling-wanli (MIT), best dev config (same mode) | 0.891 | 0.706 | 0.867 | 2.6 pairs/s |
| nli-deberta-v3-xsmall (Apache-2.0), best dev config | 0.882 | 0.667 | 0.867 | 33 pairs/s |
| model alone, best dev config (base / large / xsmall) | 0.742 / 0.674 / 0.774 | 0.80 / 0 / 0.75 | 0.91 / 0.67 / 0.80 | |
Always-neutral scores 0.674. **Verdict: did not pass** (bars 0.90 accuracy, 0.80 yes and no precision). The cards keep
the rule reader; the base model keeps scoring as a pinned shadow record (rev 8e7e5af5983a). Honest reading: zero-shot NLI
on headline + generated claim is far weaker than the finance/bet-specific rules on this site's headlines; the dev half
also flatters the rules (written from it: 0.97). A better model needs labelled training data (a fine-tune on a few
thousand labelled pairs) as a NEW registered entry, not a re-tune of this one.

## Checks (real exit codes)
- node --test explicit lists after the rebase: sentiment4 (2 files), gnews-quota, gnews-news, bet-media search/media/
  bet-media/stance, test-ledger, api-quotas, dataaudit4, data-status, bets-grade: 112 pass, 0 fail (exit 0); scripts
  sentiment4-score, actions-upkeep-lib, ci-workflow: 9 pass, 0 fail.
- changelog.ts imported after the rebase: parses (312 releases).
- GitHub CI on builder/sentiment4, run 49223785743 on 49599704 (stage a after the rebase): npm ci, typecheck, full npm test, build: SUCCESS. Eval workflow runs 49222781279 and 49223785673: success.
- Stage b start (69d87cd1, after that CI run): dead-man check `bet-stance-age` (newest sent_runs row, limit 6 h) in /api/health's daily block, so the Health alert reports a stopped scoring job; data-status tests 7/7 locally; CI on the final head is running at hand-back.
- Local tsc: not run (another typecheck was running; CI runs it).

## Not verified
- Nothing on the deployed site (bet tabs are never opened locally). The pending route's runtime on the real bets table
  (a group-by over ~120k open markets plus 1,500 readings), the first scoring run, mood lines on screen.

## Integrator, on the deployed server
1. Migration 0112 is applied by the build's migrator; renumber only if another patch took 0112.
2. The new dead-man `bet-stance-age` is amber until the first scoring run: after deploy, dispatch "Bet stance scoring" once (or wait for :48). Its summary lists covered events, links stamped,
   moods refreshed, marks, pairs by category and the stored count. Then `GET /api/jobs?sentiment=status`.
3. One query for the plan's missing numbers: `select category, count(*) from sent_links l join bets b using (venue, event_id) group by 1`
   (stories per category); popular-200 with a mood: `select count(*) from bet_mood where at > now() - interval '1 day'`.
4. If the pending call is slow, lower PENDING_RULE.events (1,500) in sentiment4/bets.server.ts.

## Owner decisions
- None required. Owner already said no to paid keys and Claude-API reading.

## Next (stage b, continuing)
Bets view in a Sentiment tab (biggest mood-vs-price gaps, biggest buzz, each "not tested yet"); Data status lineage
panel + health alert when scoring stops (> 6 h) or mood coverage drops; held-out-2 labelling only matters for a future
model version.
