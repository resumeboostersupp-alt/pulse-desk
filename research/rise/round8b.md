# Round 8b: the weekly list of like movers could not find its prices (2026-12-30)

**Short answer.** The first dry run on the site covered 1,419 of 3,929 stocks and ended on 24 December, two sessions early, so its own guard refused it. Nothing wrong was stored or shown. The rule was right; the job looked in the wrong places for closes and volumes. The study, its rule, the least of 2,000 stocks and the register are unchanged.

## What was wrong

| Part | Where the job looked | Where the figures are |
|---|---|---|
| Closes of the nightly scan's stocks (about 2,470) | Their price packs, which start on 2026-12-18 | `closes_daily`, two years, with a factor for splits |
| Volumes | Packs, then Marketstack's daily rows | Packs since 2026-12-18; Marketstack's daily rows for the most traded; the long histories before that. `closes_daily` holds none, and the per-stock feature table is switched off |
| The newest session | SPY's long history, which ended 2026-12-24 | SPY in `closes_daily` and in its pack, to 2026-12-29 |
| One day's moves, for a page | Marketstack's daily rows: 612 listings on 2026-12-29, and none for SPY | `closes_daily` and the packs |

Counted on the site's stores on 2026-12-30 at 19:30 UTC. NVDA, OKLO and XOM each hold 7 closes in their packs.

## What it does now

- Closes come from the store that reaches back further. Days it lacks are added from the other only while the two agree within 1% on the newest days both hold, so two share bases are never joined.
- A stock still needs a volume on 15 of the last 20 sessions. The old fallback was content with 10; that is gone. A volume is taken as dollars from its own row.
- The dry answer counts why stocks fall out: no close that day, under $5, volume on fewer than 15 of 20 sessions, under $1 million a day, fewer than 100 closes.
- A page reads one day's moves from `closes_daily` and the packs, once in ten minutes for all days. A split does not show as a fall.

**Will enough volumes be there?** On our own copy of the long histories, with the packs' sessions since 2026-12-18 added, 3,745 of 3,746 stocks reach 15 of 20 on Saturday 2 January. From mid-January the packs alone are enough, and the long histories are no longer read.

## Checked

On made-up stores shaped like the site's: 200 scan stocks with a week of packs, 100 with long packs, SPY's history three sessions old, one split between the stores, and one stock each that is cheap, little traded, without volume, and young. Each is counted under its own reason.

## Not verified

The live dry run: its count of stocks and its time.

## Changelog lines

- fix: The weekly list of stocks that move alike now reads prices and volumes from the stores that hold them. Its first trial covered only 1,419 of 3,929 stocks, so nothing was stored or shown from it.
- fix: "Which stocks moved with it" now reads a day's prices for every stock on the list, not only the several hundred most traded.
