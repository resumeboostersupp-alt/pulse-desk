# uiux8: UI/UX, round 1 of 30 (the whole-product track)

Owner, 2026-12-24: "Can you also do 30 rounds on ui/ux"; "Think about the ui/ux of each tab". Value first (2026-12-19):
this round buys "where am I" on every page (a breadcrumb that keeps the page's name, one name per page, a browser tab
that says which page and sub-tab it is), two health counts that say which check they count, and a bet panel that reads
on a phone. No page gained words without losing more elsewhere: the header lost the clock's detail and a duplicate
search box at 1440; Simple lost an operational line on every stock page.

Files: research/uiux8/review.md (whole-product findings, ranked), research/uiux8/tabs.md (one section per page and
sub-tab with scores and top fixes; the next rounds' order), this audit.

## Method

Live check 51662443716 (build dfd25842, 2026-12-24 20:47 UTC) was read first: report.json (522 loads), report.md, the
quiet sweep and every key shot and shot. Each shell change was then measured on a local dev server with every outside
host refused (keep/uiux8-walk-tools/guard.mjs) and every server answer refused, with the same probe before and after
(shell-probe.mjs; "before" = the changed files put back to main's copy, swap-measure.sh). Locally the header's chips have
no data and read "…", so the probe first writes the live check's chip words into them (SIM=before/after: "Updated just
now", "1 feed failing · 3 late", "Health: 11 red", and "2 to fix" before / "Daily check: 2 to fix" after): the breadcrumb
is measured beside chips as wide as the live ones. The bet panel row was measured with the real stylesheet and the
live shot's own words, as on main and as changed (verdict-inject.mjs). One dev server, stopped by its pid. Shots:
patches/uiux8-walk/. No bet tab was opened locally.

## Upgrades (9), before and after

| # | What the owner gets | Before | After | Where |
|---|---|---|---|---|
| 1 | The breadcrumb keeps the page's own name at 1440 px | live shots: "Tests & sources › Pr", "Bets & sports › Bets", "AAPL ·…"; local with live chip words: the page's name cut to **0 px on 7 of 8 pages** (Track record, Tests, Calendar, Crypto, Swing, Model lists, Strategic) and 37 of 54 px on Glossary | **8 of 8 whole** (e.g. "Proof › Track record", "Commodities › Strategic materials"). The market clock's detail ("· Opens Mon 9:30 AM ET") shows from 1680 px (always in its hover); the header's search box is an icon up to 1535 px (the side column beside it has the full box); a part of a merged tab shows its group from 1680 px (the side column shows the group open) | app-shell.tsx, desk.tsx |
| 2 | The sub-tab is in the breadcrumb from 1536 px (was 1680) | "Proof › Track record" at 1536 | "Proof › Track record › Calls graded", "Economy › Calendar › Release cards", "Commodities › Strategic materials › Companies", every name whole at 1536 | desk.tsx |
| 3 | One page, one name, never twice | the breadcrumb and the browser tab said "Kalshi vs Polymarket" while the part row said "Both exchanges"; "Economy › Economy › Economic calendar", "Look up a market › Crypto prices › Crypto prices", "Find stocks › Swing setups › Swing setups" | a part is named as its part row names it; a family named like its group or page is left out: "Economy › Calendar", "Crypto prices › Prices and flows", "Swing setups › Rankings and setups"; tested for every page (no name twice) | wayfinding.ts crumbOf, desk.tsx |
| 4 | Browser tabs and the history say which page and sub-tab: the most specific name first | "Pulse Desk · Track record", "Pulse Desk · Economic calendar", "Pulse Desk · Crypto prices": every tab in a row began "Pulse Desk · " and no sub-tab | "Calls graded · Track record · Proof · Pulse Desk", "Release cards · Calendar · Pulse Desk", "Prices · Prices and flows · Crypto prices · Pulse Desk"; a market page "AAPL · Apple · Pulse Desk" | wayfinding.ts docTitle, doc-title.tsx (inside the sub-tab provider) |
| 5 | Bet panel on a phone: the verdict's reason reads across the card | key shot kalshi-bet-panel@phone: the reason in a column beside the "LEANS NO · not a proven edge" badge; same words, real stylesheet at 375 px: **49 px wide, 771 px tall** | the reason under the badge: **309 px wide, 167 px tall**; 1440 px unchanged (850 px, 77 px) | bet-value.tsx |
| 6 | The header's two health counts say which check each counts | "Health: 11 red" beside a bare "2 to fix" (the daily check) | "Health: 11 red" beside "Daily check: 2 to fix" ("Daily check: 1 to look at", "Daily check is late", "Daily check: all clear"; an old result keeps its own age word) | health-dot.tsx, wayfinding.ts dailyChipWord |
| 7 | On a phone the Health pill says what it counts | a bare red dot on every page (live phone shots) | "● 11 red" (amber: "3 amber"; green stays a dot) | health-pill.tsx, wayfinding.ts healthPhoneWord |
| 8 | A stock page with no Marketstack price no longer shows the site's daily allowance on its first screen in Simple | "No Marketstack price: Marketstack's latest price was not read: waits: the live share of today (194) is spent." (live shot markets-stock) | Simple: "No second price from Marketstack right now."; Detailed and the hover keep the whole reason; the line keeps its fixed height (tabs27) | marketstack-live.tsx |
| 9 | "How to read" is one line on a phone | the label wrapped to two lines beside the switch on every tab (live phone shots) | "› How to read" on one line below 640 px; the full words from 640 px. Row height unchanged (46 px: the switch sets it) | plain/plain.tsx |

Shots: header-before@1440.png / header-after@1440.png (Track record, live chip words), phone-before@375.png /
phone-after@375.png (Sources: the How-to-read line; the before shot already carries upgrade 7's pill, see Not verified),
econ-after@375.png, bet-verdict-before-after@375.png.

## Weaknesses found and not fixed this round (each with why)

From review.md: the shell before the page's own header on every tab (per-page change: next rounds, market page,
Screener, Bets first); three verdicts on the market page's first screen and untested calls styled strongest on Today
(signal-card.tsx is shared: round 2 with an owner-visible before/after); heavy first renders and tall phone pages
(tabs track items; listed per sub-tab in tabs.md); bare "Loading…" screen-reader text on 49 loads (low value); thin
sub-tabs (merges are owner decisions); empty cells (tabs track; tabs43 folds crypto sentiment); Buying windows "Nothing
has earned a place yet" against Today's "Open buying windows" (not yet read: next round).

## Tests

uiux8 suite: 9 tests (src/lib/uiux8/uiux8.test.ts via scripts/uiux8-suite.test.mjs; the child env drops
NODE_TEST_CONTEXT), pure functions with controls both ways (every page's breadcrumb has no repeated name; a family with
its own name keeps it; Everything never names the tab; green leaves the phone pill a dot) and source checks for each
display change. tabs33's header test and tab-merges' breadcrumb test follow the changed lines.
Related files (scripts/related-tests.mjs: 403 files, the always-run checks included: test-list, test-figures, the ledger
tests, fetch-guard and every scripts/*.test.mjs), in batches of 10 with no-real-fetch preloaded, on dfd25842: normally
2,938 pass / 1 fail (ux1.test.ts "ten years of daily closes replay in well under a second": 5.5 s under a load average
near 40; it passes alone, below), under the clock-ahead preload 2,938 pass / 1 fail (audit18 "host lock note", a test
main fixed in bacce3a7 while this ran; passes after the rebase). After the rebase onto bacce3a7 (tabs43 merged): the
2 files new to the related set (tabs43's test and suite) plus ux1, audit18, the uiux8 suite, tab-merges, tabs27, tabs32
(both), tabs33, fetch-guard, test-list, test-figures and the ledger tests, 15 files: 114 pass / 0 fail each way. After the second rebase onto b105324d (weak7 merged): those
plus weak7's suite, 16 files: 116 pass / 0 fail each way.
Narrow typecheck on the 12 changed TypeScript files: exit 0 before the rebase and after it. No changelog.ts,
register, test-ledger or package.json change; no workflow or smoke-script change; no migration; no chart file; no file
weak7 or audit21 changes (checked against both branches and worktrees before the commit; weak7 merged during the round and touches none).

## Not verified

- Every measure is local (no data, chips given the live check's words); the first live check after the merge is the
  proof (header: the page name whole at 1440 on Track record, Bets, the market page).
- The browser tab's name is read from document.title in the local page; a real browser's tab strip was not looked at.
- phone-before@375.png was taken after upgrade 7 was written (health-pill.tsx was not put back for that shot); the live
  key shots are the "before" for the phone pill.
- The bet panel's change was measured as injected markup with the live shot's words, not on a bet tab (bet tabs are
  never opened locally).
- At 1536 to 1679 px a long sub-tab name can still be cut (Strategic › Companies: 114 of 115 px of the page name).

## Skipped as low value

- Naming every bare "Loading…" Skeleton: screen-reader text only.
- Arrow keys on the part row: it is a nav of a few buttons with aria-current; Tab reaches each.
- A second Glossary link where the phone row already lists Glossary (Tests & sources pages): one tap either way.

## Next round, ranked

1. Read the first live check after this merge: the header shots at 1440 (page name whole), the phone pill, the bet panel.
2. The market page (tabs.md lowest four): one verdict on the first screen; price and change before the shell rows on a
   phone; the stock page under the 12,000 px phone budget.
3. Today: untested calls with the one Untested badge, quieter than a tested reading; the first-visit guide under the lead.
4. Explosive (lowest overall): Research's 36,083-word first render; Squeeze's always-empty column.
5. Board/Tests scoreboards: fold rules with no graded row (12.4% empty).
6. The shell order: the Signals strip under the page's own header (per page, starting with Screener and Bets).
7. Under $10 › Price (12,847 px on a phone).

## Changelog lines

- fix: The breadcrumb at the top of the page keeps the page's own name on a laptop-width screen; before, the status chips beside it cut it to nothing on most pages ("Tests & sources › Pr"). (uiux8-a)
- fix: A page is named the same way in the breadcrumb, the browser tab and its row of parts ("Both exchanges", not "Kalshi vs Polymarket" beside it), and no name is shown twice ("Economy › Calendar", not "Economy › Economy › Economic calendar"). (uiux8-a)
- feature: Each browser tab now names its page and sub-tab first ("Release cards · Calendar · Pulse Desk"), so open tabs and the history tell pages apart. (uiux8-a)
- fix: On a phone, a bet's verdict reason now reads across the card under its badge, instead of one word a line beside it. (uiux8-a)
- fix: The header's daily check says "Daily check: 2 to fix" instead of a bare "2 to fix" beside the Health count, and on a phone the Health dot says what it counts ("11 red"). (uiux8-a)
- fix: A stock page with no second price from Marketstack says just that in Simple; the reason stays in Detailed. (uiux8-a)
