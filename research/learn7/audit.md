# learn7 audit: formulas, next round (owner 2026-12-21: "Keep upgrading everything all tabs all data and all formulas")

Builder learn7, branch builder/learn7, started from origin/main at f7c0ef2a (learn6 live), rebased onto 5181bd77 (tabs21) before delivery. Registered first, in one commit
before any code or data read (research/register.json, 2026-12-21T02:38Z, commit cabd7f02):
2026-12-21-learn7-quality-value-challenger and 2026-12-21-learn7-bets-mark-fill-study (described only, with its forward
trigger fixed in the entry). No scored entry, verdict or pass bar was touched.

## Value ranking (done in this order)

1. Item 2, filings coverage: the quality and value inputs are the only first-hand inputs with a long published record
   that the stock model has never been able to try; the fix is small and unlocks them within days of deploying.
2. Item 4, the bets mark-fill study: learn6 showed buying at the ask is the whole loss; this is the one cheap question
   that could turn the bets record around (does a quote at the mark fill, and does it still lose?).
3. Item 3, estimate revisions: no source gives a history, so the only value is to start keeping one now (no request).
4. Item 1, wording: the owner reads these words daily, but only one of the five is in a file free this round.

## Item 2: why the filings inputs cover 2.3% of stock-dates, and the fix

Read 2026-12-21 ~02:07Z: `/api/jobs?filings=status` (store reads only), the filings-features.yml run logs, and the
deployed filings export (`filings=export`, one part, 8,059 rows).

- **The SEC copies held are few: 139 of 5,488 companies.** The reader was off (owner switch) until 2026-12-19 ~13Z,
  then read about 6 companies per half-hour run (~450 documents a run, about 60 documents a company: every 10-K, 10-Q
  and results release since 2018) for ~19 hours, until the SEC refused a request at 2026-12-20T08:03Z. Every SEC reader
  on the site is paused until 2026-12-21T08:03Z (the pause is never cleared by hand). Since then every run says
  "the SEC refused a request; every SEC reader is paused".
- **The figures waited behind the documents.** The quality and value inputs (fscore, gross_prof, accruals,
  asset_growth, debt_assets, interest_cover, share_chg_12m) come from ONE companyfacts read per company, but the facts
  call only took companies whose lists the docs pass had already read. So 110 companies had figures ("XBRL companies
  5-6" a run). The export holds 112 symbols with features.
- **A join hid part of what was held.** learn6's challenger (and learn1's A2) read every input from the stock's newest
  filing row of any kind. A results release or a text-only row after a 10-Q has no XBRL figures, so it hid the 10-Q's
  until the next one. On the 112 covered stocks, weekly from 2025-07-25 (66 dates), each input's share under that join
  against a per-input join (each input takes its own latest value at most 130 sessions old):
  fscore 49% / 62%, gross_prof 52% / 64%, accruals 78% / 95%, asset_growth 78% / 95%, debt_assets 42% / 52%,
  interest_cover 43% / 55%, share_chg_12m 82% / 98%.

What changed (src/lib/filings/reader.server.ts serveFacts):
- The facts call reads a company's filing lists itself when the docs pass has not reached it (the same readLists, so
  the docs pass later skips that step; the site's filing history store keeps the read too), then its companyfacts:
  2 or 3 requests a company at the same 2 a second, through the same one SEC helper, inside the same window, with the
  same refusal pause. Up to 40 companies a call (FACTS_PER_CALL). Companies whose lists are read come first; a company
  whose lists failed is closed as the docs pass would close it. Nothing else in the reader changed; the Actions job is
  unchanged (one facts call a run, then documents).
- Expected after deploy and once the pause lifts: ~35 companies a run x 48 runs a day, so every company's figures in
  about 3 days, against ~16 days for the documents alone. That puts accruals, asset growth and share issuance past 30%
  of stock-dates after roughly 1,600 companies (about a day), and the F-score after about half the panel.
- The per-input join is src/lib/learn/fund-join.ts pickFund, used by scripts/learn-wl-challenger.mjs makeExtra.
  "latest-row" is the default and is the join the scored entries used (the A2 smoke run's output is byte-identical
  before and after, generatedAt aside); "per-input" is the registered challenger's.

Registered: **2026-12-21-learn7-quality-value-challenger.** learn6's procedure unchanged (same candidates, same
selection-span screen, wl-1 on the kept inputs, judged by 2026-12-20-learn5-wl-promotion-rule), with the filings inputs
joined per input. It runs only when at least two of the seven quality and value inputs reach 30% of the champion's
selection-span rows; the run itself checks this before any fit and stops with only the coverage table when not met.
Not run this round: coverage does not exist yet (the fix is not deployed, and the SEC pause holds until 08:03Z).

Also helped: drivers-live.ts judges the SEC readings "once 1,000 companies are covered"; that now comes days earlier.

## Item 3: estimate revisions

- SEC: filings carry no analyst estimates.
- Finnhub (free key): /calendar/earnings gives only the current consensus (no history), the estimates endpoints are
  not in the free tier, and its terms bar sharing data or derived results without written approval;
  src/lib/outside/finnhub-earnings.ts is marked DO NOT WIRE for this public site. Not used.
- Alpha Vantage: EARNINGS_ESTIMATES carries revision history, but at one request a company against the owner's 25 a
  day it cannot cover the universe (owner decision: a paid key).
- What the site already reads: the Catalysts step's Alpha Vantage EARNINGS_CALENDAR (one request, at most once every
  20 hours), which carries every company's current consensus EPS estimate for its next report, but kept only the newest
  copy in kv catalysts-calendar.

Started storing: migration **0346_eps_estimates.sql** (additive: one new table, revoked from public). Each calendar read
now writes, for every US-dollar row, the estimate when it is new or differs from the last one kept for that company and
fiscal quarter (keepEstimates in catalysts.server.ts; no extra request, a failed write never stops the step). A
revision is a new row, never an overwrite. The collector note says how many were kept. A data-status row
("eps-estimates") watches it (72 hours). History starts on the first read after the deploy; nothing earlier exists.

## Item 4: the bets mark-fill study (described only)

Registered: **2026-12-21-learn7-bets-mark-fill-study**, with its forward trigger fixed in the entry. Code:
src/lib/bets-mark-fill.ts (pure), src/lib/bets-mark-fill.server.ts, read once through `GET /api/jobs?bets=mark-fill`
(store reads only; no exchange asked; no write; no order).

- Data: the stored quotes in bet_ticks (every 10 minutes since 2026-12-06, with Kalshi's sizes at the best price), the
  public tapes in bet_trades (the tracked markets only: a market without a tape cannot tell a fill and is left out),
  bet_results.
- Rule: at each tick with a 2 to 10 cent spread, a yes bid at the midpoint rounded down and a yes offer at the midpoint
  rounded up, both strictly inside the spread; each lives until the next tick, at most 30 minutes; filled by the first
  later taker trade at or through it (strict reading: through it); held to settlement after the maker fee (Kalshi at
  the designated-series rate on every fill, Polymarket none). By exchange x price band of the side bought: settled
  fills, markets, mean in cents with a market-clustered t, the strict reading, early and late halves, the edge before
  the fee, and what a taker at the same tick would have made on the same fills (the adverse-selection control).
- Trigger (fixed): a band with at least 60 settled fills in 15 markets, a mean above 0 after the maker fee and both
  halves above 0 gets a forward test of quotes at the mark registered (a new entry; quotes only, no orders).
- **Not read this round**: the route is new and needs the deploy. The registered paper market-making test
  (2026-12-06-paper-market-making, quotes at the best bid and ask) is not changed.

## Item 1: wording

Done (nfl-desk.tsx is free): the NFL model's standing line now starts "Tested: did not pass." (its history test, part
A, did not pass), not "Being tested.".

For the integrator (desk.tsx is changed by tabs21 this round, so not edited here; line numbers on main 5181bd77, after tabs21):

| desk.tsx | Now | Should read | Why |
|---|---|---|---|
| 3149, Bitcoin card badge | `<Badge tone="scored">Range scored</Badge>` | `<Badge tone="none">Range scored; direction untested</Badge>` | the 80% range is scored, the "Closes above its open" chance has only a running forward record (2026-12-12-m5-btc15-forward); green should not stand over it |
| 3158, the same card | `Closes above its open: N%` | `Closes above its open: N% (untested: record 2026-12-12-m5-btc15-forward running)` | cite its record |
| 1669, 1689, 1698, 1699 (titles and their PartLoading names) | "Coins / Futures / Currencies / Commodities most likely to move big" | "Coins / Futures / Currencies / Commodities ranked for a big move (the test did not pass)" | 2026-12-08-explosive4-assets-history did not pass; learn6 already says this on What to buy's coins section |
| 1708 | "Coins, futures and currencies: most likely to move big" | "Coins, futures and currencies ranked for a big move (the test did not pass)" | same |
| 1666 | "Likely laggards (a sell-side warning, tested, not yet proven live)" | "Likely laggards (a sell-side warning: led its history test but did not pass it; live record running)" | laggard.ts WORDING after learn6 (2026-12-19-learn2-wl-trade-less-history did not pass) |
| 3233, Today's "Next games" badge | `<Badge tone="scored">Picks scored</Badge>` | `<Badge tone="none">Described only</Badge>` | no register id stands behind the game picks shown there |
| 7058, NFL players heading | "Likely best back, receiver and tight end in each game" | "Best back, receiver and tight end in each game, by a described-only projection" | no register id; the fold already says a pick is right about half the time |
| 7131, "Top picks" with tone "act" | `headline: "Top picks", tone: "act"` | `headline: "Likeliest names (described only)", tone: "none"` | "act" draws it as a call; nothing registered backs it |

I chose rewording over new forward records for the NFL picks: a forward record adds a test and words and takes a
season to read; the honest words cost nothing. page-views.ts line 83's hint ("Likely best back ...") and site-map.ts's
"Picks scored" (line 95) follow the same words when the integrator edits desk.tsx.

## Checks

- Touched tests, each file normally and under scripts/clock-ahead.mjs (exit 0, 0 failed): src/lib/filings/
  reader.server.test.ts (8, two new), filings.test.ts, sec-helper-guard.test.ts, src/lib/learn/fund-join.test.ts (3),
  src/lib/bets-mark-fill.test.ts (6, one against PGlite), src/lib/eps-estimates.test.ts (3, PGlite), feeds4.server.test.ts,
  data-status/registry.test.ts, test-ledger.test.ts, test-list.test.ts, scripts/learn7-suite.test.mjs, and every src test
  that imports catalysts.server, data-status/registry, filings/reader or bets-strategy (list in the hand-back).
- scripts/migration-safety.mjs: 0 refused.
- A2 smoke (LEARN_SMOKE=1 LEARN_CHALLENGER=a2) before and after the join change: identical output.
- CI on builder/learn7: run 50717064467 (typecheck, full tests, clock-ahead, build): success.

## For the integrator

- Migration 0346_eps_estimates.sql (additive; renumber if another builder takes 0346), applied in the DB write window
  before or with the deploy. Without it keepEstimates fails quietly and the note says "EPS estimates not kept".
- After the deploy: the next filings-features run after 2026-12-21T08:03Z should say "facts: ... (lists read first for
  N companies)" and "XBRL companies ~35". `/api/jobs?filings=status` companies.facts_ok should rise by ~1,500 a day.
- Read the mark-fill study once, after the deploy: `curl -H "Authorization: Bearer $(cat ~/.config/pulse-desk/cron-secret)"
  "https://pulse-desk-kappa-two.vercel.app/api/jobs?bets=mark-fill"` and keep the answer as research/learn7/mark-fill.json
  (the next learn round copies it into the ledger line and checks the trigger).
- The challenger's run (a learn6-run.yml-style workflow on builder/learn7-run) is for the next learn round, once
  `filings=export` coverage passes; nothing to run now.
- desk.tsx wording: the table above.

## Register

- 2026-12-21-learn7-quality-value-challenger: registered, not yet run (waits for coverage).
- 2026-12-21-learn7-bets-mark-fill-study: registered, descriptive; not yet read (needs the deploy).

## Skipped as low value

- Forward records for the NFL players' picks and Today's game picks: rewording says the same truth with no new test.
- A coverage page for the filings reader: the data-status row and `filings=status` already show it.
- Alpha Vantage EARNINGS_ESTIMATES for a handful of stocks a day: a revision history for 25 stocks is too few to test.

## Changelog lines (for the integrator)

- data: The company-filings reader now fetches each company's reported figures (quality and value: F-score, gross
  profitability, accruals, asset growth, debt, interest cover, share issuance) before reading its documents, so those
  figures reach every listed company in days instead of weeks (110 of 5,488 companies had them). You can expect the
  stock model's quality and value challenger, registered today, to be tried as soon as they cover 30% of stock-dates.
- data: Analysts' EPS estimates are now kept every day they change, from the earnings calendar the site already
  reads, so estimate revisions can be tested later. Nothing earlier than today exists anywhere the site may use.
- model: Registered before any data: whether a resting price at the middle of the spread, paying no spread and only the
  maker fee, would have filled on the stored trade tapes and still lost (described only, no orders). You can see
  whether the bets' whole loss, the cost of buying at the ask, could be avoided at all, before any new bet test.
- fix: NFL: the game model's line says "Tested: did not pass." instead of "Being tested.", because its history test
  did not pass. You can trust the NFL page does not call a failed model a test in progress.
