# scripts/atlas: the freeze for the 2026-12-02 archive entries

Build plan step 0 of `research/archive-tests-2026-12-02.md`, for the register entries
`2026-12-02-archive-calibration-atlas`, `2026-12-02-archive-discover-confirm` and
`2026-12-02-archive-same-question`.

**Every file here was written and frozen before any result was read.** No script in this folder
reads Kalshi's `result` column or any Polymarket resolution field (outcome prices, winner,
resolved or `closed` flags), and no price is joined to a result. `archive-io.mjs` refuses to
read those columns. Titles, tickers, slugs, questions, outcome labels, dates, status, volumes and
prices are the only inputs. An edit to any file after a result is read voids the entries.

The archive is under `data/cache/becker/data/` and is treated as data only. Nothing in it is run.

## Files

| File | What it is |
|---|---|
| `archive-io.mjs` | Paths, a parquet reader that refuses result columns, timestamp and New York clock helpers, a seeded random generator. |
| `kalshi-classify.mjs` | Kalshi categories from the series ticker and first title (from the scratchpad `k_classify.mjs`, slips fixed; the header lists them). `atlasCategory()` gives the atlas category; `scheduledText()` tells a fixed-time reading from a path or deadline question. |
| `polymarket-classify.mjs` | Polymarket categories from question, slug and outcome labels (from the scratchpad `classify.mjs`, slips fixed; the header lists them). |
| `anchors.mjs` | The anchor rules: Kalshi ticker and title dates, the scheduled-category clock rule, the Kalshi game kickoff lookup, the Polymarket kickoff rule (F3), the question-date parser (F5), interval starts for S. A market with no anchor returns `{drop}` and is counted. |
| `build-tables.mjs` | Builds the three frozen tables below from non-result fields. Deterministic. |
| `kalshi-series.json` | Series -> first title, category, close clock, day offset, `clockAny`, hourly flag. The clocks are used only for the scheduled categories. |
| `team-aliases.json` | Per league, the Kalshi team code -> Polymarket slug code map (from titles and slugs only). |
| `kickoffs.json` | (league, New York date, team pair) -> Polymarket kickoff by the F3 rule. Used by Kalshi games and by entry 3. |
| `block-times.mjs` | Rebuilds `data/cache/becker/blockts_step20.bin` (Polygon block -> time) from `polymarket/blocks`, and the lookup with interpolation and gap guards. |
| `cells.mjs` | Every constant in one place: order of work, data bounds, categories, horizons and windows, which horizons each anchor rule allows, price bands, eligibility (known at T), price at T, seen marks, the split, clusters, weights, display and power gates, discover and confirm rules, fees, the capital charge, the integrity gate, placebos, entry 3. |
| `check-anchors.mjs` | Eye-check helper: 200 random anchors per category next to their titles, with doubtful rows marked. |
| `check-fee-unit.mjs` | Eye check of the Polymarket `fee` unit on 100 summary rows with a non-zero fee. |
| `coverage.mjs` | Anchor coverage over every market: anchored, dropped and excluded counts per category, and how many anchored markets each horizon applies to. Counts only. |
| `sample-run.mjs` | Runs every module once on a few trade files, up to an eligible price at T. Counts only. |

The block-time table is 16,500,004 bytes, so it stays beside the archive at
`data/cache/becker/blockts_step20.bin` and is not copied here. `node scripts/atlas/block-times.mjs build`
rebuilds it byte for byte (one pass over 785 files, about 843 MB, about 30 s), and
`node scripts/atlas/block-times.mjs check` prints its sha256.

## Rebuild order

```
node scripts/atlas/build-tables.mjs            # kalshi-series.json, team-aliases.json, kickoffs.json
node scripts/atlas/block-times.mjs build       # data/cache/becker/blockts_step20.bin
node scripts/atlas/coverage.mjs                # anchor coverage, counts only
node scripts/atlas/sample-run.mjs              # end-to-end smoke run, counts only
```

## Where the rules differ from the entry text, and why

All of these were decided from titles and schedules on the eye checks, before any result was read.

1. **Kalshi scheduled categories.** Hourly ladders use the hour written in the ticker (the same instant
   as "close rounded up to the hour" when the market closes on schedule). Day-coded tickers outside
   economics use the ticker date plus the series' usual day offset at the series clock (the same
   instant as F2 on schedule; never moves with an early close). Economics titles that name a
   scheduled release or meeting use F2 (other month-coded or undated tickers take the text rule;
   see item 8), but the search for the series clock starts 2 hours before
   `close_time`: release times drift by minutes (clock 08:25, close 08:30), and a strict "at or after"
   pushed those anchors to the next day. A title in these categories that reads as a path or
   deadline ('hit', 'before', 'how high', 'become', 'in any quarter') takes the text rule instead.
2. **Kalshi text anchors take their time of day from the words, not from a series clock.** The
   registered "at the series clock" would use a clock learned from close times, and early closes
   help make those clocks. So: 'before <date>' (and a month or year after 'by'/'before') = 00:00
   New York; any other title date = 23:59:59 New York; a ticker date alone = 00:00 New York,
   because mention series date the ticker the day after the event.
3. **Kalshi text anchors are dropped** when the title says 'next ...' with no date (next press
   briefing, next earnings call: the ticker date can be weeks after the event), when the title
   date is already past at `open_time` (a typo such as 'before 2025' on a 2025 market), when the
   ticker gives only a month (the registered rule names a YYMMMDD code), and when the title marks
   a start date ('(Starting ...)', playoff series).
4. **Question year.** A day with no year is the first one on or after the ticker date minus 30 days
   (Kalshi) or on or after `created_at` (Polymarket); a month with no year is the first one whose
   last day is on or after that date minus 31 days.
5. **Polymarket question dates, two exceptions to "differs by more than 1 day: use the question
   date".** Economic data 'in <month>' or 'in <year>' (inflation, jobs, GDP, eggs, border
   encounters) names the period measured: when `end_date` is 0 to 60 days after that period it is
   the release and is kept. And an 'in <month/year>' question whose `end_date` lies inside that
   period keeps `end_date` (election day inside 'in Nov'). Many 'question date used' rows are only
   the `end_date` 00:00 UTC convention (the evening before in New York) against 23:59:59 New York.
6. **Polymarket categories** are the classify.mjs subcategories ('<category> / <subcategory>', or the
   category alone when it has none), as entry 1 says. Every up/down interval is its own category.
   (Checker correction: the freeze had used the top level and pooled 5m with weekly.)
7. **Kalshi games without a lookup** (soccer, tennis, other leagues, MLB with no Polymarket
   kickoff): 1d only, as registered; the six named leagues with no lookup also get G at 00:00
   New York and 7d/30d.
8. **Checker corrections, 2026-12-01, before any result was read.**
   - Kalshi F2 (the only rule that reads `close_time`) now applies only to economics titles that name
     a scheduled release or meeting. Weather, crypto and financial markets with no day or hour in
     the ticker, and economics titles with no release ('cut rates below 5.25%?'), take the text rule.
     Monthly cumulative questions ('Rain in NYC in Aug 2024?', 'more than 75 tornadoes in October?',
     'snow more than 5.2 inches in February') close early when they happen, so F2 had put their
     anchor at the outcome: 10 of 1,186 F2 events had markets closing on different days, each with its
     own anchor. After the change 1 of 1,058 does (Argentina inflation, a single release).
   - Polymarket esports and MMA/boxing, and any game whose end_date is 23:59 New York, get no G.
     Esports series markets end about 2 h after their own game-1 market (494 of 662 checkable), and
     UFC cards end at 23:59:59 New York (504 of 639), so kickoff - 1 h fell inside the event. They
     keep 1d, 7d and 30d.
   - cells.mjs: the integrity gate's per-category share is 97%, as entry 1 says (it was 95%, from F11).
   - Known and left: in the week after US clocks go back, a moneyline's 'end_date - 7d' is 1 h after
     kickoff (end_date is kickoff + 7 days of New York wall time), so G is the kickoff itself, not
     1 h before. Only fills before T count, so no in-game price enters. kickoffs.json takes the mode
     over all a game's markets, so Kalshi lookups are not affected.
9. **Block table tail.** Blocks after the last stored multiple of 20 (82,468,421 to 82,468,430,
   2026-02-02) return no time; the Polymarket anchor bound (2025-12-19) is well before.

## Hashes

Run `shasum -a 256 scripts/atlas/* data/cache/becker/blockts_step20.bin`. The values at the freeze
are copied into the register's dated `frozenFiles` note.
