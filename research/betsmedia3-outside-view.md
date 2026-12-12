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

## 4. What is not tested

Whether any gap means anything: forward test `2026-12-12-bet-outside-view-forward`, registered before its recorder
exists. Every gap says "Untested". Stance is not tested as a signal at all; it is a description of headlines.
