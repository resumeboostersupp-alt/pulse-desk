# weak1: the weakness track, round 1 of 15 (2026-12-23)

Owner, 2026-12-23: "Can we audit every weakness you just mentioned 10 times and upgrade this each time" (now 15 rounds).
Base: refs/remotes/origin/main at 0da31b80 (ownerdec1-a). Builders alongside: tabs34, audit14 (their files untouched;
the grok.com request is left to tabs34).

Every weakness got an audit line and an upgrade or an honest "nothing meaningful left". Value order used: W1 (no one can
check the live site from here, so every other upgrade is unverified by eye) > W5 (red CI runs e-mail the owner) > W2/W3
(an edge or a better chance) > W4 > W6.

## W1 Visibility

**Audited.** The latest live check (run 51266373644, build d4aa0d11, 261 pages x 2 widths = 522 loads, plus the
service-worker variant's 4 loads) records every outside request and socket per load. Every load of every page opens the
same four outside connections and nothing else:

| Outside host | What | Loads (of 522) | From |
|---|---|---|---|
| grok.com | `<script src=https://grok.com/grok-app-builder/extensions.js>` (app-builder plugin) | 522 | every page (tabs34 is removing it) |
| ws.kraken.com | socket, coins Coinbase does not list | 522 | stream client (src/lib/stream-client.ts) |
| ws-feed.exchange.coinbase.com | socket, coins | 522 | stream client |
| streamer.finance.yahoo.com | socket, stocks, funds, futures, FX | 522 | stream client |
| *.dourolabs.app (Pyth) | socket | 0 | stream client; its price host has refused the server since 12-14, so no socket opens |
| va.vercel-scripts.com | analytics script | 0 on the deployed site (served from the site itself); 1 per load on a dev build | @vercel/analytics |

So the per-tab list is the same for every tab (Today, every sub-tab, every market page, Kalshi/Polymarket/Politics/Best
bets): grok.com + the three sockets. No page asks Kalshi, Polymarket or any data source from the browser on the deployed
site: those reads are server functions. (On a LOCAL dev build the bet tabs' server functions run on this Mac, which is
why bet tabs are never opened on a dev server.) No outside image, font or frame was requested by any load.

**Upgrades.**

1. **The quiet view, page half** (src/lib/quiet-view.ts, src/lib/stream-client.ts). `?quiet=1` makes
   `sharedStreamClient()` return null before any socket can be made; every caller already treats null as "no stream" and
   draws the site's own server reads (the price board and snapshot polls). Kept for the session in sessionStorage and a
   session cookie; `?quiet=0` ends it.
   Before: 3 outside sockets on every load. After (src/lib/weak1/quiet-stream.test.ts, a browser-like global): `?quiet=1`
   gives no client and 0 sockets opened; an ordinary page still gets its client.
2. **The quiet view, browser half** (server/middleware/family-gate.ts). A quiet request (address or cookie) gets an
   ENFORCED Content-Security-Policy appended (default/connect/script/img/font/worker/style 'self' only, frame-src 'none'),
   `cache-control: private, no-store`, and the session cookie. Any request to another host is refused inside the browser,
   so a missed code path cannot leak. The route's own policy still applies (browsers enforce every policy sent).
   Before/after, a local headless render (dev server with outbound refused, the document answered with the policy):
   plain Today = grok.com + va.vercel-scripts.com asked; quiet + policy = **0 outside requests, 0 sockets**, the same text
   length drawn (1,890 / 785 characters), no page error; the grok.com script is refused in the browser (console line).
   The dev server does not run the Nitro middleware, so the header itself is proven by the unit test only: **check it on
   the deployed site with** `curl -sI "https://pulse-desk-kappa-two.vercel.app/?quiet=1" | grep -i -E "content-security|set-cookie|cache-control"`.
3. **The quiet-view note and analytics** (src/components/quiet-note.tsx, src/routes/__root.tsx). One line, bottom right
   (above the phone bar): "Quiet view: no live streams; prices are the site's own reads. End". Page-view analytics are not
   loaded at all in the quiet view (the desk's own checks are not visitors). Screenshot before/after the phone fix:
   the note no longer covers the bottom bar (weak1-data/probe, not committed).
4. **Key-page screenshots in the live check** (scripts/key-shots.mjs, scripts/key-shots-lib.mjs, live-check.yml, its own
   commit). After "Load every page", one load at a time: CCL 1D and 5D (the chart's span buttons pressed), Today, a Kalshi
   bet panel (first row's drawer opened), Site status, the Track record scorecard (scrolled to "How good are our
   predictions?"), the Screener, at 1440 and 375 px; outside requests refused and sockets held as the live check does.
   Saved to the run's `live-check` artifact under `key-shots/` with key-shots.json and a job-summary table. Never changes
   the verdict (continue-on-error, ::warning:: only). Before: 6 photos per run (Today, a stock, Bets). After: 18 more.
5. **The quiet view checked on every deploy** (same step): two quiet loads (Today, CCL 1D) at both widths must ask no
   outside host, open no socket, carry the site-only policy and draw the note; a dirty one is a `::warning::` line.

**How the integrator gets the screenshots.**

```
id=$(gh run list -R resumeboostersupp-alt/pulse-desk -w live-check.yml -s completed -L 1 --json databaseId -q '.[0].databaseId')
gh run download "$id" -R resumeboostersupp-alt/pulse-desk -n live-check -D ~/.config/pulse-desk/live-check-$id
ls ~/.config/pulse-desk/live-check-$id/key-shots/    # ccl-1d@wide.png … quiet-today@phone.png, key-shots.json, key-shots.md
```

**How to use the quiet view from this Mac.** Open `https://pulse-desk-kappa-two.vercel.app/?quiet=1` (any page with
`&quiet=1`). Only after the deploy is verified by the curl above (the header must show `connect-src 'self'`): before
that, the page would still open the Kraken socket. Links inside the site keep it (session store + cookie); `?quiet=0`
or closing the browser ends it. Prices then come from the site's own board and polls (a few seconds to a minute old, as
the "polled" figures already are), with no live tick.

**Left.** The quiet view hides live ticks by design (the server polls fill prices). The CSP header is unproven on the
deployed build until the curl above is run. grok.com stays on ordinary pages until tabs34's change ships.

## W2 No edges

**Audited.** Re-read the register (477 entries) for ideas whose loss came from cost or latency rather than signal:
- bets14 stance trade (K24): net -4.68c, gross -0.83c, cost 3.85c, entry delay p50 6.5 h (mostly daily marks). Gross is
  already below zero, so cost is not the whole story, but the entry delay is untested.
- 2026-12-06-h9-maker-taker-split, 2026-12-06-paper-market-making, 2026-12-08-kalshi-dear-maker-tapes-forward: the
  maker records exist; a maker version of the stance trade needs fills from the tape (bet_trades), next round.
- 2026-12-02-levels-wait-or-now / levels-fill-odds: resting-order fills, already the maker form; not a cost loss.
- Stock signals (sig-02/03/14, published-signals): lost before costs on t; not cost-limited.

**Upgrades.**

6. **Registered first** (commit "weak1 registration", before the scorer existed): `2026-12-23-weak1-stance-fast-entry-history`
   and `-forward`, family weak1-2026-12-23. Only bets14's entry changes: the first two-sided bet_ticks quote within 60
   minutes of T (no snap or mark enters); exit tick or daily mark 24-48 h later, else settlement; bet_snaps are not used
   (kept 30 h only, so a later scorer would see a different set). Same fees, cells, clustering, halves, placebo, bar and
   whole-register BH. **Expected answer, written first: TOO FEW TO TELL or NO EDGE AFTER COSTS.** The history overlaps
   bets14's read result, so a history pass names no side until the forward record (units from 2026-12-24, judged
   2027-06-30) passes too.
7. **The scorer** (src/lib/weak1/fast-entry.ts, fast-entry.server.ts; mode of /api/bets14, cron secret, window only, not
   scheduled). Scored once into kv `weak1-fast-entry-history` (written once, never rewritten); the forward part refuses
   before 2027-06-30. PGlite test end to end: dry run writes nothing and prints counts only; history kept and not re-scored.

**Results.** Not read: scoring runs on the deployed server (dry-run routes below). No outcome of this rule has been
computed by this builder.

**Left.** A results file + ledger wiring once scored (the bets14 pattern: scripts/bets14-results.mjs's BH over the
whole register); the maker variant.

## W3 Our bet chance worse than the price

**Audited** from the models8 live scorecard read (2026-12-23T04:38Z, src/lib/models8-results.ts; first-day rows,
graded): Brier of the site's chance against the exchange price, and the reliability term from the five bands
(REL = sum n(said - happened)^2 / N):

| Group | n | Our Brier | Price Brier | Gap (t) | Our REL | Read |
|---|---|---|---|---|---|---|
| All | 3,602 | 0.1889 | 0.1781 | +0.0108 (3.0) | 0.0012 (price 0.0018) | worse; better calibrated than the price |
| Props | 2,694 | 0.2108 | 0.2046 | +0.0062 (2.1) | 0.0021 | at most a third is calibration |
| Weather | 868 | 0.1250 | 0.1007 | +0.0243 (4.2) | 0.0021 | ~9% calibration; already switched to the price (ownerdec1) |
| Climate | 30 | 0.1189 | 0.0640 | +0.0548 (3.8) | 0.0091 | 2 days only |
| Economy | 10 | 0.0412 | 0.0944 | -0.0532 (-0.6) | — | too few |

**Finding.** The gap is resolution, not calibration: our chance is about as well calibrated as the price (overall REL
0.0012 against the price's 0.0018) but separates what happens from what does not less well. That is "the market knows
more", and it matches models8's held-out read: recalibrating our chance (a calibration fix) gained nothing (t 0.37),
while shrinking toward the price gained 0.009 Brier (t 1.96, failed only the whole-register correction). A data fault
(stale inputs) is not ruled out: that needs a per-row read of input age against the price's age, next round, in the
window. No new challenger is registered this round: the only one the evidence points at (shrink to the price) is
models8's, already registered and scored; a re-test with a new weight would be the same question with new knobs.

**Upgrade.** 8. The decomposition above (no code; a decision aid). Owner question 1 below.

## W4 Data coverage shrinking

**Audited** (repo readers, the 12-23 03:38Z health read's per-host counts, public docs/pricing pages of replacement
providers; no refused host was asked by this builder; see the rule note under "Not verified"):

| Source | Fed | Now | Stored substitute | Free official API (terms) | Paid licensed |
|---|---|---|---|---|---|
| api.nasdaq.com (gated 12-08) | options explorer/unusual calls, analyst forecasts and targets, earnings-beat grade; earlier listing, insider trades, calendar | listing, company figures, insider trades (SEC Form 4), IPOs, earnings dates, big calls already replaced; options explorer, forecasts, targets frozen | insider_trades (Form 4), sec_filings, eps_estimates (Alpha Vantage), listing tables, Alpaca option chain already read | Alpha Vantage EARNINGS_ESTIMATES / INSIDER_TRANSACTIONS (not premium; 25/day; terms say personal non-commercial unless agreed) | options: Alpaca Algo Trader Plus $99/mo; Massive options $29-199/mo (individual non-commercial; display needs business plan). Estimates/targets: Finnhub (paid-only targets; $50/mo/market upward, pages conflict) |
| EIA (api.eia.gov 68/68 refused 12-22; www.eia.gov 49/59; ir.eia.gov/wpsr 403 12-21) | weekly crude/gasoline/distillate stocks, Cushing, refinery use; retail fuel; EIA-930 | weekly stocks stale since 12-18; retail fuel, WTI/Brent/Henry Hub from FRED | kv macro-extra:stocks (2 weeks) | none: the weekly stocks exist only at EIA | none worth listing |
| Senate eFD (refused the server 12-15 13:30Z; held) | Politicians tab, Senate section | paused, rows to 12-15 | senate_trades to 12-15 | none official; Alpha Vantage CONGRESS_TRADES (source and Senate coverage unstated) | Quiver: $30/$75 non-commercial, commercial ~$250 |
| DOL (oui.doleta.gov 3/3 refused 12-22) | jobless claims card | stale from week of 11-21 | FRED ICSA + ALFRED vintages (already read) | FRED (owner key) — see owner question 3 | none needed |
| Pyth (price host refused since 12-14) | 2nd live stream behind Yahoo; spot metals | stock fallback lost; metals from Gold-API | — | Alpaca IEX socket on the held key (display terms unread) | Pyth Plus $20 personal; Premium $119+; Elite $799+; display needs Business (unpriced) |
| Kraken (this Mac only, since 12-13) | browsers' coin sockets | nothing lost on the site (api.kraken.com 432 ok/day); only this Mac's views | Bitstamp, OKX, Crypto.com, KuCoin, Gate.io, CoinGecko already read | — | — |

**Upgrade.** 9. The table (a decision aid; the quiet view is the Kraken fix for this Mac). **Built: none.** Every free
substitute found waits on a terms question (Alpha Vantage non-commercial, FRED's terms, Alpaca display) or is already
built. Two waste findings for the owner: api.eia.gov still gets ~68 refused requests a day (not gated), and
pyth.dourolabs.app gets 598 token requests a day for a price host that refuses every read.

## W5 Process slips

**Audited.** The last 16 red CI runs (gh, 12-21 to 12-23): 11 failed at `npm run typecheck`, 4 at the dependency audit,
1 at a test shard, 1 at the build. A merge committed conflict markers once; bets14's scorer read 0 stances (amendment
48a848fa).

**Upgrades.**

10. **Narrow typecheck before a push** (scripts/narrow-tsc.mjs, scripts/narrow-tsc-lib.mjs, scripts/hooks/pre-push): the
    changed .ts/.tsx files against refs/remotes/origin/main, tests included, with a throwaway tsconfig extending the
    project's; waits for any other typecheck; under nice. Proven: on this branch 13 files, exit 0 in 62 s (a changed file route brings in the generated route tree, without which a correct route reads as an error: found on this branch's /api/bets14 change); without a route, 7 files in 4 s; with a planted
    `const bad: number = "x"` in a test file, exit 2 naming the line. The hook is opt-in per worktree (no git config is
    written for you).
11. **No committed conflict markers** (scripts/conflict-markers.test.mjs, in `npm test`): git grep for opening markers,
    then each hit read whole for a full hunk (a markdown `=======` rule is not one). Today: 0 files.
12. **No registered test decided on zero rows** (src/lib/weak1/zero-rows.test.ts): every ledger entry whose file gives a
    pass or fail is read; if its counts (n, rows, graded, trades, nX, xCount, xRows …) are all 0, it fails. Today: 154
    decided entries, 125 with counts, 0 all-zero. A planted all-zero export is caught (unit test). The brief's fuller form
    (each scorer's dry run on a fixture shaped like stored data) needs a common scorer interface the 50-odd scorers do
    not have; the outcome form above catches the same failure after the fact.

**Left.** 29 decided entries carry no count field and so are not covered: 2026-11-30-published-signals,
2026-11-30-fund-entry-exit, 2026-11-30-pullback-corrected, 2026-12-01-short-horizon-signals, 2026-12-01-bet-trend-attention,
2026-12-01-derisking-matched-risk, 2026-12-01-lowvar-alpha, 2026-12-01-ten-month-fresh-markets,
2026-12-02-levels-wait-or-now, 2026-12-02-xasset-swing-within-v2, 2026-12-02-model-stock-portfolio, 2026-12-02-rule-sweep,
2026-12-07-drivers-readings-history, 2026-12-07-sources-worldbank-fx, 2026-12-07-sources-owid-commodities,
2026-12-12-shortage-tightness-history, 2026-12-07-squeeze-rebuilt-history, 2026-12-07-drivers-weighted-history,
2026-12-08-sig-03-coin-xs-momentum, 2026-12-08-sig-17-fx-carry, 2026-12-08-m4-direction-once-history,
2026-12-20-learn5-best-buy-formula, 2026-12-21-learn8-formula-fair-ties, 2026-12-20-learn3-laggard-where,
2026-12-20-learn3-asset-trend, 2026-12-14-bb-squeeze-expansion-history, 2026-12-08-revgrowth-a-keeps-growing-history,
2026-12-08-revgrowth-c-next-quarter-range-history, 2026-12-08-revgrowth-d-year-ahead-history.
The 4 dependency-audit reds are not addressed (a new advisory turns every branch red at once; that is cicd's lane).

## W6 Diminishing returns (reach of this round's upgrades)

| Upgrade | Reach |
|---|---|
| Quiet view | 0 visitors unless asked; this Mac can view all 261 pages; removes 3 sockets + 1 script per quiet load |
| Key shots | 18 new photos per deploy, 4 quiet checks (2 pages x 2 widths) |
| Narrow tsc | targets the cause of 11 of the last 16 red CI runs; effect only if builders run it |
| Conflict-marker test | every CI run; 4,454 tracked files |
| Zero-rows test | 125 of 154 decided registered tests guarded |
| W2 registration | 2 entries; changes no page until scored |
| W3, W4 tables | decision aids; change no figure |

Honest read: W1 and W5 had real, measurable gaps and got the round's working upgrades; W2 gets one properly specified
question, W3 and W4 this round are diagnosis plus owner questions (the meaningful next step in each needs an owner
decision or a window read).

## Dry-run routes (integrator, after deploy, inside the window :00-:09 / :30-:39)

1. `curl -sI "https://pulse-desk-kappa-two.vercel.app/?quiet=1" | grep -i -E "content-security|set-cookie|cache-control"`
   Expect two content-security-policy lines, one ending `form-action 'self'` with `connect-src 'self';`, a
   `set-cookie: pd_quiet=1; Path=/; SameSite=Lax` (with `; Secure` when the server sees https), and `cache-control: private, no-store`. Any time (not a DB read).
2. `curl -sS -H "Authorization: Bearer $(cat ~/.config/pulse-desk/cron-secret)" "https://pulse-desk-kappa-two.vercel.app/api/bets14?mode=fast-entry&dry=1"`
   Expect `ok: true, dry: true, answer: null` and a note "dry run: history not scored; N yes/no stances, M units
   (kalshi a, polymarket b) on E events; k units (kalshi j) have a two-sided tick within 60 minutes of T". bets14's dry
   run had 7,320 stances and 4,013 units; if j is under ~120 the verdict will be too few to tell. Nothing written.
3. The one write (integrator's): the same without `&dry=1`, once, in the window. Returns the kept answer; save it with
   `| jq '.answer' > ~/.config/pulse-desk/research/weak1-fast-entry-history.json` for the results file next round.

## Owner questions

1. Props: our chance is worse than the price by 0.006 Brier (t 2.1, 2,694 rows) and the gap is resolution, not
   calibration. Switch Props' "Our pick" to the price as Weather was (ownerdec1), keeping our chance as context? Yes/no.
2. Gate api.eia.gov in src/lib/ingest/refused-hosts.ts (68 of 68 refused on 12-22; the weekly stock cards then say
   stale)? And Pyth: renew, upgrade or drop (598 token requests a day for a price host that refuses every read)?
3. FRED's API terms (read by the research helper, see "Not verified") restrict some application types; the site already
   uses FRED widely. Have the terms read before relying on FRED for the jobless-claims fallback.
4. Paid replacements (any spend is yours): options chains (Alpaca $99/mo or Massive business plan), analyst targets
   (Finnhub paid), Senate trades (Quiver commercial ~$250). No sign-up or key was made.

## Not verified

- The quiet policy header on the deployed build (dev server has no Nitro middleware); proven by unit test and by a
  headless render with the header added to the document answer.
- The live-check screenshot step has never run (it runs after this merges and deploys); the Kalshi drawer selector and
  the span buttons are the live check's own selectors, untested on CI.
- W2: no outcome read. W3: input staleness not read. W4: replacement prices are from the providers' public pages; the
  Finnhub, Massive and Quiver figures conflict between their own pages.
- **Rule note:** the W4 research helper fetched one docs page on fred.stlouisfed.org (FRED's API terms), a host on the
  gated list. One page, no API probe, not repeated; reported here so the integrator knows.

## Skipped as low value

- Removing the grok.com script: tabs34's item 0.
- A quiet view that keeps live ticks via a server relay: adds a socket server; the polls already fill prices.
- A per-tab outside-host table on a page: every tab has the same four hosts; one table here is enough.
- Gating EIA without the owner: a refusal list change is an owner decision.

## Ranked next round

- **W1:** 1 read the first key-shots run and fix any selector that missed; 2 curl-verify the quiet header and use the
  quiet view to walk the bet tabs from this Mac; 3 a quiet-load for every tab in the live check (cheap: one width).
- **W2:** 1 write the fast-entry results file and ledger wiring after the dry run and the one write; 2 register the maker
  variant from bet_trades fills (a paper resting order at the stance side's bid); 3 nothing else qualifies yet.
- **W3:** 1 a window read of input age against price age per group (stale-input faults); 2 the owner's answer on Props;
  3 Climate's 30 rows after more days.
- **W4:** 1 after the owner's terms answer, Alpha Vantage EARNINGS_ESTIMATES into earnings-outlook; 2 the options explorer
  from the Alpaca chain the site already reads (after display terms); 3 the EIA/Pyth waste once decided.
- **W5:** 1 give the 29 count-less results files a count field; 2 a dry-run fixture harness for the scorers that have a
  dry mode (bets14, weak1); 3 see whether builders use the narrow tsc (count typecheck reds next round).
- **W6:** re-measure: red CI runs at typecheck per day, key-shot misses, quiet-view warnings.

## Changelog lines

- feature: Add ?quiet=1 to any page address and that browser session opens no connection to any other site (no live streams, no outside scripts): prices come from the site's own reads, so the desk can be viewed from a network an exchange refuses.
- ops: Every deploy's live check now photographs CCL at 1 day and 5 days, Today, a Kalshi bet panel, Site status, the Track record scorecard and the Screener at desktop and phone width, and checks the quiet view opens nothing outside, so you can see each deploy without opening the site.
- ops: Three new guards stop the commonest broken builds: a quick type check of only the changed files before a push, a test that no file carries merge-conflict markers, and a test that no registered test was decided on zero rows.
- model: A new registered test asks whether the bet-story stance trade pays when entered within an hour instead of the next day, written down before its scorer existed, with its forward record from 2026-12-24.
