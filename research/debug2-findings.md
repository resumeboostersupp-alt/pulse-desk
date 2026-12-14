# debug2: what is broken after batch 3 (phase 1, read-only, 2026-12-13, rebuilt after the first run died)

Owner, 2026-12-13: "lets continue debugging everything and upgrading our UI/UX". Scope: BROKEN things only
(errors, crashes, failed requests, dead or wrong-way features). dataaudit2 owns wrong numbers, formulas and feed
display; uiux7 look and layout; plainread wording. Round 1 (research/debugall-findings.md) items are not re-reported;
each was re-checked live below.

## What was read

- Live build 0d1c1cf (`/api/version`), Sunday 2026-12-13 18:35 to 19:10 ET, markets closed, in one tab of the
  built-in pane opened for this run. All 45 menu entries in their default view at 1280 px, and again in "Everything"
  (`&v=all`) at 375 px, each in a same-origin frame read 10 to 15 s after load (the slow ones again alone at 8 and
  30 s); market pages for a stock (AAPL), fund (SPY), coin (BTC-USD), future (CL=F), currency (EURUSD=X), index
  (^GSPC); one Kalshi question card opened in place. Page text searched for NaN / undefined / Invalid Date / Infinity
  / [object Object] / "Something went wrong" / a "Loading…" left over / a four-digit cent figure / "is paired".
  Console errors and the pane's network log (404 requests) were read: no console error, no 4xx/5xx.
- `/api/health?detail=1`, `/api/sources`, `/api/feeds`, `/api/snapshot`, the short addresses `/s/…`.
- `gh run list` and `gh run view` for the Macro snapshot workflow and CI on c6b3fae and later.

## Broken for everyone

| # | Where | Steps | Evidence | Cause (file:line) | Stage |
|---|---|---|---|---|---|
| A1 | Politics bets › "On both exchanges" (the page's lead) and its lead sentence | open /?tab=politics | Round-1 A5 is half fixed: pairs now show, but the two that lead the page are false pairs. Kalshi "2028 U.S. Presidential Election winner?" is paired with Polymarket "Who will announce Presidential run before 2028?" (J.B. Pritzker 3% against 95%, gap −92 pts) and Kalshi "Who will run for the Democratic presidential nomination in 2028?" with Polymarket "Presidential Election Winner 2028" (Ro Khanna 93% against 1%). The page's top sentence repeats it: "Kalshi 92%, Polymarket <1%". | `src/lib/odds.ts` `matchFields`: pairs ranked by most shared names only, so a big field (election winner) grabs the neighbouring question; no check that the shared names are priced alike. | debug2-a (fixed in WIP 4eef98c: closest titles first, and a pair whose median gap over names priced 5%+ exceeds 15 points is no pair) |
| A2 | What to buy and bet on › "Best bets right now" (every row of a kept set) and the Today card's top three | open /?tab=buy or /?tab=today | "Kalshi: Yes at 2513788.6¢ + 0.0¢ fee = 2513788.6¢" (8 rows on /?tab=buy); Today: "Sarah Huckabee Sanders · Yes on Kalshi 2513788.6¢ after the fee". A kept set's whole outlay in dollars ($25,137.89) is drawn as one contract's price in cents. | `src/lib/best-bets.ts:601` builds the set's leg with `price: l.outlay` (dollars); `src/components/best-bets.tsx:35` (LegLine) and `:277` (BestBetsToday) print `cents(leg.cost)`. | debug2-a (list fixed in WIP 2889171; Today card still open) |

## Broken for some / standing

| # | Where | Evidence | Cause | Owner / stage |
|---|---|---|---|---|
| B1 | Health amber "macro-snapshot-age" (5 days) | `gh run list --workflow macro.yml`: the runs of 12-10, 12-11 and 12-12 failed in 3 to 4 s with "The job was not started because recent account payments have failed or your spending limit needs to be increased" (round-1 A1, the GitHub billing stop). The last good run was 12-08 23:44 UTC. Billing is working again (CI on c6b3fae and 0d1c1cf ran green today), but the job is weekday-only (`cron: "40 12 * * 1-5"`), so nothing has run on the weekend. | not code: the job itself is fine | Integrator: `gh workflow run macro.yml` once (it commits the refreshed copy to main, which redeploys); otherwise it clears itself Mon 12-14 12:40 UTC. |
| B2 | Health: three new checks "with no stored result yet" | Now all three have stored results and are green: saved-under-10-age 4 h (limit 30), saved-explosive-age 4 h (limit 30), data-status-age 0.1 h (limit 3). Their writers run. | – | nothing to do |
| B3 | Kalshi › "Every open question", Most traded | The list's first row was "Boston vs Brooklyn (Dec 13) · Closes in 2 days · stored price 23:02 UTC"; opening it in place said "This question has closed … The exchange no longer lists this question as trading". The game started 23:00 UTC, so this is most likely Kalshi halting the market in play, and the next list read drops it (`src/lib/bets.ts:216` keeps only active markets). Not reproducible from here (Kalshi is refused from this machine). | `src/lib/bets.server.ts:232-265` | not fixed: reported only |
| B4 | Politics: "2028 Republican presidential nominee" pair | Robert F. Kennedy Jr. <1% on Kalshi against 49% on Polymarket inside an otherwise matching pair (others within 2 pts). Either a different outcome under the same name on Polymarket or a stale row. | name pairing or stored price | dataaudit2 (wrong number) |
| B5 | Best bets record | `src/lib/best-bets-record.ts:97` writes `quoted: r.leg.price` for kept-set rows too, i.e. the set's dollars (e.g. 25137.9) in the estimates table's price column. Set rows are not gradable (`set:` subjects), so no grade is wrong; the stored column is. | as A2 | dataaudit2 (stored figure) |
| B6 | Search palette (Ctrl K): currency pairs | Round-1 B3 is NOT fixed live although the changelog says it is: "eur/usd" and "EURUSD=X" still answer "Nothing matches" ("eurusd" and "EUR" work). The round-1 fix scored the palette's entries, but a currency entry only exists when the site's search returns it, and the search (`searchEverything`) knew the pair only as "EURUSD" and "EUR". | `src/lib/listed-directory.ts:161-163` | debug2-b |
| B7 | Search palette: "bitcoin" | Lists ARKB, BCH, BITB, BITO before Bitcoin itself: every entry carrying the word scores the same, and ties keep board order. | `src/lib/palette.ts` `scoreEntry` | debug2-c |

## Degraded / contradictions

| # | Where | Evidence | Owner |
|---|---|---|---|
| C1 | Two partial-field rules on bet cards | `bet-value.ts:563` FIELD_WHOLE 0.85 (fieldCoverage) and `:592` PARTIAL_FIELD_BELOW 0.5 (partialField inside marketPick). marketPick's only caller (`bet-value.ts:762`) already refuses anything under 85%, so the 50% rule never decides anything live; two thresholds for one idea. | dataaudit2 (rule); cleanup only |
| C2 | Database health amber | `bets` read end to end 2,582 times a day (~83k rows each), `bet_results` 870; kv families `revgrowth-evidence` (994 keys) and `exchange-requests` (102) grow with no keep rule; database +29% a day since 12-08. | datafound / db |
| C3 | Sources 503 | Wikipedia refused 5 days, OECD silent 5 days, CoinDesk reader self-stopped, three Nasdaq stores 5 to 6 days old: round-1 B5, standing holds. | owner holds |

## Checked and found right

- No console error, no 4xx/5xx, no error boundary, no NaN / undefined / Invalid Date / Infinity / [object Object]
  on any of the 45 pages in either view; nothing wider than 375 px in "Everything" at 375 px; every page under 8 s
  when loaded alone (Explosive "Everything" settles within 5 s, 346k characters).
- New blocks present and filled: Where prices are heading (Record), Model leaderboard (Record, "Live skill: none yet"
  by design), Data status (Sources), Who has moved with each commodity (Commodities), Most likely to explode next /
  Just happened / What moves stocks most (Explosive). Potential shortages' forward record says "No day has been
  written yet": correct, it starts 2026-12-14 after 22:00 UTC (`shortages.server.ts:49`).
- Round 1: A2/A3 CI fixed (timeout 45 min; CI green on c6b3fae 17 m and 0d1c1cf 23 m); A5 half fixed (see A1);
  B1 /s/^GSPC now one redirect, not a loop; B2 /s/CL=F → k=futures, /s/EURUSD=X → k=fx; B3 (palette currency pairs) is
  NOT fixed live: see B6.
- AREC reads $1.18, last trade Dec 11 on both Explosive and Under $10; no duplicate cards found on Explosive.
- CI: failures on e377452 and earlier (politeFetch timeout test, quota lines, edge table) predate c6b3fae; c6b3fae
  and 0d1c1cf are green.

## Not checked (say so)

- Two changelog entries contradicting each other: the 2026-12-13 entries were skimmed, not compared line by line.
- Market sentiment inside an open bet card: the one card opened (a finished game) had none to show.
- Anything needing the cron secret: `/api/health/daily`, `/api/jobs?lane=…` (integrator).

## Stages

- debug2-a (broken for everyone): A1 (politics pairs) and A2 (kept-set price lines: the list, the Today card and the
  Simple reading that plainread added, which read a set's dollars as "2513788.6¢ a share").
- debug2-b: B6 (currency pairs in the search behind the palette).
- debug2-c: B7 (an exact name leads the palette).
- Not fixed, reported: B3 (likely an in-play halt), B4 and B5 (dataaudit2), C1 to C3 (dataaudit2, datafound, owner).
