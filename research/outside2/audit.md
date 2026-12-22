# outside2 audit, 2026-12-22: can any outside view built from the site's own history match the market?

Owner 12-22: "Can we come up with a better way to come up with logical and accurate outside views and display them",
then "Do two more outside view rounds"; this is the first. Base 3a1b0ad8 (outside1 merged, its changelog on main).
Registered first (outside2-a, 4a8ba802): 2026-12-22-outside2-class-history, -matcher-corpus, and two amendments to
unscored tests (-view-history-age-split, -ladder-forward-versions). The scorer was committed next (c1383220), then run
once.

## What the owner can now trust (one sentence)

Nearly every open bet (99.9%, up from 84.5%) now shows an outside figure with its source and count, including the bets
priced under 2¢ or over 98¢, and a registered test on 115,025 settled bets (100,047 scored marks) shows that no rule built from the site's own
settled history (finer classes, the price corrected by its class's record, base rates of nearly decided bets, pooled
classes) beats the market's own price, so every one is honestly labelled context.

## 1. The class test (register 2026-12-22-outside2-class-history), scored once 22:32 UTC

Data: the pages outside1 read once in the 21:00 UTC window (bet_marks 286,354, bet_results 118,809, bet_mark_events
108,856), not re-read: no database read this round. 115,025 settled bets, 169,291 usable marks, 130,146 units (each bet
at up to three horizons: the graded day, 2-6 days back, 7 or more); 9,750 units had no figure of any kind. Earlier half
(mark days to 2026-12-10): 42,107 units with a coarse figure; later half: 57,940 with one (12,695 questions). BH family
675 p values (643 from the register as outside1 counted it, outside1's 18 at their stored values, this entry's 32).

**Choice on the earlier half (Brier, lower is better):** coarse 0.16833, horizon 0.16859, field 0.16879,
horizon+field 0.16871. The earlier half kept the COARSE class: splitting by days to close or field size, even shrunk
toward the coarse class with 30 pseudo-sides, made it worse out of sample. So Q1 reads "no finer class to test" (p = 1)
and rung c stays LADDER_VERSION 1 (registered display rule a).

| Question | Units (questions) | Market Brier | Rung Brier | D | SE | Verdict |
|---|---|---|---|---|---|---|
| Q1 finer class against the coarse one | 57,940 (12,695) | | 0.17092 / 0.17092 | 0 | | the earlier half kept the coarse class |
| Q2 coarse class against the market, all | 57,940 (12,695) | 0.16906 | 0.17092 | -0.00186 | 0.00019 | does not match |
| Q2 Sports | 51,797 | 0.17473 | 0.17646 | -0.00173 | 0.00019 | does not match |
| Q2 Weather | 3,428 | 0.13786 | 0.13813 | -0.00027 | 0.00048 | does not match (later sub-half +0.0011, but the margin test fails) |
| Q2 Crypto | 990 | 0.10544 | 0.11647 | -0.01103 | 0.00302 | does not match |
| Q2 Fed and economy | 531 | 0.11368 | 0.11645 | -0.00277 | 0.00215 | does not match |
| Q2 Entertainment | 439 | 0.07074 | 0.07601 | -0.00526 | 0.00262 | does not match |
| Q2 Politics | 402 | 0.12322 | 0.12612 | -0.00291 | 0.00366 | does not match |
| Q2 AI and tech / Other | 255 / 98 | | | | | too few to tell |
| Q3 price corrected by its class's lean, all | 57,940 | 0.16906 | 0.16953 | -0.00047 | 0.00011 | does not beat (worse, both sub-halves) |
| Q3 Sports | 51,797 | 0.17473 | 0.17511 | -0.00038 | 0.00011 | does not beat |
| Q3 Weather | 3,428 | 0.13786 | 0.13795 | -0.00008 | 0.00027 | does not beat |
| Q3 Politics | 402 | 0.12322 | 0.12309 | +0.00013 | 0.00201 | does not beat (adjusted p 1) |
| Q4 sides under 2¢ or over 98¢ | 4,969 (1,711) | 0.00561 | 0.00560 | +0.000007 | 0.000022 | does not beat |
| Q5 pooled class where the coarse one is under the bar | 604 (189) | 0.18819 | 0.19823 | -0.01004 | 0.00305 | does not match |
| Q6 a week-old table against a fresh one | 56,941 | | 0.17176 / 0.17154 | +0.00022 (stale worse) | 0.00016 | does not measurably lose |

By horizon on the later half (market / coarse): graded day 0.16812 / 0.16984 (43,995); 2-6 days 0.17250 / 0.17483
(13,520); 7 or more 0.15741 / 0.15860 (425). The market wins at every horizon. Every adjusted p is 1.

The expected answer, written first, held except Q1 (expected a days-to-close class to be chosen; the coarse one was).
Item 6's idea (the market's longer-run behaviour as the anchor: the base rate by band and days to close, or the price
corrected by the class's favourite-longshot lean) is answered: the band-by-days class did worse than the coarse class on
the earlier half, and the corrected price was WORSE than the raw price out of sample overall (-0.00047, 4 SE) and in
Sports: the lean measured on past settled bets does not carry to the next ones. No rung matches or beats the market.

## 2. Coverage (open outcomes of 2026-12-22 in the same pages, unsettled: 13,104; table from 103,788 graded marks)

| Exchange | Before: base rate | Before: no figure (under 2¢ or over 98¢ / few settled / no class) | After: base rate (v1 / nearly decided / pooled) | After: none |
|---|---|---|---|---|
| Kalshi | 8,315 (93.8%) | 529 / 17 / 0 | 8,315 / 524 / 17 (99.9%) | 5 (Other, priced under 2¢, no class) |
| Polymarket | 2,760 (65.0%) | 1,392 / 83 / 8 | 2,760 / 1,392 / 91 (100%) | 0 |
| Both | 11,075 (84.5%) | 1,921 / 100 / 8 | 11,075 / 1,916 / 108 (99.96%) | 5 |

(outside1's table counted 12,573 by also requiring a close within 45 days; this count is every unsettled outcome marked
that day.) Polymarket AI and tech, 20.8% "few settled" before, now has the pooled figure. The board's own share after
deploy is printed by /api/jobs?outside1=inventory (the "c (context)" after bucket grows, "none" falls toward zero).

## 3. Matcher corpus (register 2026-12-22-outside2-matcher-corpus): drawn on the server, not yet labelled

Not measured this round, said plainly: both sides of a pair need the stored wording (the bets table and crowd_markets),
neither is in any read-only route this Mac may call, and Kalshi is refused from this Mac, so a corpus built here would
miss the Kalshi side. Built instead: the registered draw as a read-only route (/api/jobs?outside2=corpus, below); the
blind labelling file and the measurement (scripts/outside2-corpus.mjs blind|measure); the candidate rule, strata, thirds
and adoption bar fixed in the register before any pair is drawn. The next outside round labels it and measures both
matchers (crowd-match v2; the exchange match keys) on the held-out third. The matchers are unchanged.

## 4. Display

- Board column and panel: a side priced under 2¢ or over 98¢ now shows "base rate 1% · n 4,321" (of the settled sides
  priced like it in its series, else family, the share that won) instead of "priced under 2¢ or over 98¢: all but
  decided"; a class under the bar shows the pooled class ("Fed and economy, both exchanges", else "every Polymarket
  family") instead of "few settled, n=k". Both are muted "context" (registered display rules c and d) and their hover line
  states their own record (nearly decided: no better than the market; pooled: worse than the market).
- Stale: "· stale" ends the chip and a sentence says why, when the kept base-rate table is more than 24 hours old (it is
  rebuilt at least every six hours) or when every source of the stored outside view is older than the card's 72 hours.
- The four-cell bet summary is unchanged. Heights unchanged (the cell truncates; the hover and the panel's rung lines
  carry the longer text; the stale sentence adds at most one line to an open rung list).
- The forward record writes rows whose base figure is one of the additions as version 2 (amendment
  -ladder-forward-versions); version 1's grade reads only version 1 rows, as it already did.

## 5. Dry-run routes (read only, database window only, CRON_SECRET; 409 outside)

- /api/jobs?outside2=corpus: {ok, readAt, registerId, matcher {crowd: 2, exchange}, rule, events, crowdMarkets,
  crowdNewest, candidates, population {same, proxy, rest}, byKind {crowd, exchange}, drawn, thirds [n0, n1, n2], pairs
  [{pairId, hash, third, kind, stratum, ours, theirs, matcher}], blind [the same without matcher and stratum]}. Expect
  events about 5,000, crowdMarkets a few thousand, candidates in the thousands, drawn 300 to 450, thirds about a third
  each, population.same small (tens to a few hundred). Save the whole answer OUTSIDE the repository (for example
  ~/.config/pulse-desk/research/outside2-corpus.json): the next round runs `scripts/outside2-corpus.mjs blind` on it.
- /api/jobs?outside1=inventory (existing): after this deploy, "after" shows almost no "none"; noneWhy no longer lists
  "priced under 2¢ or over 98¢: all but decided" except where no class exists.
- /api/jobs?outside1=rates (existing): classes rise by the added keys (|xs|, |xf|, *|f|, |a|), a few hundred more.

## Changelog lines (for the integrator; English)

- feature: Bets priced under 2¢ or over 98¢ now show a base rate in the outside view column (of the settled bets priced like this one, the share that came true, with the count) instead of "all but decided", and a bet whose own kind has too few settled bets shows a pooled base rate; both are marked context, so almost every open bet (99.9%) now has an outside figure with its source.
- model: Finer base rates (by days to close or by how many outcomes a field lists), the price corrected by how such prices settled, base rates for nearly decided bets and pooled classes were each tested once against the market's own price on settled bets, the rule fixed on the earlier half (registered first): none matched or beat the market, so every outside figure stays context and no gap is drawn.
- fix: An outside figure is marked stale when its base-rate table is more than a day old, or when every source behind another venue's or a forecast's figure is more than three days old.
- data: The cross-venue matchers can now be measured: a read-only route draws a fixed, hash-ordered sample of candidate pairs for hand labelling (the matchers are unchanged until it is measured).

## Owner questions

1. No figure built from the site's own settled history beats the market; the column shows them as context. Keep
   showing base rates as context (current), or show only other venues and forecasts there and move base rates into the
   hover?
2. The pooled class measured worse than the market by 0.010 Brier on 604 bets (registered to be shown as context
   anyway). Keep it, or show "few settled" again where it would be the only figure?
3. The corpus needs 300 to 450 pairs labelled by hand next round (the builder labels, blind to the matcher). Agreed?

## Deliberately skipped (low value or blocked)

- Threshold distance and volume band classes: bet_marks stores neither the underlying level nor volume; a new column
  for one class test is not worth a migration when the finer classes already lost.
- New keyless sources: none found that prices the same question for the families still short (rung a's coverage is a
  matcher question first: item 5).
- Re-scoring outside1's cells on multi-horizon units: Q2 reports them; outside1's verdicts stand (never re-scored).

## Not verified

- No page was loaded (refused from this Mac); the display is checked by tests only.
- The corpus route has run only in tests (its in-memory parts); its size and time on the deployed server are expected,
  not measured.
- Coverage is from the 21:00 UTC pages, not the deployed board.

## Window log

No database read this round (the scored pages are outside1's 21:00:00-21:00:12 read). No outside request.
