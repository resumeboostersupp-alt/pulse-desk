# sig24 c1: which stored Marketstack closes may be shown or copied (2026-12-30)

## What was wrong
- A stock chart's part older than Yahoo's ten years was on a wrong share basis, or had a false step at a split, for at
  least some of the listings that have one (count kept privately). A split already in the closes was applied to them again. The study export repairs
  this (`repairSplits`), the chart did not. The coordinator took that part off every chart the same hour.
- Some listings held another listing's price on some days (kept privately). The history reader kept one row a day per ticker
  and never read the exchange or currency sent with it.

## What changed
- `src/lib/sig24/trusted.ts`, one rule for every reader below: an older part is used only when it agrees with the other
  source at the join (middle of the first 60 shared sessions within 2%, at least 5 of them) and no unexplained step lies
  inside it (60% or more in a session, or one the size of a stored split). Otherwise the part starts after the step.
- Stock charts: the older part is back, listing by listing. When closes were left out, the line under the chart says how
  many, before which date and why.
- Marketstack explorer: days the site's own daily closes hold at another price (over 2% apart) are left out of the
  chart, table and CSV and named. A large step nothing explains is named; the closes before it stay, marked not confirmed.
- Charts of listings Yahoo does not carry: the split repair, and nothing from before a split it cannot settle.
- Older closes going into the Screener's packs: each added day is judged by itself. A day from 2026-02-25 to 2026-12-10
  is added only when closes_daily holds the same price that day.
- New history rows keep the exchange and currency Marketstack sends (no extra request, no migration: inside the pack).

## Measured on the stored rows
- How many listings fail at the join or start later: kept privately. Checked by shape on AAPL, HDV and RTX.
- Tried and dropped: finding another listing's days by volume alone. It flagged far more right days than wrong ones.

## Changelog lines
- Stock charts reach back past ten years again, only for stocks where the older prices agree with the newer ones; the line under the chart says when older prices were left out and why.
- The Marketstack explorer leaves out days that hold another listing's price (RTX and FTAI in 2026) and says which.

## Not verified
- The live pages. Look after the deploy at AAPL, PANW, SCHD (chart, "Max") and at RTX and FTAI (explorer).
- Older closes already copied into the Screener's packs before this patch are not re-judged here (part c counts them).
- A real fall of more than 37% in one session inside the older part also cuts the chart there: the rule cannot tell it from a fault.
- marketstack_eod (the daily rows) has no exchange or currency column; adding one needs a migration.
