# tabs18 audit (2026-12-20)

Base: origin/main bfd7eeff. Before figures are from the stored Live check run 50669502065 (build c15ba125, amber),
read against runs 50638327168 and 50664323235. After figures need the Live check on the deployed build (see the end).

## Items, ranked by value

| # | Item | Before (run 50669502065) | Done |
|---|---|---|---|
| 1 | Market pages' phone layout shift | coin 0.374, currency 0.755, fund 0.67, index 0.67, stock 0.493, future 0.17 | Trace only (see below). No height fix: the cause is not proven. |
| 2 | Today › Since starts late | first function request 2,089 ms on a phone and 2,712 ms wide (today/now and today/all: 0.7–1.1 s); last "Loading…" at 3,320 ms on a phone and 4,211 ms wide | The two reads start when the script loads, not after the view is chosen |
| 3 | Undervalued empty cells | 747 of 2,700 cells empty (27.7%): Insiders 97/100, PEG 87/100, Interest cover 86/100 | Every empty cell says why |
| 4 | Under $10 › Drivers "20 sessions" | 31 of 360 cells empty (8.6%), most of them "20 sessions" (CIFR, SKYD, INFQ) | Filled on the server from stored closes |
| 5 | Breakout empty cells | 65 of 240 (27.1%): EPS on a year ago 23/30, Sales 21/30, Growth leg 21/30 (PANW, CRWD, FTNT) | Re-read, unchanged. Cause not found here. |
| 6 | Setups, Econ and Politics phone height | Over 40,000 px only on Everything (v=all): setups 44,437, econ 40,522, politics 38,372. Each sub-tab is 2,775–16,197 px. | Skipped, low value |
| 7 | Top 5 missing things per tab | below | Top 2 built (Screener) |
| S5 | Screener item 5 (screener4's hand-back) | Filters only in the fold, for 8 of 9 columns; the phone scrolls a 48rem-wide table sideways; presets give no day-to-day change; no scan-health row | Column filters, phone cards and new/dropped per preset built. The scan-health row is not built. |

### 1. Layout shift: what the trace shows and why there is no fix

- The existing trace names the plot holder (h-[21.5rem], 344→288) as pushed off the screen from viewport y 114, under the span row.
- In the same load, the chart wrapper grows from 344/400 to 1,562–1,866 px, the 1D/5D/1M buttons go from 44 px to 0 (removed), and the Signal card holder grows from 812 to 1,980–2,192 px.
- Unscrolled, the page order is header, signal, facts, range, chart, so the plot should not be at y 114. A Suspense boundary hiding the content and showing it again would explain this, but I have not proven it.
- Reserving a height on a guess could move the shift somewhere else, and I may not load the site from this Mac to check. So the deliverable is a richer trace in the Live check:
  - Each entry records up to 5 sources, each with up to 10 ancestors and their height before and after.
  - The Live check report gains a section "Layout shift trace on a phone".
- The next Live check on main will name the element that changes height. The fix is then one reserved height on that element.

### 3. Undervalued: the reason in every empty cell

- Insiders:
  - "not read yet": no kept SEC Form 4 read for that company.
  - "none filed": a Form 4 read on day D found nothing. The cell's hover text gives the day.
  - Never "none" for a company that has not been read.
- PEG and Interest cover: the reason the formula already gave, in short words: "loss", "not read yet", "shrank", "loss year", "< 4 years", "years gap", "none filed", "no P/E".
- No score changed. score.ts (learn5's file) is not touched.

### 4. Under $10 drivers

- "20 sessions" is now worked out from stored closes when the live read has none.
- Source order: closes_daily (close × adj_factor) first, then screen_days_adj.
- A value needs 21 or more closes, the newest within 10 days, and every close above zero.
- The note says how many cells were filled this way.
- The Explosive list is left alone, because it feeds the registered forward record.

### 5. Breakout

- Growth comes from company-fundamentals (pipeline4's file) through kv breakout-growth.
- /api/feeds (read with the cron secret): 152 warm feeds, 141 on time, 6 late, 5 paused. None of the late or paused feeds is SEC or breakout.
- Next step, for pipeline4: log why PANW, CRWD and FTNT come back with no year-ago EPS or sales in company-fundamentals.

## 7. Top 5 missing things (evidence), top 2 built

1. **Screener on a phone (built).** The table is min-w 48rem inside a 32rem-high scroll box, so a phone scrolls sideways through 9 columns. There is now one card per stock: price, today's change, BUY / NOT A BUY reading, one column you pick (remembered), and the rest under More. 40 cards at a time.
2. **What changed in a saved screen (built).** Presets gave no day-to-day change. Each saved preset now shows how many stocks are on it today, which are new, and which dropped since the last scan day this browser kept (3 days kept, in this browser only).
3. Filters on every Screener column. Built as part of S5: a filter row under the header, plus "Stock or name", "Today from/to" and "Past month from/to". Presets keep these filters; older presets still load.
4. Screener scan health on Data status. Not built. screener4 landed on main (c76094aa) during this round, and its scanHealth already shows on the Screener's own Scans view (screener-scans.tsx, data-scan-health). Data status already has rows for the same stores (screen-days, the wider scan, universe-wide-state). A registry row would repeat them, and the page and its runner (data-status.tsx, run.server.ts) are pipeline4's files.
5. Sections held back on Everything. The Live check lists 141 "missing-section" items (133 → 140 → 141 across the three runs). They are parts held behind "Show …" on fold-in-all tabs, which is by design. A future round could teach the check about held parts so the list becomes readable.

## Skipped as low value

- Item 6: folding Everything on Setups, Econ and Politics. Everything exists to show every part at once, and each sub-tab is already 2,775–16,197 px.
- Other phone-height findings (cheap/price 38,853; deals/all 36,755; buy/all words 28,634) are outside this brief.
- Teaching the Live check about held parts (item 7.5): it changes how a finding is read, not what the owner sees.

## Changelog lines

- Today › Since starts loading its bets and board as the page opens, instead of after the view is chosen.
- Undervalued's empty cells now say why: "not read yet" or "none filed" for insiders, and the reason for an empty PEG or interest cover.
- Under $10 › Drivers fills the 20-session change from stored daily closes when the live read has none.
- The Screener has a filter under every column, including stock or name and ranges for today's and the past month's move.
- On a phone, the Screener shows each stock as a card with its price, today's change, its reading and one column you choose.
- Each saved Screener preset shows which stocks are new and which dropped since the last scan you saw.
- The Live check report now traces which element moved, and by how much, when a page shifts on a phone.

## Tests (normal and under scripts/clock-ahead.mjs, all pass)

- today-stall.test.ts, drivers.server.test.ts, value/view.server.test.ts, value/view.test.ts
- screener-plain.test.ts, tabs16.test.ts, plus 12 guard files: 79 pass
- scripts/shift-trace.test.mjs, smoke-lib.test.mjs, and all scripts/**/*.test.mjs: 616 pass
- tsc --noEmit: clean
