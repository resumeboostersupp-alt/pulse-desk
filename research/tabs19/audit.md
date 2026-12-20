# tabs19 audit (2026-12-20)

Base: origin/main a6f63f52 (tabs18 live at 41c1f20b, pipeline4 and sources5 merged). Before figures come from the
first Live check on 41c1f20b (run 50683166910) and from the first nightly reconciliation (kv reconcile:v1,
2026-12-20 21:31Z, day 2026-12-18). The after figures need a Live check on a deployed build that includes this branch.

## Items, ranked by value

| # | Item | Before | Done |
|---|---|---|---|
| 0 | Reconcile: index day change 5 of 10 apart | NQ=F +2.67% vs −0.01%, ES=F, YM=F, RTY=F, ^HSI +0.61% vs +0.23% | The futures were two different windows. They are no longer compared. HSI waits for the fixed backdrop. |
| 1 | Market pages' phone shift | stock 0.98, currency 0.74, coin 0.66, index 0.39, fund 0.38 | The "On this page" row holds its place from the first paint |
| 3 | Breakout empty cells | 65 of 240 (27.1%). 21 of the 30 watchlist stocks had no growth stored at all | Growth is read first from SEC copies already in the store |
| 4 | Display spec leftovers | 181 hyphen-minus cells on 9 tabs (live check 41c1f20b) | 7 formatters fixed (about 175 of the cells) |
| 6 | Idle PGlite timer in tests | about 10 s idle per file | Every PGlite is closed in one root after() hook. reconcile.test.ts went from 10.8 s to 1.0 s. |
| 2 | Screener › Every stock scrolls sideways 485 px at 1440 | scrollWidth 1,925 at 1,440 | Not changed here: the file is learn5's. A one-line fix is handed over (below). |
| 5 | Phone heights cheap/price 38,853, deals/all 37,110 | | Skipped, low value |
| 4b | Lineage notes on every tab's main panel | 6 panels wired | Skipped, low value |

### 0. Reconcile: two windows, not an error

- The backdrop measures ES=F, NQ=F, RTY=F, YM=F, BTC-USD and ETH-USD "since 16:00", which is the move after New York's close.
- The board's futures change runs from the previous settle, so NQ=F +2.67% (Friday's session) and −0.01% (Friday 16:00 to the last bar) were different windows.
- `indexChanges` now compares only the backdrop's "day change" lines (Nikkei, Hang Seng, KOSPI, Euro Stoxx 50, DAX, FTSE). It uses the stored basis, or the backdrop's own list for an older stored copy.
- Expected next run: about 6 compared instead of 10, and the 4 futures no longer apart.
- **HSI**: the backdrop in the store is Friday's. The after-hours step only reads on weekdays, from the close to 20:00 and from 04:00 to the open. So pipeline4's fix (the previous close from the one-session read) has not yet written a new backdrop. The test shows that the fixed base (22,006.64 / 21,872.67 − 1 = +0.61%) agrees with the board. **Integrator:** read the reconcile run of Tuesday 2026-12-22 06:33Z (day 2026-12-21). ^HSI should no longer be apart. If it still is, the board side is the next suspect.

### 1. Market pages: the element that moved

The tabs18 trace on the 41c1f20b check names it:
- At about 2.4 s on a phone, with the page unscrolled, every block in view moved down 41 px. The Signals row went from y 184 to 225, the stock grid from 258 to 299, and the plot was pushed from y 114 (the sticky line) off the screen.
- The stored screenshot shows the cause: the sticky "On this page" row, which sits under the header.
- `JumpBar` drew nothing until the page was 2.5 screens long and had four headings. On the market pages that happens after the chart and the Signal card land, so the row then appeared and pushed the page down.
- On a computer the same row sits at y 57, and the "pushed off from y 57" entries on index, stock and fund wide are the same cause.

Fix:
- `JumpBar` takes `reserve`, and desk.tsx passes `reserve={tab === "markets"}`. The market pages draw the row from the first paint, offering "Top of the page" until the sections are read.
- Other pages keep the old rule.

Not proven yet: it needs a Live check on a build with this change. Expect markets:* phone shifts well under 0.1 if this was the whole cause.

### 3. Breakout: why the growth cells were empty

Read on the deployed site (api/figures, breakout-radar `rows[id=X].extras.growthAt`):
- 21 of the 30 watchlist stocks have never had growth stored: PANW, CRWD, FTNT, NET, ANET, REGN, CSCO, AMGN, TGT, TMO, PLTR, TXN, SHOP, ABNB, BRK-B, LMT, SNPS, SBUX, SPGI, UPS, META.
- So the cause is not period matching or fiscal-year ends. The SEC is asked for at most 6 stocks a run, and an unread copy stores nothing, so most of the list was never reached.
- The fix: before the six-a-run SEC loop, one kv query reads the SEC copies company-fundamentals already keeps (`sec-fundamentals:<SYM>`, read for Undervalued and the company pages). It stores growth from those with no request.
- A remaining dash for a loss-making stock (EPS not positive a year ago, e.g. ZS) is by design, and the checklist line says why.
- **Integrator, after deploy:** the next finishing run of breakout-forward. Then `extras.growthAt` should be set for most of the 21.

### 4. Display spec

These now use `signedMinus` (true minus; no sign on a zero):
- breakout-rules `pctText`
- options-chain `g` (Δ, Γ, Θ, V)
- options-explorer delta
- entry-spread `pc`, `gap`, `change`
- undervalued `sgn` and news mood
- strategic `pctSigned`
- short-interest `pct`
- commodity-companies correlation

Left as they are:
- Holdings "−5.0%": a worked example in the "What this section shows" text.
- Econ "crowd's pick -0.09 (even money)": one cell.

### 6. Tests

- `src/lib/test-pglite.ts` registers one root `after()` hook when it is imported, and closes every PGlite opened through `migratedDb` or `closeAfter`.
- 77 files that opened `new PGlite()` themselves now wrap it in `closeAfter(...)`, with a static import.
- The 206 files that use PGlite: 1,245 tests pass normally, 0 fail.

### 2. Screener › Every stock (hand-over, learn5's file)

- The live check's layout list does not count `<select>` (it has no text node of its own), so the overflow list was empty.
- The filter row is `lg:grid-cols-[minmax(0,1fr)_repeat(7,auto)_5rem_5rem]` with seven selects whose longest options are about 150–250 px. That needs about 1,600 px against roughly 1,100 available.
- Once learn5 has merged, in `src/components/screener-every.tsx`:
  - the grid becomes `lg:grid-cols-[minmax(0,1fr)_repeat(7,minmax(0,auto))_5rem_5rem]`;
  - `Select`'s class gains `w-full min-w-0`.

## Skipped as low value

- Phone heights of cheap/price and deals/all: they come from long lists by design, and no decision gets faster.
- Lineage notes on every remaining tab: a hover note per panel, many files, and no figure changes.

## Changelog lines

- Market pages no longer jump down a line about two seconds after they open on a phone: the "On this page" row holds its place from the start.
- The nightly cross-check compares an index's day change only with overnight lines measured over the same day, so the futures no longer show as false disagreements.
- Breakout's EPS, sales and growth columns fill from the company filings the site already holds, instead of six stocks a day.
- Breakout, the option chains, Report › Timing, Undervalued, Strategic, Short interest and Shortages show negative figures with a true minus sign.
