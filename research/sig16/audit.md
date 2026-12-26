# sig16: buy signals, round 16 of 40 (2026-12-26; focus G2 and G4)

Base refs/remotes/origin/main 2dd85d96 (live build 2dd85d96 at 13:00:15Z). Every live read below was made with the cron
secret inside the 13:00-13:09Z window, each after a `date -u` inside it, read-only routes only. No host other than the
site was asked; nothing was written.

## Live readouts (2026-12-26, 13:00:15Z to 13:00:43Z)

| Read | Result |
|---|---|
| `/api/version` | build 2dd85d96 (sig15-a changelog): sig15's corpus route is live |
| `only=db-audit` (tables, collectorRuns) | `sec_filings` is 475 MB (498,237,440 bytes; 1,988,076 rows), past the backfill's 400 MB growth cap. Every "sec filings" step since the owner's yes answers "the table is past 400 MB; the backfill stops (owner decision to raise it)" in 0.0 s (12:17Z via the collect route, 12:38Z via lane stocks) |
| sig15's corpus read (integrator, 12:31Z, session 2026-12-24; kept as the integrator's copy) | 822 rows; Form 4 SIC kept for 21 (none 6770); revenue figures 309; labelled 153 (16 SIC, 137 revenue), 0 blank; not judged |

So the owner's yes (switch on) labelled nothing, for two reasons, not one: the backfill did not keep the SIC code (the
brief's finding), and it asks nothing at all, because the filing table passed its cap (the stored lists were filled
mostly by the small-deals backfill, pipeline2 2026-12-19).

## Item 1: keep the SIC code from the reply the backfill already makes

Built (src/lib/history/sec-filings.server.ts):
- `sicOfList(json)`: the list's own `sic` and `sicDescription` (the same reading the Form 4 reader makes,
  insider-filings.server.ts), kept as `[code, words]` by CIK in the backfill's own kv state (`sec-filings-backfill`,
  field `sic`, beside `read`). No new key, no new table, no new request.
- Band first: `bandCiks(sql)` (the newest Screener session's stocks and ADRs from $9.50 to $12.50, through the security
  master) and `backfillQueue(...)`: the band's companies without a kept code (or due) go first, then the other due
  companies in the CIK order they had. The per-run count (BACKFILL_PER_RUN 30), the 250 ms pace, the 15 s step budget,
  the contact-header rule and the shared SEC refusal pause are all unchanged.
- Past the cap: the step asks only the band's companies whose code is not kept, for the code alone: no filing is stored,
  the company is not marked read (so it is still due for its filings if the cap is ever raised), a list the SEC does not
  answer is kept as "no code" so it is not asked every run. When the band is covered it asks nothing and says so
  ("the band's SIC codes are kept (N companies)"). This bounds the asks to the band's companies, once each (about 750),
  at the count and pace the owner said yes to. **Integrator decision**: the brief forbids raising a request rate; today
  the step asks nothing because of the cap. The owner's yes was to this step reading 30 lists a run at 250 ms to fill
  the SIC codes, and this keeps exactly that count and pace, for the band only. If you read it otherwise, revert
  the past-the-cap branch (in `runSecBackfill`, return the cap words when `full`, as main does) and the codes arrive only
  when the cap is raised (owner).

Corpus (src/lib/sig15/corpus.server.ts, store reads only): after the Form 4 reader's copy, the backfill's code for the
row's CIK (security master: securities joined to its open yahoo id). New `sicStores` block: cikKnown, noCik,
backfillKept, fromForm4, fromBackfill, disagree (symbols), sic6770; a `sicFrom` column at the end of each corpus row.
sig15's `reads` block keeps its meaning (the Form 4 reader's copy).

## Item 2: registered first

`2026-12-26-sig16-corpus-sic-source` (sig16-a, alone in its commit with its ledger row, 13:04Z, before the code): a
procedural clarification of label (1)'s store only (the same SEC field, kept by either reader; the Form 4 copy decides
when both hold a code; disagreements counted). sig15's labels, split, rules, choice and bar are unchanged and nothing is
re-scored. Expected answer written first (see the entry): judged once the band is covered, SIC 6770 on 230-330 rows,
widen-unit-flat or widen-unit chosen and clearing (low confidence).

## Item 3: when the corpus should be readable

Not readable this round: it needs this patch deployed. Estimate: about 750 band companies with a CIK; the step runs about
two to three times an hour (lane stocks at :37/:07 plus collect-route runs); 30 a run at 250 ms plus the SEC's answer
time inside the 15 s step budget is about 20 to 30 asked a run. So about 25 to 38 runs: **12 to 18 hours after the
deploy** (the registration's 8 to 14 h assumed 30 every run at two runs an hour; this estimate is the honest one). Watch
the collector note: "N of M $9.50-$12.50 companies without a kept SIC code left" reaching 0, then read step=corpus.

## Item 4: 12-28's records

Not reachable this round (12-26): 12-28's session is written 12-28 evening to 12-29 early. Left for sig17 with the
routes below.

## Upgrades (each with before/after; gap moved)

1. G4/G2: the backfill keeps the SEC's SIC code. Before (main 2dd85d96): research/sig16/failing-first.log, 4 of 4 tests
   fail (`sicOfList`/`backfillQueue` absent; past the cap nothing is asked; no code kept). After: 4 of 4 pass; the
   backfill's state holds `sic` by CIK, codes kept from the same reply.
2. G4/G2: the band goes first, and past the cap the band is read for its code alone. Before: CIK order (the band's
   recent blank checks, CIKs near 2,000,000, came last) and 0 asks past the cap. After: band first; past the cap only
   the band, no filing stored, bounded to one ask per company.
3. G4: the corpus reads the backfill's code. Before: label (1) only from kv sec-form4 (16 SIC labels of 822). After: the
   backfill's code for every band company it has read; `sicStores` says where each label came from.

Deliberately skipped as low value: filling the Screener's industry cell from the backfill's SIC (a display change; the
corpus is the decision); raising the 400 MB cap (owner decision, and it would grow the table); a page line.

## Not verified

- The live security master's CIK coverage of the band, and the yahoo-id form for every band symbol (the corpus counts
  `noCik`).
- The live per-run asks inside the 15 s budget (the estimate above).
- The corpus verdict (needs the deploy and the band covered).

## Next round (ranked)

1. 12 to 18 h after deploy, in a window: `step=corpus&keep=2000`; if labelled >= 300, report the held-out result as
   registered, with sicStores; if it clears, register the widening amendment (expected answer first, forward only).
2. 12-29 after the 12-28 session is written: sig13 `step=trust-band&day=2026-12-28` and e2e6
   `step=write-counts&day=2026-12-28` against sig13's expected parts (2) and (3).
3. 12-31 after 13:03Z: the first Best buys grade (12-22) against the dry read, NTWO in its pool.

## Changelog lines

- data: The SEC filing-list read now keeps each company's SEC industry code, stocks between $9.50 and $12.50 first, so the blank-check test can label those listings from the SEC's own code instead of waiting for someone to open each stock's insider card.
