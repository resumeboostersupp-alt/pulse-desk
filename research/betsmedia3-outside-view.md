# Bets: the outside view against the market, and headline stance (betsmedia3, stage A, 2026-12-12)

Round 3 of "what outsiders and the media say about a bet". Rounds 1 and 2 are in `research/bet-media.md` and
`research/bet-outside.md`. This note covers what stage A adds, and what was measured.

## 1. Stance of a headline toward the outcome (`src/lib/bet-media/stance.ts`, STANCE_VERSION 1)

Tone (round 1) says whether a headline's words are positive. Stance says whether what the headline reports makes YES on
one outcome more or less likely. "Fed raises rates" is `no` on "Fed rate cut before 2027?" and `yes` on "0 cuts in 2026".
Rules only, headline only, and every yes or no returns the words that decided it (`cue`) and a sentence (`why`), shown on
hover. Frames, tried in order: an exact outcome (a range, a score, an over/under, a count: never read); central-bank
rates; a price level (direction the outcome needs against the direction reported); a company's figure (the business, not
the share price); a named side (a team, candidate or nominee: the headline must name it; a rival's result counts only
where one side must win); an event (happening against called off, denied, delayed). A question, a "would", an "if", and
words both ways are neutral.

### The labelled set (`data/fixtures/betsmedia-stance.json`)

- 421 pairs of (a real open event, one of its outcomes, a real stored headline the matcher had put on that event's card):
  206 different headlines, 195 questions. 273 pairs are what the live site showed on its cards on 2026-12-12 21:33 UTC
  (read from the site's own card pages); 148 are pairs labelled relevant in `betsmedia-eval.json`. At most three pairs
  per headline, each on a differently framed question.
- Labels: yes 63, no 86, neutral 272. Twenty of the live pairs are marked `relevant: 0` (the headline is about something
  else, e.g. the Miami Heat on a Miami temperature card); they are neutral.
- Labelled by ONE labeller (the builder), from the headline and the question only, BEFORE the rules were written. The
  guideline is in the file's `about`.
- Split by a hash of the headline's link: dev 200 pairs (98 headlines), holdout 221 pairs (108 headlines). No headline
  is on both sides. Rules were written and adjusted on dev only; they were frozen in a commit and the holdout was scored
  once.

### Measured (`scoreStance`, pinned by `stance.test.ts`)

| | pairs | accuracy | always-neutral | yes P / R | no P / R | neutral P / R |
|---|---|---|---|---|---|---|
| holdout | 221 | 0.900 | 0.674 | 0.727 / 0.727 (24 of 33 calls) | 0.886 / 1.000 (39 of 44) | 0.944 / 0.913 |
| dev (in-sample, flatters) | 200 | 0.970 | 0.615 | 0.882 / 1.000 | 0.979 / 0.979 | 0.992 / 0.959 |

Holdout by part: live pairs 141, accuracy 0.929; eval pairs 80, 0.850. Economy 56 pairs 0.893; Sports 72 pairs 0.931
(but 66 of them are neutral, and both true `yes` were missed); Crypto 50 pairs 0.960; Politics 31 pairs 0.806 (`no`
precision 3 of 5).

Holdout misses, by cause: a list headline ("Gold Top Financial Terms") read as gold rising (3); a win reported before a
game read as the result of the game (2); a preview "Fed hike" week read as a hike for an exact path outcome (3); a
negated outcome label ("Doesn't announce Dem run") not read (3); praise with no result word (2); a forecast cut that is
still above the level (1); another's denial credited to a rival (1); an exit read for a field where it says nothing (2).

### The gate

`stanceReliable()`: holdout accuracy, `yes` precision and `no` precision must each be at least 0.70 on at least 100
pairs. They are 0.900, 0.727 and 0.886, so stance is shown. `yes` precision clears the bar by 0.027 on 33 calls: one
more wrong call in 33 would not fail it, two would. If any falls under, every tag reads "unclear", the balance word is
"unclear" and its line says "The media read is weak". A rule change after the holdout was scored makes the regression
test fail: it needs a new STANCE_VERSION and a new labelled batch.

### Limits

One labeller; no second opinion, so no agreement figure. Dev and holdout are the same weeks of news (Fed hike, a Bitcoin
slide, an AOC Senate run), so the holdout shares topics with dev even though it shares no headline: a different month
will score lower. 33 `yes` and 39 `no` holdout pairs give wide intervals (0.727 on 33 is roughly 0.55 to 0.86).
Sports cards are 9 in 10 neutral: a preview says nothing about who wins.

## 2. The balance on a card

`balanceOf`: deduped stories (the reading's own syndication fold) in the last 7 days and the 7 before, toward one
outcome; at most 2 stories per outlet counted (`STANCE_RULE.perOutlet`), the rest reported as "not counted"; fewer than
3 counted stories carrying a stance is "thin"; a lean needs a margin of 2. Stored on the reading for the card's leading
three outcomes; for another outcome, or a reading stored before this shipped, it is computed from the listed stories.

## 3. The outside view (`src/lib/bet-outside/outside-view.ts`, OUTSIDE_VIEW_VERSION 1)

One chance for the card's focus outcome (the first outcome a same-question source prices, else the leading one), a
weighted mean of the stored same-question rows of `bet_outside` and `bet_refs`. Weights, written before any outcome was
read and repeated in register entry `2026-12-12-bet-outside-view-forward`:

- kind: the other exchange 1.0; a reference whose registered test passed 1.0; an untested reference 0.6; a real-money
  crowd 0.7; a play-money crowd 0.4
- recency of the source's figure: up to 6 h 1.0; 24 h 0.75; 72 h 0.4; older 0.15 and marked stale; unknown 0.5
- liquidity: sqrt(traders / 100) clamped 0.3 to 1; 1 where no count is given
- one figure per venue; a PROXY (a different bet) has weight 0, is listed beside the number and never in it (the brief
  said "down-weighted": a proxy's chance is for another event, so any weight would be a wrong number; an owner decision
  if a small weight is wanted); media stance is never in the number.

Wording, fixed: "not enough outside evidence" (no same-question source, total weight under 0.4, or no market price);
"outside sources disagree with each other" (two or more, 10 points or more apart, the market between them); "agree with
the market" (the gap is within the cost to act, or within the sources' own spread); else "lean higher / lower than the
market". Cost to act = stored ask minus price plus the taker fee at the ask (or price minus bid plus fee for the No
side), using `feePerShare` from the value board; where no ask is stored the card says the true cost is higher. Each
card says what would change it. Nothing says "bet".

## 3b. Who is speaking (`src/lib/bet-outside/voices.ts`, owner addition 2026-12-12)

The same evidence split in two, shown side by side. EXPERTS: the other exchange ("traders with money on it"), a
real-money crowd, stored forecasts and models; their own weighted chance (the outside view's weights). Headlines that
quote a forecaster, analyst, poll or survey (a word list, `QUOTED`; NOT measured on a labelled set) are listed with
their stance and never counted. PUBLIC & MEDIA: a play-money crowd's chance; the stance balance of matched headlines,
by outlet tier; an official source or a party's own release is "its own voice", listed and not counted (the stance
balance now leaves official sources out). Each side: summary, n, trend, up to five items (a stance first, then tier,
then newest; one per outlet). Then "where they disagree" and "does either match the market" (each side's chance against
the price and the cost to act; a stance is never turned into points). Missing, and said on the card: the experts'
trend (no earlier expert reading is stored until the daily recorder ships) and any attention measure (every reader
that could give one is a refused host).

Shared code: `src/lib/bet-media/sentiment-port.ts` is the one seam to the shared `src/lib/sentiment-core/` another
builder is writing: outlet tiers, the syndication fold, and the cue helpers (`cues.ts`: word lists on word boundaries,
clause splitting, negation). The stance-toward-YES rules stay here; they are question-specific.

## 3c. The boards (stage B)

`bet_outside_view` (migration 0082, additive): one row per exchange and open event with ANY outside evidence (a
same-question source, a proxy, or matched coverage), rewritten by the bets run after the media and outside steps
(`writeOutsideViews`, `src/lib/bet-outside/view.server.ts`) from stored rows only. Figures only, no headline text. An
event with no row reads "no outside evidence". The board (`valueBoard`) reads every row (a few hundred) and applies the
pure rules in `view-board.ts`: three filters, all off by default (has an outside view; has media coverage; gap larger
than fees and spread), five orders besides the default (gap, outside view, sources, media lean, coverage), and the
header summary, which counts the whole scope before the filters and states how many events have nothing. A sort puts
the cards that have the figure first and leaves the rest in the default order.

Known seam: the stored row is computed over an event's first forty outcomes, the card over the six it lists; where the
only outcome an outside source prices is beyond the sixth, the line shows an outside view and the opened card says
"not enough outside evidence" for its leading outcome.

Market sentiment (item 4), added to what round 1 already had (1 h, 24 h and 7 d changes, the other exchange): volume
against the event's own usual (mean of its earlier daily records in `bet_media_marks`, at least 3 of the last 14 days;
only events that have had matched coverage have such records), the top-of-book imbalance as a number, and the half-way
point of the day's move against the day's first matched story (within 1 hour is "with").

## 4. What is not tested

Whether any gap means anything: forward test `2026-12-12-bet-outside-view-forward`, registered before its recorder
exists. Every gap says "Untested". Stance is not tested as a signal at all; it is a description of headlines.

## 5. Stage C (2026-12-13)

### The forward record (`bet_view_marks`, migration 0083)

`writeViewMarks` (`src/lib/bet-outside/view.server.ts`) runs inside the stage B step: once per UTC day, at the first
bets run at or after 12:00 UTC, one row per event with at least one same-question source; `on conflict do nothing`, so a
row is never rewritten. Columns as registered in `2026-12-12-bet-outside-view-forward`: the focus outcome, its stored
price, bid, ask and fee rate, the consensus chance, n, spread, weight, cost, gap, wording, and each source's chance,
weight and age. The registered focus is "the first outcome in stored PRICE order that a same-question source prices";
the card orders a field that is not one-winner by money traded, so for those the mark's view is computed a second time
over price order and can differ from the card's (pinned by a test).

### The grader and the two judgements

`gradeViewMarks` (`view-grade.ts`, pure) is the registered scorer: V1 Brier(price) − Brier(outside), V2 the same for the
half-and-half blend, V3 the return to settlement of buying the leaned side at the stored quote with the taker fee
(`feePerShare`, as the cards use it). One event once per cell, at its first qualifying mark; pass = mean above zero by
2.4 SE, both halves above zero, minimum counts (300 / 150), no subject above 70%. `judgeViewTests` runs each judgement
ONCE on the first bets run on or after its date and writes the grade to kv (`bet-view-grade-history`,
`bet-view-grade-forward`); it never recomputes.

History (`2026-12-12-bet-outside-view-history`, registered 2026-12-13 before any query): the outside view rebuilt by the
cards' own `outsideView()` from rows stored at the time, `bet_refs` (family references, 0.6) and PredictIt in
`outside_marks` (0.7), 2 to 13 December, market = middle of the stored quote (`view-history.ts`). The other exchange and
Manifold are not rebuilt (no point-in-time row), so it is thinner than a card's view. **The count of usable settled
events is not known**: this machine cannot reach the site's database. It is the first line of the grade, written to kv
on the first run on or after 2026-12-31. Expected: too few to tell.

### Relevance of what the cards showed, re-measured (`data/fixtures/betsmedia3-relevance-live.json`)

300 (card, headline) pairs from what the live cards listed on 2026-12-12 21:33 UTC under matcher version 2 (frozen
2026-12-09, so out of sample). Draw fixed and committed before any label: sha1 order of "card key|link", at most 4 pairs
per headline (a cap of 3 was committed first and gave only 278 pairs; changed before labelling, both commits kept). One
labeller. Scored by `scoreShownLive` (`src/lib/bet-media/shown-eval.ts`), pinned by `shown-eval.test.ts`.

| | pairs | about the question | about it and good or acceptable |
|---|---|---|---|
| version 2, all | 300 | 271 (0.903) | 245 (**0.817**) |
| weighted to the 1,130 pairs shown | | 0.951 | 0.926 |
| Sports | 111 | 0.973 | 0.775 (22 "poor": where-to-watch, fantasy start/sit, uniforms) |
| Crypto | 94 | 0.979 | 0.979 |
| Economy | 47 | 0.851 | 0.851 (Bitcoin stories that mention the Fed, on Fed cards) |
| Politics | 27 | 0.963 | 0.815 |
| Weather | 13 | **0** | 0 (Miami Heat, Austin Reaves' "Snowtime" sweater, Seattle rain on a Dallas card) |
| version 3 on the same pairs (in sample) | 287 kept | 0.944 | 0.854 |

Round 1 measured 0.61 for version 1 on its holdout; version 2 is 0.82 on a later day's cards. Version 3
(`MATCH_VERSION 3`) changes weather questions only: whole weather words (`heat` only in heat wave / heat index /
advisory / extreme or record heat; no `snow\w*`, `rain\w*`), and a weather word taken from the title ("Rain" in "Rain in
Dallas") is not a place. It drops the 13 weather pairs and no relevant pair; the eval fixture's pinned figures are
unchanged. Because the matcher version changed, the media forward test continues as `2026-12-13-bet-media-forward-v3`
(registered before any version 3 mark) and `BET_MEDIA_TEST_ID` points to it. Remaining miss kinds not fixed (each under
6 pairs): a Bitcoin story naming the Fed on a Fed card; the same city's other-sport game (a women's game on a men's
card); "Satoshi-era" coins on a Satoshi card.

### Robustness

A media reading older than 3 hours, and a board record older than 3 hours, now say "stale" with their age
(`staleReading`, `READING_STALE_HOURS`). Already in place from stages A and B: outside sources older than 72 hours are
marked stale with their age; syndicated copies are folded once; one outlet counts at most twice in the stance balance.

### Not done in stage C

- The second stance batch from LATER weeks: every stored headline in a local fixture is from 5 to 12 December, the same
  weeks as the stance holdout. It needs headlines from 2026-12-20 or later, drawn from `bet_media_log` on the server
  (the nightly sample) by the stage A rules (at most three pairs per headline, each on a differently framed question),
  labelled before scoring. Until then the stance accuracy (0.900 on 221 holdout pairs) is from the same weeks it was
  written in.
- The history count (see above) and anything that needs the site's database.
