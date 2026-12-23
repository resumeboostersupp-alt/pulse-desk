# bets14: a bet story's stance, tested as a trade after costs (2026-12-23)

The owner asked: "Find edges" and "Let's continue upgrading our bet tabs". The brief is bets14-brief.md.

sentiment7's descriptive read (register 2026-12-22-sentiment7-bet-stance-lead-or-follow, read once at
2026-12-23T00:00Z) found that a Kalshi outcome's price moved the way a scored story leaned in the 24 hours after the
site first saw it 58.7% of the time (Wilson 54.8-62.5%, 620 nonzero moves of 752 stories, mean +2.18c after against
+0.21c before). Polymarket was 53.9%, not apart from chance. That read took no fee, had no clustered error, and
measured from a quote taken at or BEFORE the story (median age 8 hours). So part of the "after" move could be the move
that brought the story in.

This round turns that read into a trade a reader could have made, with the costs in. It is registered first, scored
once, and kept as a forward record.

## 1. Already tested? No

None of the existing registered tests asks this question:

| Entry | What it tests | Status |
|---|---|---|
| bet-media-forward v1-v6 (12-08 to 12-14) | Forward only. One mark per event a day at 12:00 UTC on the leading outcome. Tests rule-lexicon headline TONE: S1 tone change, S2 coverage spike, S3 tone against price. | running, judged 2027-06-30 |
| sentiment4-bet-leadlag (12-14) | Forward only. bet_mood_marks at 12:00 UTC. The signal is the day-on-day change of the mood score (at least 0.34); the return is over 24 h and 7 d after the taker fee. | running, judged 2027-06-30 |
| media5-lean-next-move, cell B (12-14) | Forward only. The mood's lean word against the sign of the next 24 h move, a hit rate with no cost. | running, judged 2027-03-31 |
| sentiment4-bet-stance-model (12-14) | The zero-shot model as a classifier. | **did not pass** (yes precision 0.706, bar 0.80); its stances are a shadow record |

None of them trades one story's model stance at the first quote after the site scored it, on stored history, after
the spread and both fees. So nothing here re-tests an existing idea or reuses its knobs.

## 2. Registration (bets14-a, its own commit, before any return was read)

Family bets14-2026-12-23, registeredAt 2026-12-23T00:10Z:

- 2026-12-23-bets14-stance-first-seen-history
- 2026-12-23-bets14-stance-first-seen-forward

**Expected answer, written first: no edge after costs.**

### The trade

- **Unit.** One per (venue, event, outcome, UTC day of T).
  - T is the later of `sent_links.first_seen` and `sent_bet_stance.scored_at`. That is the site's own read delay: a
    stance cannot be acted on before it is scored.
  - The signal is the unit's first yes/no story. Stances come from deberta-v3-base-zeroshot-v2.0, claim v1.
- **Entry.** The first two-sided stored quote in [T, T+24h] (bet_ticks, bet_snaps or bet_marks), at the ask of the
  side: Yes pays the ask, No pays 1 − bid.
- **Exit.** The first two-sided stored quote in [entry+24h, entry+48h], at the bid of the side. If there is none and the
  market has settled, the trade is held to settlement.
- **Fees.** The site's taker fee (feeAt) on both legs, so the half-spread is paid at both ends.

### The scoring

- **Cells.** K24 (Kalshi) is primary; P24 is Polymarket.
- **Error.** Clustered by event (CR1).
- **Halves.** Split at the median unit day.
- **Placebo.** 200 draws, permuting the sides within each event-day. A lone unit is flipped with probability 1/2.
- **Capacity.** Contracts quoted at the price paid, from bet_ticks sizes.
- **Correction.** Benjamini-Hochberg at q = 0.05 over the whole register, as ratings5 defines it.
- **Pass.** At least 60 events in each half, clustered t ≥ 2.0, both halves above zero, later-half t ≥ 1.0, survives
  the correction, and VOID if more than 5% of placebo draws reach the t.

The history overlaps the descriptive read, so **a history pass names no side**. A side is named only if the forward
entry passes too, and even then it is "the stance pointed this way", never an order or a size.

## 3. Scored once, forward record started (bets14-b)

**Code:**

| Part | Files |
|---|---|
| Pure rules | src/lib/bets14/stance-edge.ts |
| Store job | src/lib/bets14/stance-edge.server.ts |
| Route | src/routes/api/bets14.ts: cron secret, window only, its own function in JOB_ROUTES |
| Migration | migrations/0351_bets14_stance_paper.sql: one new table, `bet_stance_paper` |
| Results | src/lib/bets14/results.ts, null until written; scripts/bets14-results.mjs writes it |
| Tests | src/lib/bets14/bets14.test.ts, through scripts/bets14-suite.test.mjs |

- **History.** On the first non-dry call, the job scores every unit with T before 00:10Z whose exit is known. The answer
  goes to kv `bets14-stance-history`, written once (on conflict, nothing). Later calls return the kept answer and never
  re-score.
- **Forward.** Each call:
  - writes one paper row per unit with T from 2026-12-24 whose entry quote is stored, or stores its drop reason;
  - grades open rows once their exit quote is stored or their market has settled;
  - keeps kv `bets14-stance-tally`;
  - on or after 2027-06-30, judges once into kv `bets14-stance-forward-judged`.
- **No order of any kind is placed.** A paper row is a stored row only.
- **Schedule.** bets-grade.yml calls the job once, after grading, while minute mod 30 is under 8. That is the existing
  bets lane (:02 and :32 plus the window wait). **No new schedule.** A bad answer is a `::warning::`, so it never
  causes a red run.

### Scored result: NOT READ YET

The history can only be scored on the deployed server, through this job, after deploy. **No return has been computed
or read by this builder.**

### Forward record

- Units from stories scored on or after 2026-12-24T00:00Z.
- **The first grade is a day after the first entry: the first bets-grade run on or after about 2026-12-25**, if the
  deploy is in by then.
- Judged once on 2027-06-30, on units with T before 2027-06-27.

## 4. Display

- **Bet card news row** (bet-media-sections.tsx, under the stance line, shown only when a stance is shown). One line:
  "Does the stance lead the price?" Before scoring, it says the test is scored once after the next deploy, then gives
  the forward start date and the judging date. After scoring, it gives the Kalshi mean after the spread and fees, the
  trades, events and t, the verdict word (after the results file is written), and the forward tally. It always ends
  "Not a pick." and is linked to the test. It is one server read per page, shared by every card (record.functions.ts
  reads the two kv keys and the results file).
- **"Do we have an edge?"** Two new PM_TESTS rows. Their verdicts and record lines come through the ledger.
- No side is ever named from it: the line has no buy or sell word (tested).

## Dry-run routes (integrator, after deploy and migration 0351, inside the window)

1. Before the first scheduled call:

   `curl -sS -H "Authorization: Bearer $(cat ~/.config/pulse-desk/cron-secret)" "https://pulse-desk-kappa-two.vercel.app/api/bets14?mode=stance&dry=1"`

   It should print:
   - `ok: true, ran: false, dry: true`;
   - `history.answer: null`, with the note `dry run: history not scored yet; N yes/no stances, M units (kalshi a, polymarket b) on E events would be scored`;
   - before 2026-12-24, `forward.note` = `forward record starts with stories scored on or after 2026-12-24T00:00:00.000Z; nothing to write yet`.

   N should be several thousand: the descriptive read had 1,016 yes/no stories with quotes on both sides, and about 30,000 rows of all stances dropped for a missing quote. M should be in the hundreds to low thousands. If M is under about 120 Kalshi units, the verdict will be "too few to tell". **Nothing is written.**
2. After the first scheduled bets-grade run (its summary has a "stance record" line), the same dry call returns
   `history.already: true` and the kept answer. Save it and write the results file:

   `curl ... "&dry=1" | jq '.history.answer' > ~/.config/pulse-desk/research/bets14-history.json`

   `node --experimental-strip-types scripts/bets14-results.mjs history ~/.config/pulse-desk/research/bets14-history.json`

   This prints the verdict and m. Commit src/lib/bets14/results.ts. The script refuses to overwrite a written result.
3. **Not done here, because outside3 changes those files this round:** after outside3 merges, add
   `"src/lib/bets14/results.ts": () => import("./bets14/results.ts"),` to RESULTS_FILES and name it as the two ledger
   rows' file (exportName bets14History / bets14Forward; fields registerId, verdict, headline, cells).

## Checks

- **bets14.test.ts:** 10 tests pass, normally and under clock-ahead. It covers:
  - the registration;
  - units and T;
  - entry, exit and fees;
  - settlement, waiting and drops;
  - CR1;
  - the pass bar, placebo and capacity;
  - the correction script;
  - the record line;
  - the job end to end on PGlite: a dry run writes nothing, the history is scored once and not re-scored, and the forward row is written and graded;
  - the surfaces.
- **Wider run:** 79 files that grep or import a changed file (test-ledger, test-list, test-figures, pm-edge, route-policy,
  function-limits, data-status registry, uiux3, wait-db-window, cicd2r2-guards, missed-runs, rt-clock and others): 800
  pass, 0 fail, normally and under clock-ahead.
- **Typecheck:** no local typecheck (machine rule); CI on builder/bets14 typechecks.

## Not verified

- Every figure: nothing has been scored.
- Whether the stored quotes cover enough of the stanced outcomes for the entry rule:
  - bet_ticks only cover about 100 tracked or paired markets per venue a run;
  - bet_snaps cover the 100 most traded;
  - bet_marks are once a day.

  So many units will enter on the next daily mark, hours after T. The entry delay is reported.
- Polymarket's fee is the site's flat 5% rule, which is higher than many markets charge. The gross is shown beside it.
- Capacity is known only for Kalshi tick entries.

## Skipped as low value

- A per-card running stance trade, or a side shown on the card: that is forbidden until the test passes.
- A history read through a public route: the job's dry call already returns the kept answer.
- Back-filling the forward record before 2026-12-24: that would mix it with the history.

## Owner questions

None needed to run it. Optional: should Polymarket's fee be read per market (stored fee rates) rather than the flat 5%?
That would be a new registered entry, not a change to this one.

## Changelog lines (for the integrator; English only)

- model: Whether buying the side a bet story leans to pays after the spread and fees is now a registered test: scored once on the stored history and kept as a daily forward record, so you can see whether the news stance ever beat the price instead of guessing.
- feature: Each bet card's news row now says what buying the side a story leans to has made after the spread and fees, with the test's state and dates, and never as a pick.
- feature: "Do we have an edge?" lists the bet-stance trade's history and forward tests with their verdicts.
- data: A new paper record (no orders) writes one trade per event, outcome and day on a story's stance and grades it a day later on the bets grading job.
