# uiux9: UI/UX round 2 of 30 (focus gap G3), cut short

The owner ranked UI/UX after the model, data and formula tracks on 2026-12-25 ("prioritize the other ones first"). This
round hands back what was built and adds nothing new. Every upgrade is display and wiring only: no figure, verdict, test
record, register entry or source changed. Every upgrade below moves G3 (whole-product UX). None moves G1, G2 or G4.

Delivery: uiux9-a.mbox (one code commit plus this audit) and **uiux9-desk.patch**. The desk.tsx wiring is a separate
patch because tabs44 and models2 change desk.tsx this round. It applies cleanly to main, to main after
models2-desk-props-age.patch, and to the tabs44 worktree's desk.tsx (`git apply --check`). The patch also carries
src/lib/uiux9/desk-wiring.test.ts and scripts/uiux9-desk-suite.test.mjs, so CI never greps for wiring that is not there.

## Upgrades

| # | What the owner gets | Before (live check 51722081035, build 68521cd7) | After | Where |
|---|---|---|---|---|
| 1 | Today's lead card shows Best plays only (owner yes 12-25) | Today had no Best plays card. The windows card ("A signal fired for ABTC…") was the lead answer to "what to buy" | A "Best plays" card sits above Open buying windows. Today it reads "Nothing has earned a Best plays place today", with one line on what a place needs, the full reason in a fold, and a link that scrolls to the windows card below it. The windows card keeps e2e2's wording. No candidates on Today | components/uiux9/today-best-plays.tsx, lib/uiux9/lead.ts todayLead, page-views.ts (Start here); **wired by uiux9-desk.patch** |
| 2 | An untested call is never styled strongest | today@wide: 12 bold green filled "LEANS UP strong" badges (border-2, extrabold), with "Rule not tested yet" in small grey | An untested buy badge has a thin outline, no fill and semibold weight, plus one "○ Untested" tag. A call named by a rule whose test passed (Today's `tested` row), or a proven board, keeps the full badge. The same rule applies to list cells, the market header and Undervalued's LEANS UP. Words and verdicts are unchanged | signal-card.tsx VerdictBadge, components/uiux9/untested-tag.tsx, signals-today.tsx, undervalued-tab.tsx |
| 3 | One verdict on the market page's first screen | markets-stock@wide: the header's NOT A BUY + Watch, the Signal card's large (text-2xl) NOT A BUY, and "Model rating: HOLD — no reliable call" | The header verdict leads. The Signal card repeats it once, at the header's size ("Verdict, as at the top of the page"). The model rating is folded under "Other reads · Model rating, not tested yet". leadRead picks the read whose own test passed, and with neither passed it picks the rule's verdict. Laggard warnings stay open | signal-card.tsx, lead.ts leadRead |
| 4 | The answer comes before the framing on the market page, Screener and Bets | The How-to-read row and the "Signals firing" strip came above each page's own header (market name and price, the Screener's title, the Bets count) | Both now come right under the page's own header on those pages. Every other page is unchanged | bets.tsx `frame` prop; **desk.tsx in uiux9-desk.patch** (frameUnderHeader) |
| 5 | Lighter heavy pages | Explosive › Research 36,083 words in its first render; today/all@phone 12,222 px (What changed 2,496 px; Signals today 1,650 px); cheap/price@phone 13,959 px (running flags 1,318 px, checklist 1,448 px) | Explosive's research fold is built on first open (**patch**). On a phone, What changed starts with 3 kinds, Signals today with 5 calls (its held place keeps the same cut), and Under $10's running flags and per-stock checklist are one line each that opens. The checklist's warnings stay in view. Computers are unchanged, and no list is capped (the owner's Under $10 rule) | what-changed.tsx, signals-today.tsx, cheap-context.tsx, cheap-breakout.tsx; desk.tsx (patch) |

## Re-scored tabs (projected: the live check after the merge decides)

| Tab | Before | After (projected) | Moved by |
|---|---|---|---|
| Explosive | 3.56 | ~3.8 (Research first render down from 36,083 words) | 5 |
| Today | 3.74 | ~4.1 (clarity 3→4, trust 3→4, phone 3→3.5) | 1, 2, 5 |
| Today's board | 3.76 | 3.76 (not touched: board.tsx is tabs44's) | none |
| Market page | 3.76 | ~4.1 (clarity 2→3.5) | 2, 3, 4 |
| Under $10 | 3.8 | ~3.9 (Price flags phone, about −2,700 px) | 5 |
| Undervalued | 3.8 | ~3.9 (trust 3→4) | 2 |

research/uiux8/tabs.md is not edited this round. The projections above stand until a live re-measure.

## Tests

- uiux9 suite (scripts/uiux9-suite.test.mjs → src/lib/uiux9/uiux9.test.ts): 13 tests. They cover pure rules with
  controls both ways, plus source checks. They fail on main, where lead.ts does not exist.
- desk-wiring.test.ts (3 tests) ships with the patch. With the patch applied, it passed alongside tabs32, ux2, tabs12 and
  page-views: 44 pass / 0 fail.
- tabs32's Screener regex and tabs38's Signals-today regexes follow the changed lines.
- narrow-tsc ran with the patch applied (bets, desk, signal-card, signals-today, undervalued-tab, page-views and their
  imports): exit 0.
- Related tests: see the hand-back report for the batch results, run both normally and clock-ahead.

## Not verified

- No before/after render PNGs were made. The round was stopped before the local headless walk.
  keep/uiux9-walk-tools/inject.mjs is ready for it. Every "before" figure is from live check 51722081035, and every
  "after" is from code and tests only.
- Layout shift on the market page is not measured. With the patch, the How-to-read row and the strip move from above the
  header to below it once a market is open; before that, the top hold still shows. Read markets@phone in the first live
  check after the merge.
- Best plays card's height and look on Today are not rendered.
- The quiet badge's contrast was not measured (text-up on an outline with no fill).

## Next round (when UI/UX comes up again)

1. Render and live-check items 1-5; re-score the tabs in tabs.md.
2. Today's board: fold the scoreboard rows that have no graded row, and mount the scoreboard closed in Everything (board.tsx, after tabs44).
3. Screener: Backdrop and the copy note still sit above its header.
4. Market stock page on a phone (12,942 px): Key figures and the evidence block.
5. Today's windows card on a phone (1,704 px; buying-windows.tsx, after e2e2).

## Changelog lines

- feature: Today opens its buy answers with a Best plays card that shows only signals that earned a place; today it says plainly that nothing has, and links to the open buying windows under it. (uiux9)
- fix: A call whose rule is not tested yet ("LEANS UP strong") is now drawn quieter, with an "Untested" tag, on Today, in the lists, on market pages and on Undervalued; tested calls keep the bold badge. (uiux9)
- fix: A market page shows one verdict at the top; the Signal card repeats it once at the same size, and the model rating sits under "Other reads" with its test status. (uiux9)
- fix: On a market page, the Screener and Bets, the page's own name and answer now come before the How-to-read row and the Signals strip. (uiux9)
- fix: Lighter pages: Explosive's research loads only when opened, and on a phone Today and Under $10 start their longest lists folded, with one tap to show all. (uiux9)
