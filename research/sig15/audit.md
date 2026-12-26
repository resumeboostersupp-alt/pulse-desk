# sig15: buy signals, round 15 of 40 (2026-12-26; focus G2 and G4)

Base refs/remotes/origin/main d42fbca8 (live build d42fbca8 at 11:30:15Z). Every live read below was made with the cron
secret inside the 11:30-11:39Z window, each after a `date -u` inside it, read-only routes only. No host other than the
site was asked; no write.

## Live readouts (2026-12-26, 11:30:15Z to 11:30:16Z)

| Read | Result |
|---|---|
| `/api/version` | build d42fbca8 (e2e9-a changelog): sig13 and sig14 deployed |
| `only=audit1&family=sig12&step=trust-band` | session 2026-12-24: 259 rows marked (22 BUY, 103 not a BUY, 134 no reading); would leave out Opportunities 3 (AIIA, TVA, VLOS), Best buys ranked 22, pool 0, wide forward 12; every record's newest row (12-24) written before the rule; 10 unnamed flat near-$10 BUYs kept. Same as sig14's 08:30Z read: nothing new is written before the 12-28 session |
| `only=e2e3&step=best-grade&day=2026-12-22` | horizon 12-30, "horizon close not stored"; sig14's new field live: `trustBand.line` "Written before the trust-band rule: top 0, pool 1 (NTWO); graded as written", NTWO's stored name "Newbury Street II Acquisition Corp" at 11.05; 14 more in-band pool names the name rule does not mark |

sig14's open item "NTWO's stored listing name" is now verified: the name rule marks it, and it is in the 12-22 placebo
pool only (not the top 10), graded as written.

## Item 1: can a blank-check company named otherwise be told apart near $10? (corpus-first)

What the store keeps that can label a listing without reading its name (code read, main d42fbca8):
- SIC code: only the Form 4 reader's kept SEC filing list (kv `sec-form4:<SYMBOL>`, `sic`, `sicText`), written when a
  company's insider card is read (view-driven), so coverage near $10 is unknown and probably thin.
- Revenue: the fundamentals reader's kept SEC figures (kv `sec-fundamentals:<SYMBOL>`, ttm and fiscal years). A revenue
  above zero says "not a blank check"; it can never say "is one".
- Not usable as labels: `sec_filings` (forms and dates only, no SIC), `filing_sections` (word counts only), the IPO
  calendar (S-1/424B4 classification, no SIC), the stored stock lists' industry (cheap-universe-data.ts holds 3 "Blank
  Checks" rows of 3,938: the $100M cap filter drops nearly every blank check).
- No deployed read-only route returns the near-$10 rows with names (family=screener and family=symbols carry none;
  step=spac and step=trust-band list only rows the name rule already marks). So the corpus cannot be read this round.

Built: a read-only corpus route, `?only=audit1&family=sig12&step=corpus[&keep=N]` (src/lib/sig15/corpus.server.ts,
dispatched from sig12/checks.server.ts; pure parts src/lib/sig15/corpus.ts). It reads every stock and ADR row of the
newest session closing $9.50 to $12.50, the kept SIC and revenue, and the listed directory's sibling kinds, labels each
row, splits by symbol hash and scores the registered rules on both halves. It returns the corpus itself (one array per
row) so sig16 keeps it as of its session.

Registered first, alone in its commit (sig15-a): **2026-12-26-sig15-blank-check-corpus**, before the code and before any
corpus row is read: labels (SIC 6770 / another SIC / revenue above zero / unlabelled), FNV-1a split, rules (name, unit,
flat, unit-flat, and three widenings each holding every name-rule row: widen-unit, widen-unit-flat, widen-flat), choice
on the learn half, bar on the held-out half (>= 300 labelled, >= 10 marked held-out, precision >= 0.95, finds more blank
checks than the name rule), expected answer. It changes no record; a rule that clears needs its own amendment.

Pre-corpus read (disclosed in the entry; the listed directory only, built 2026-12-20, no price, no label): of 5,563 stock
and ADR rows, 245 carry the name rule's words and a unit or right under the same issuer name, 9 the name only, 43 a unit
or right only. The 43 include five of sig14's six (SBXE, BCSS, BDCI, GTEN, SCPQ); Cantor Equity Partners IV (CEPF) lists
shares only and only the price could reach it. Among the 43 one name reads as an operating company (PCT, PureCycle
Technologies, which still lists units and warrants, PCTTU and PCTTW), which is why the registered candidates include
widen-unit-flat. These are reads of the rules' marks, not labels: no precision is claimed.

Result this round: **not judged** (no corpus read; the route needs the deploy). No amendment to sig13's rule is
registered, as the brief requires.

## Item 2: e2e6 write-counts and sig13 step=trust-band on 12-28's record

Not reachable: the 12-28 session's records are written 12-28 evening to 12-29 early (after this round). Left for sig16.

## Upgrades (each with before/after; gap moved)

1. G2/G4: a registered corpus test exists before anyone can widen the trust-band rule. Before: sig13's entry kept
   "a blank-check company named otherwise", and sig14's six names had no way to be judged except by spelling. After: the
   labels, split, rules and bar are fixed in research/register.json (sig15-a) before any corpus row exists.
2. G4: `step=corpus` reads the corpus from the store. Before (main d42fbca8): `step=corpus` answers "step is one of
   closes, spac, trust-band" (research/sig15/failing-first.log: the route test fails, 8 pure tests pass). After: the route
   test passes on a migrated database (SilverBox labelled blank by SIC 6770 with siblings "uw"; a failed SEC read not a
   label; Entravision labelled by revenue; out-of-band and non-stock rows left out).

Deliberately skipped as low value: a page line or changelog-visible change (nothing decided yet); fetching SIC codes for
the corpus (a new read of the SEC from the collector would raise a request rate: an owner question instead); judging
the 14 in-band unnamed names of the 12-22 placebo pool by hand (the corpus test judges them with the rest).

## Tests and checks

- src/lib/sig15/sig15.test.ts (9 tests) through scripts/sig15-suite.test.mjs (child env drops NODE_TEST_CONTEXT);
  src/lib/sig12/sig12.test.ts's step-list message updated. Failing first: research/sig15/failing-first.log.
- Related tests, narrow-tsc and the personal-information grep: see the report.

## Not verified

- The corpus itself: its size, the SIC and revenue coverage, and every precision and recall (needs the deploy).
- Whether `sec-form4` keys exist for near-$10 symbols in the page-symbol form the route reads (the reader writes
  `secSymbol`, which is the same form for plain tickers).
- 12-28's stored rows under sig13's rule and e2e6's write-counts on them.

## Next round (ranked)

1. After this patch deploys, in a window: `step=corpus` (keep the whole answer). If labelled >= 300, read the verdict;
   if it clears, register the widening amendment (expected answer first, forward only). If not judged, report SIC
   coverage and put the owner question (below) with the counts.
2. After 12-28 is written: sig14 item 2 (2) and (3): `step=trust-band&day=2026-12-28` and `step=write-counts&day=2026-12-28`.
3. 12-31 after 13:03Z: the first Best buys grade (12-22) against the dry read, with NTWO in its pool.

## Changelog lines

- data: A new check lists every Screener stock between $9.50 and $12.50 with what the site's stored SEC records say about it, so whether blank-check companies with ordinary names slip into the buy records can be measured on a registered test before any rule is widened.
