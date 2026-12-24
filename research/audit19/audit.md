# audit19: data, formulas and edges (audit track round 8 of 20)

Read 2026-12-24 10:36Z-10:38Z and 11:00Z through the site's read-only routes, inside the database window (deployed build
40808991 = tabs39-a changelog: audit18 is live). The lanes are on since 10:02:45Z (`jobs.mode.at`; lanes-since.txt says
10:02:46Z); jobs-mode was not touched. No model, registered test, pass bar or verdict was changed, and no register entry
was added or amended (nothing here changes what a record writes or how it is scored). No hold was lifted; no outside host
was asked from this Mac; every test ran with scripts/no-real-fetch.mjs loaded.

What the owner can now trust, in one sentence: one Kalshi refusal no longer fails the bets lane and skips the next
exchanges' run, health stops warning about lease takeovers that were a stopped run's stale
leases and names only real ones since the lanes went on, every news and bet media feed is on the lane map, a bets run the lane leaves
at its deadline names the part that hung (and every run keeps each part's seconds), a gated source can no longer raise a
flapping alarm from the trouble that got it gated, sig4's first-grade check shows the sessions coming due, the Economy
board reads its ten series' prices in one Kalshi request instead of ten, and the gaps list's ladder pairs and yearly
rates are costed as the exchange charges them.

Reads (files in the builder's data folder, not committed): `/api/version`,
`/api/collect?only=lanes-check&windows=12&since=2026-12-24T10:02:46Z&takeovers=7`, `/api/health?detail=1` at 10:36Z;
`/api/collect?only=audit1&family=gap`, `/api/health/daily?stored=1` at 10:37Z;
`/api/collect?only=lanes-check&windows=6&since=2026-12-24T10:02:46Z&takeovers=7`, `/api/health?detail=1` at 11:00Z;
`/api/collect?only=lanes-check&windows=4&since=2026-12-24T10:02:46Z&takeovers=7` at 11:30Z.

## Lanes readout since lanes-on (10:02:45Z; windows 10:00Z, 10:30Z and 11:00Z)

- `jobs.sinceOn` (11:00Z): every lane 2 runs, 0 failed, 0 killed, 0 with skips. Lane times 10:00Z / 10:30Z: grade 4.1 /
  2.9 s ok; house 10.6 / 6.5 s ok; feeds 44.4 / 38.9 s degraded (stopped short: commodities on the EIA pause, market
  wide feeds "fsi up to date"); bets 32.2 / 93.4 s degraded (cut short: bets (bet news); stopped short: nfl role news on
  news.google.com's 429 pause); stocks 82.0 / 80.7 s degraded (www.nasdaqtrader.com paused since 06:07Z, Marketstack's
  pace pause, the four api.nasdaq.com holds).
- The 11:00Z window (read 11:30Z): bets 80.5 s, feeds 21.9 s, stocks 80.9 s degraded on the same holds; grade 3.7 s and
  house 8.2 s ok; grade waited 14.4 s on shared hosts. `leases.log` still the one stale data.cdc.gov row.
- The 11:30Z window (read 12:00Z): the bets lane FAILED, 63 s: "failed: bets" on one clause of the exchanges' run's
  note, "bets stored 0 Kalshi (0 pages, partial) and 12080 Polymarket ...; an exchange refused a request" (Kalshi
  refused its first list page at about 11:38Z; the run went on with everything else). `reEnable.ok false`: "the
  back-off rule would still fire: bets 2026-12-24T11:30:00Z (bets)" (upgrade 12). A second stale lease was let go at
  11:38:50Z (raw.githubusercontent.com from the 05:00Z run, lateByS 23,297, `stale: true`). `jobs.sinceOn` at 12:00Z:
  4 runs a lane, 1 failed (bets); undeclared since lanes-on: news sources www.newswire.ca 3, www.bis.org 1,
  www.consumerfinance.gov 1, www.rba.gov.au 1, and the exchanges' run (`bets`) data.alpaca.markets 1 and
  www.whitehouse.gov 1 (upgrades 1 and 13).
- `reEnable.ok true` at the 10:36Z, 11:00Z and 11:30Z reads, false at 12:00Z (above): "no lane window would fail under today's rule ... no new lease takeover (7 on record)".
- Takeovers: host_lease still counts 7 (the 05:09Z Yahoo one and the six stale 05:00Z leases of item 1 of audit18) and 3
  timeouts (Yahoo, unchanged). `leases.log` holds ONE row since lanes-on: 10:08:48Z data.cdc.gov taken by the feeds lane
  from `lane bets watch@1798088890750-552658` (the 05:00Z run), lateByS 17,888, `stale: true` (audit18's rule held: not
  counted). No real takeover since lanes-on.
- Host lock per window: bets 15 / 21 shared-host requests, feeds 70 / 102, grade 24 / 24, house 0. Waits: grade 13.7 s
  and 10.6 s, almost all on query1.finance.yahoo.com ("prices ... 13 requests, waited 9.7 s"; "challenge ... 9 requests,
  waited 3.9 s"): the grade lane HOLDS Yahoo about 1.3 s a window and waits for it about 10 s, behind the stocks lane
  (Yahoo's holder at both reads is `lane stocks watch@...`).
- Undeclared hosts since lanes-on: 10:36Z `news sources` www.newswire.ca (1); 11:00Z www.newswire.ca (2), www.bis.org
  (1), www.rba.gov.au (1) (upgrade 1). The 12-23 list (sec figures: Yahoo 92, Kalshi 74; warm feeds: Kalshi 44) is gone
  from the since-lanes-on read: only the seven-day list still carries it (pre-audit16 instance counts).
- `jobs.shadow.lastLock` (single collector's grading run): "6 shared-host requests ... held longest: grade coin flow on
  api.exchange.coinbase.com 0.6 s (5 requests, waited 0.3 s); grade btc on query1.finance.yahoo.com 0.1 s" (10:36Z), and
  "grade btc on query1.finance.yahoo.com 0.1 s (1 request)" (11:00Z). No grader holds Yahoo long: the grader that holds
  it longest is `grade btc` at 0.1 s; the cost is the grade LANE's waiting (above), not a grader's holding, so no pacing
  change is made (Grading readout).
- Health's text at 11:00Z: "Watch: a shared host's lease ran out under a request 7 times (two lanes may have overlapped);
  3 host(s) reached by a step that the lane map does not list for it since the lanes went on" (upgrades 1 and 2 clear
  both).

## The upgrades (13), by part, before and after

(Numbered in the order found; 12 and 13 came from the 12:00Z read.)

| # | Part | Upgrade | Before | After (evidence) |
|---|------|---------|--------|------------------|
| 1 | Data | Every news pipeline feed's host is on the lane map (jobs/lanes.ts "news sources": + www.newswire.ca, www.bis.org, www.rba.gov.au, www.boj.or.jp, www.snb.ch, www.consumerfinance.gov, www.ema.europa.eu, www.gov.uk) | 11:00Z `sinceOn.undeclaredHosts`: news sources -> www.newswire.ca 2, www.bis.org 1, www.rba.gov.au 1; health amber "3 host(s) reached by a step that the lane map does not list"; five more feeds would show the same when due | test: every NEWS_SOURCES host is listed for the step (0 missing of 22); lanes.test.ts (one owner lane per host) passes with them |
| 13 | Data | Every bet media feed and reader not switched off is on the lane map for the exchanges' run (lanes.ts "bets": + 19 hosts from bet-media/sources.ts; data.alpaca.markets shared with bets, www.bing.com shared bets/feeds, so both go under the cross-lane lease) | 12:00Z `sinceOn.undeclaredHosts`: bets -> www.whitehouse.gov 1, data.alpaca.markets 1 (a stocks/house host read by a third lane with no lease); www.bing.com read by bets (bet media) and feeds (News board) with no lease | test: every BET_NEWS_SOURCES host not "off" and every BET_NEWS_READERS host is in hostsOf("bets"); lanes.test.ts's one-owner rule passes with the two shared entries |
| 2 | Data | Health counts only REAL lease takeovers since the lanes went on, from the takeover log (jobs-health.ts SINCE_ON_TAKEOVERS_SQL; `sinceOn.takeovers {real, stale}`) | 10:36Z and 11:00Z: "a shared host's lease ran out under a request 7 times (two lanes may have overlapped)" with no takeover since 10:02Z: the running count of host_lease, six of them the 05:00Z run's stale leases | the 11:00Z rows (log: 1 stale since lanes-on) give no takeover sentence; 2 real -> "... 2 times since the lanes went on (two lanes may have overlapped)"; log unreadable (no 0353) -> the old sentence word for word; PGlite: 1 real + 1 stale counted since a time, an older row left out |
| 3 | Edges | A bets run the lane leaves at its deadline names the part that was running (jobs/bets-parts.ts trail; runBets marks its eleven parts; run-lane's late note) | the 05:00Z bets window of 12-24: 170 s with no shared-host request inside runBets, and no stored row said which of its eleven parts waited (its note is written only at its end) | the lane's note: "bets: out of time, left running at the lane's deadline ... (running: outside marks for 170.0 s (from 33.5 s into the run); before it: refresh 21.0 s, gap check 12.0 s, ...)"; test on a fake clock, a throwing part keeps its seconds |
| 4 | Edges | Every exchanges' run keeps each part's seconds with its note (kv bets-notes `parts`, slowest first; health's bets picture passes them on) | the kept notes say what each part did, never how long it took: a slow part was visible only once it hung a run | `parts: [["outside marks",170],["refresh",21],...]` on each note; health `bets.picture.notes[].parts` (at most 12, malformed dropped) |
| 5 | Edges | The source watch raises no flapping alarm for a connection whose host is gated (source-watch.ts gatedConnection) | a gated host's connection turns "not probed", which keeps its last day of checks: the trouble that led to the gate (EIA: 5 days of refusals before the owner's pause) could raise "in trouble on N of its M checks over the last day" for up to a day | test: the EIA connection with a day of half-trouble checks: no alarm; an ungated one with the same day still flaps. Live: the 10:09Z source watch has no EIA alarm (the 12-23 daily copy had two) |
| 12 | Edges | A refusal met inside the exchanges' run reads as the step stopped short, not failed (collector-budget.ts EXCHANGE_REFUSAL in pauseWords, as audit17's cooling-off clauses) | 11:30Z bets lane: "failed: bets" on "an exchange refused a request" alone; the back-off rule would skip the whole exchanges' run (lists, gaps, outside marks, picks) next window, and the lanes check answered no for re-enabling | the stored note reads "degraded" (laneVerdict degraded); the same note with "gap check failed: Upstream 500" still fails; the hot job's clause the same; the stored note is unchanged (only the verdict reads it so) |
| 6 | Grading | sig4's first-grade check reads the NEWEST ten recorded sessions, shown oldest first (best-first-grade.server.ts `order by slot desc limit 10`, reversed) | `order by slot limit 10`: from the eleventh session on, the check showed the first ten ever written and never the sessions whose grades come due (sig5 found it) | PGlite: twelve sessions written in shuffled order -> rows are sessions 3-12, oldest first; "10 recorded sessions read" |
| 7 | Grading | The Economy board reads its ten series' prices in ONE Kalshi request (audit19/econ-kept.ts; odds.functions.ts readEconomy keeps each series' soonest event in kv `econ-events-kept`, batches `/markets?tickers`) | dayByPath 10:36Z: `/events?series_ticker&status` 463 a day (472 at 11:00Z), the largest named "other" shape; the board asked GET /events?...&series_ticker=<s> for each of 10 series on every refresh | fake network: first refresh 10 list reads (as before); second: exactly one `/markets?limit&tickers`, the same cards (ids, titles, middles, rows and prices); a kept contract missing from the batch: that one series listed again. Lists re-read every 3 h, when the first contract closes, or when the store is missing |
| 8 | Formulas | A ladder pair on offer locks in its one-order-a-leg figure (audit19/ladder-lock.ts ladderLocked; bets.server.ts `live.locked`; bet-gaps.tsx "Pairs on offer") | "N (locks in $X)" with X = N x the one-contract net (Kalshi's round-up paid on every contract), and nothing shown when one contract is eaten by the round-up | Kalshi index ladder (rate 0.035) 40c / 42c x 50: one contract leaves 0; fifty lock in $0.15 (fees 42c + 43c on $1.00); a pair that pays on one contract locks in more on fifty than fifty one-contract orders |
| 9 | Formulas | The ladder's "Gap now, after fees" reads the figure at the size on offer when one contract alone is eaten (bet-gaps.tsx `atSize`) | "eaten by fees" (row greyed) beside pairs that pay as one order a side | "+0.3¢ a pair / on 50 as one order a side; one contract alone is eaten by fees"; the one-contract figure is unchanged where it pays |
| 10 | Formulas | The gaps list's yearly rate is on the money really tied up, price and both fees (bets.server.ts `net / (1 - net) / years`), and the page's words name both fees | `net / (1 - gap) / years`: the outlay left out the fees; the page said "after Kalshi's fee", "(N of them still after Kalshi's fee)" and "leaves out Polymarket's fee", although the stored net has charged both since audit16 (crossLegs) | the rate divides by price + fees; the three phrases say "after both fees (on one contract)"; test pins the formula and that the stale words are gone |
| 11 | Formulas | check.sizes read live (owner question 2, report only, nothing changed) | audit18 07:30Z: 134 pairs, listPays 6, boardPays 28, disagree 22 | 10:37Z: 116 cross pairs, 44 gapped, 0 mismatches; listPays 3, boardPays 27, disagree 24, all the same way (eaten on one contract, paying on 100, e.g. KXPRESNOMR-28-PHEG -0.22c on 1, +0.69c a contract on 100); fields 23 checked, 0 mismatches, 4 shown paying before audit16/17, 0 now |

Part totals: Data 3 (1, 2, 13) plus the lanes readout, Grading 2 (6-7) plus the lastLock readout, Formulas 3 (8-10)
plus one readout (11), Edges 4 (3-5, 12).

## Grading readout: the grader that holds Yahoo

audit18 asked which grader holds Yahoo, to give it its own pacing or move it. The answer (above) is none for long: on
the single collector the longest Yahoo hold is `grade btc` 0.1 s for one request; in the grade lane `prices` 0.6 s for
13 requests and `challenge` 0.7 s for 9. The grade lane's 10-14 s of waiting per window is for Yahoo's turn behind the
stocks lane, which holds it for most of its 80 s. Moving or pacing a grader would not shorten that; the lever, if one is
wanted, is the stocks lane's Yahoo order (next round, Grading 1).

## Dry-run routes after deploy (read-only, database window, cron secret)

- `GET /api/health?detail=1`: `jobs.sinceOn.takeovers` = `{ real: 0, stale: N }` (N = 1 or more stale leases of the
  05:00Z run let go since 10:02Z); `jobs.text` has no "lease ran out under a request" sentence while real = 0, and
  `jobs.hostLocks.takeovers` still 7; `jobs.sinceOn.undeclaredHosts` (counted from the switch-on time, so the rows
  before deploy stay until the lanes are next switched on) gains no news, bet media or alpaca host after deploy; the
  new `jobs.hostLocks.hosts` rows for www.bing.com and data.alpaca.markets appear once the bets lane reads them. With all that, `jobs.level` "green" unless a lane is late or failed.
  `bets.picture.notes[0].parts` = `[["refresh", s], ["bet media", s], ...]` slowest first, on the first note written
  after deploy.
- `GET /api/collect?only=lanes-check&windows=6&since=2026-12-24T10:02:46Z&takeovers=7`: the 11:30Z bets window replays
  as degraded ("stopped short: bets (...)"), `wouldBackOff false`, `reEnable.ok true` (today's rule replays the stored
  step notes), unless a later window fails for another reason. A bets
  window the guard left at the deadline carries "bets: out of time, left running ... (running: <part> for N s (from M s
  into the run); before it: ...)" in its stored note.
- `GET /api/health?detail=1` a day after deploy: `bets.picture.requests.kalshi.dayByPath` `/events?series_ticker&status`
  below 472 (the Economy board's ten a refresh become one `/markets?tickers` plus ten list reads every 3 h); the
  `/markets?tickers` "other" count rises by about one a refresh.
- `GET /api/jobs?mode=sig4-best-first-grade` (read-only, inside the window): `rows` are the newest ten
  recorded sessions, oldest first; with ten or fewer sessions recorded, unchanged.
- `GET /api/collect?only=audit1&family=gap`: `mismatches []` as before (the stored list's net is unchanged; only the
  yearly rate's denominator and the ladder's live `locked` are new).
- No migration. The kv row `econ-events-kept` appears after the first Economy refresh (written by the page answers step;
  the integrator writes nothing by hand).

## Owner questions

1. (audit17 question 1, still open; NOT applied) The daily check's three Nasdaq pauses: amber "held" with
   `~/.config/pulse-desk/patches/audit18-nasdaq-held.patch`, or keep green "retired by rule"?
2. (audit17 question 2, still open) One figure or two on the gaps list: at 10:37Z 24 of 116 cross pairs disagree, all
   eaten on one contract and paying on 100. Upgrades 8-9 show the at-size figure for LADDER pairs beside the
   one-contract one; the cross list still leads with one contract. Same question, report only.
3. (audit15, still open) A fresh register-wide false-discovery entry for the edge page's family.

## Not verified

- Nothing here is deployed. The takeover sentence, the news hosts and the breadcrumb are tested on made-up rows, stored
  wordings, a fake clock and PGlite; the Economy batch on a fake Kalshi.
- That the Economy board is the largest caller of `/events?series_ticker&status`: the pacer counts shapes, not callers.
  It is ten a refresh by the code; the weather board (kept lists, at most 7 an hour), the props book and the exam
  records share the shape. The fall is read at the next round's dayByPath.
- That Kalshi's `/markets?tickers` answer carries every field the card reads (title, yes_sub_title, rules, strike,
  close, volume): the bet pages read the same fields from it, and the card is built by the same code, but no live
  answer was compared from this Mac (Kalshi refuses this machine).
- A contract Kalshi adds to a kept Economy event shows up to 3 h late (RELIST_MS).
- The breadcrumb is read in the same function while the run it describes still runs: a run the HOST stops (not the lane
  guard) leaves nothing, as before; only the per-part seconds of FINISHED runs are kept.
- runBets' part marks are pinned by a grep test (ledger.server.ts imports the site's aliases); bets-parts.ts is run.

## Ranked next-round list, by part

Edges
1. Read the first lane note with a trail (any bets window the guard leaves), and `bets.picture.notes[].parts` for a
   day: the slowest part, and whether it is the outside marks (markOutside gets the run's whole end, not a share).
2. Apply audit18-nasdaq-held.patch on the owner's yes (question 1).
Data
1. After deploy: `jobs.sinceOn` undeclared hosts empty and `takeovers.real` 0; any host left is a lane-map gap.
2. The stocks lane's Yahoo hold (80 s a window) against the grade lane's 10-14 s wait: whether the stocks lane's Yahoo
   steps can take turns per request (they already do) or the grade lane can run its Yahoo graders first in the window.
Grading
1. dayByPath a full day after this deploy: the fall of `/events?series_ticker&status`; then the next largest named
   shape (`/markets?event_ticker&status` 329: the weather board's two days x 7 cities a refresh).
2. sig4's first grade (about 2026-12-30): read the check's newest rows.
Formulas
1. The one-figure decision (owner question 2) on the 10:37Z counts.
2. The ladder's live check reads only the best prices: a ladder walk down both books (as the cross pairs have) would
   give the pairs on offer past the best price.

## Skipped as low value

- Compounding the gaps list's yearly rate (cashEarned compounds; the rate is simple): under a tenth of a point at the
  listed sizes and spans.
- A pacing rule for `grade btc` / `grade coin flow`: they hold Yahoo and Coinbase under a second a run.
- Batching the weather board's `/markets?event_ticker` reads: needs Kalshi's multi-event form, not confirmed without
  reading its docs (a host this Mac does not ask).

## Changelog lines

- fix: One refusal from an exchange during the bets run no longer marks that run failed and skips the next one; it is reported as a run cut short, as a pause after a refusal already was.
- data: Every news source the bets run reads for its media matching is now on the collector's lane map, and the two it shares with other lanes (Bing News and Alpaca) are read one request at a time across lanes.
- data: Every news feed the site reads is now on the collector's lane map, so health no longer flags press-release and central bank feeds as reached by an unlisted step.
- fix: The health page now warns about one collector lane overriding another only for real overrides since the lanes went on, not for old holds left by a stopped run.
- data: When the exchanges' run is stopped at its time limit, its note now names the part that was still running and how long the finished parts took, and every run keeps each part's seconds.
- fix: A source the site has stopped asking (refused for good or paused by the owner) can no longer raise a flapping alarm from the trouble that led to the stop.
- fix: The Best buys first-grade check now shows the newest ten recorded sessions, the ones whose grades come due, instead of the first ten ever written.
- data: The Economy board now reads all ten of its series' prices from Kalshi in one request instead of ten, keeping each series' list for up to three hours, so the exchange is asked far less often for the same cards.
- fix: The gaps list's ladder pairs now show what the pairs on offer lock in as one order a side, including pairs that pay at that size when one contract alone is eaten by fees.
- fix: The gaps list's yearly rate is now worked out on the money really tied up, price and both fees, and the page no longer says it leaves out Polymarket's fee.
