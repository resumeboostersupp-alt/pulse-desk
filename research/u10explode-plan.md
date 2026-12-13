# Under $10 and Explosive: how they read today, and the upgrade plan (2026-12-12)

Owner, 2026-12-12: "lets also try to upgrade our stocks under 10 and our explosive tab".

Phase 1 of `~/.config/pulse-desk/briefs/u10explode-brief.md`. Read-only: no source file was changed and no typecheck,
build, test or backtest was run. Base commit 7d12a25 (origin/main).

## How far to trust this file

- **The pages were read as text, not by eye.** The built-in browser pane was full (two tabs, both held by other
  builders), so I did not open the tabs myself. I read the page text and table headers that the plainread builder
  saved from the live site on 2026-12-12 about 22:30 UTC (the "Everything" view of both tabs, 1440 px wide, markets
  closed, figures from the 2026-12-11 close). Nothing here is a judgement of layout, colour or the 375 px view.
- **No drawer was opened.** What a row's drawer shows is taken from the code (`src/components/under10-wide.tsx`,
  `growth-card.tsx`), not from the screen.
- **One refusal, recorded.** I asked the live site's big-move server function once with curl to get the full 110
  rows. It answered 403. I did not ask again or try another client. So the Explosive list was read as the 12 rows the
  page shows before "Show all 110".
- **Code facts** come from reading `src/lib/explosive4*.ts`, `explosive-board*.ts`, `under10-wide*.ts`,
  `cheap-context.ts`, `src/components/explosive4.tsx`, `under10-wide.tsx`, the tab wiring in `desk.tsx` and
  `page-views.ts`, the migrations, and `research/register.json` (255 entries). History figures are the stored ones
  in `src/lib/explosive4-results.ts`; nothing was re-scored.
- **Not determined:** how many of the 2,127 wide-list names have 252 stored closes; the real pace of the SEC step
  today (see section 2); how the two tabs look on a phone.

## 0. The answer in eight lines

1. **Explosive answers "which names are likely to move 25% either way in 10 sessions". That part passed on history.**
   It does not say which way, why now, or what would sink the trade, and a ten-minute reader will take "79 in 100 ·
   passed" as "79% it goes up".
2. **The live list is the top of a 110-name shortlist, not of the market.** The model is scored only on stocks whose
   chart the Explosive board read that session (150 picked, 111 read, of 3,722 eligible). The history test ranked
   about 2,700 stocks a date (305,274 rows on 113 dates, twice a month; 3,717 stocks in all), not a daily shortlist.
3. **One stock carries up to five different scores on the tab, and two of them disagree.** AREC: "61 in 100" for a
   25% move either way (big-move list) and "unlikely, 4 in 100" for +25% (squeeze line). Both carry a "passed" badge.
   Taken together they would mean a 57 in 100 chance of a 25% fall, which neither test supports.
4. **About two thirds of the model's skill is "volatile names stay volatile".** From the stored result: recent swings
   alone gets 68% of the model's gain over the base rate (Brier 0.04386 against 0.04189; base 0.04799). The page does
   not say this.
5. **Under $10 answers "is the business growing" well, one company at a time, and has no way to narrow 2,127 names to
   a few.** There is no overall reading per stock, no ready-made screen, and the risk facts a cheap-stock trader
   checks first (dilution, cash runway, reverse splits, listing notices) sit in a different sub-tab from the list.
6. **Nothing on either tab has a graded forward row yet.** The big-move record starts grading about Dec 23. The wide
   Under $10 list writes no forward record at all.
7. **Plan:** stage A makes an Explosive row readable and starts its daily scorecard; stage B gives Under $10 its
   stated parts, screens, risk flags, drawer summary and forward record; stage C is the model work (audit, the
   plain "how much is just volatility" re-score, a new version scored on about 2,390 stocks beside the frozen one).
8. **Not building:** any up or down tilt (no direction test has passed), a guessed bid-ask spread, float, a new
   dilution forecast, coins and futures version 2, server-side sorting. Reasons in section 6.

## 1. Explosive tab, read as a trader with ten minutes

**Question it answers.** The header: "Which stocks, coins and other assets look set for a big move, either way?"
Seven sub-tabs: Most likely to move (default), Explosive board, Coins and other assets, What's pushing them, Squeeze
watch, Breakout rules, Research and trials.

**First thing the eye lands on.** Row 1 of the default list: "CD · $3.92 · **79 in 100** · passed on history · live
check pending · either way · ±25%". The number and the "passed" pill are the two strongest marks. "Either way" is a
muted pill after them.

**What a row gives.** Price; the chance; the verdict pill; "Why:" three phrases from the model's 20 inputs; a days to
cover chip; a short-sale share chip on some rows; an earnings date when one is stored (1 of the 12 visible rows).

**What the 12 visible rows look like.** 10 of 12 are under $10 and 5 are under $2. All 12 begin "Why: Swinging a lot
day to day"; the second and third reasons are drawn from four phrases (jumped 10% in a day often, heavy trading
today, low-priced share, earnings within 5 sessions). The reasons describe the model, not the company. Chances run
79, 61, 58, 46, then 31 down to 24.

**Missing to act on a row.**

| A trader asks | On the row today | Stored somewhere on the site? |
| --- | --- | --- |
| Why this name? | Three model phrases, nearly the same on every row | Yes: short interest and its change, short-sale share, coverage spikes, earnings date, growth facts (board), offering papers and Form 4 counts for some names |
| Why now? | Nothing. No "new on the list today", no change in the chance | Yes: each session's list is kept (`estimates` kind `explosive4-day`), so joins, leavers and rank moves can be worked out |
| Which way? | "either way" pill | No tested reading. Judged big movers split 59% up, 41% down in one rising 18 months, on survivors |
| What kills it? | Nothing on this list | Partly: offering papers in a year, going-concern wording, reverse splits, listing notices, share count growth, cash runway: stored for the Under $10 price-list names only (`cheap-context`) |
| Can I get in and out? | Nothing (dollar volume is a model input but is not shown) | Yes: 20-session dollar volume, price. No bid or ask is stored |
| Has this list been right? | "Forward record from 2026-12-09: nothing graded yet" | History: the 20 highest chances a date moved 25% 50 in 100 times; by recent swings alone 42 in 100 (`p20` in the results file). Not shown |
| Is the 79 itself reliable? | Implied by the "passed" pill | Not known. Calibration was checked by tenths; the top tenth said 23% and got 23%. No stored figure tests the 60-to-80 range on its own |

**Dead weight.**
- Coins and futures lists on the default view: about 100 lines of "failed its test · Why: Swinging more than its
  usual" with no number. They push the one passed list's context off the screen.
- "This week's stock list" (v2): its own header says "did not pass", yet each name gets about 25 lines (three
  target lines, a stage, six pattern chips of which four read "did not carry: shown, not used").
- The board: 200 rows, each with a 60-word generated revenue sentence; 8 tables with blank header cells.
- "Quad witching Fri · 6 days · market" printed on every row of three lists.
- The whole tab is about 54,700 words; 170 sentences run over 25 words (plainread's counts).

**What the registered records say.**

| Record | Result | Graded forward |
| --- | --- | --- |
| explosive4 stocks (history) | Passed. 113,145 held-out rows, 5,706 big moves; AUC 0.861 (recent swings alone 0.816); top tenth 23.0% against 5.0% | 0; first rows come due about Dec 23 |
| explosive4 coins and futures | Did not pass (AUC 0.516 and 0.587) | 0 |
| explosive4 against option prices (BTC, ETH) | Did not pass | forward not yet run |
| Squeeze rebuilt | Passed for size both ways: +25% in 10 sessions 7.5% against 2.6%; −25% 4.5% against 1.7% | 0 |
| Squeeze v3 chance against v2 | Passed (t 4.05) but the wrong fit's weights were saved: a re-run is owed. Direction arm did not pass (AUC 0.531) | 0 |
| Explosive v2 weekly list, board, direction vote and model | Did not pass, except commodities at 10 sessions (weak, fails the register-wide check) | 0 |

## 2. Under $10 tab, read as a trader with ten minutes

**Question it answers.** "Which US stocks from $1 to under $10 tend to jump, and what is moving them?" Nine sub-tabs.
The default is Growing revenue: one long card per company.

**First thing the eye lands on.** The first card, alphabetical: "ABX · $6.35 · Revenue growth: model leans: likely
to continue (85 in 100 …) · chance: did not pass", then "range: passed its test". The first number a reader meets is
one whose own badge says it failed.

**What works.** The growth card is the most complete single-company read on the site: eight quarters of revenue,
cash from the business, runway, the next-quarter range that passed its test, reasons with arrows, a base-rate
sentence. The price-flag lists have a filter bar that already includes "Dilution on file".

**Missing to act on a row.**

| A trader asks | Today | Gap |
| --- | --- | --- |
| Which of 2,127 do I look at? | Sort by one column; five filters (sector, growth band, runway, has revenue, new) | No overall reading, no ready-made screens, no counts per screen |
| Is it being diluted? | "Shares in a year" column on the wide list; "Dilution on file" filter on the price lists only | 11 rows above +500% (one at +4,999,989,600%: dataaudit W2, theirs to bound). Offering papers, reverse splits and going-concern wording are not on the wide list at all |
| How long does the cash last? | Runway column | Good. Not combined with the share count ("under 4 quarters and still selling shares") |
| Is anything due soon? | "Next report ~date" | Estimated dates only for most; some are in the past (dataaudit M23) |
| Can I trade it? | Dollar volume column, default sort | No floor filter. Warrants and rights are in the list (SQFTW at $0.0052) |
| Technical state? | Nothing on the wide list | The 20-session change, 63-session high and volume flags exist for the price-list names only |
| What does the company do? | Name and sector; 1,082 of 2,127 have no sector | No one-line description |
| Has this been right? | "live record: not kept for this list yet" on every row | The forward record owed since under10all |

**Coverage of the wide list (page text, table built 2026-12-12 21:46 UTC).** 2,127 names; 844 with SEC quarters; 513
cards complete; 345 with no usable quarters; 938 not read yet. Earlier the same day the integrator's note had 751,
433, 313 and 1,063. So the SEC step read about 125 companies between the two readings. The page says "up to 40 a
pass twice an hour", which would be 1,920 a day; the real rate today is far lower, and the collector is running from
a stopgap on this Mac because GitHub Actions is stopped on a billing fault. I could not measure the pace properly
without the database.

**Dead weight.** About 64,600 words; 306 sentences over 25 words (one 70-to-80-word growth sentence per card);
"Short squeeze: not scored" and "live record: not kept for this list yet" repeated on nearly every row; the growing
list is alphabetical, so the order carries no information.

**What the registered records say.**

| Record | Result | Graded forward |
| --- | --- | --- |
| Next-quarter revenue range (history) | Passed: the 80% range held 80% on 117,235 company-quarters | forward running |
| Keeps growing, keeps pace, year ahead | Did not pass | – |
| Growing revenue, Early revenue, With good news lists (60 sessions) | Too few to tell | 0 of 200 each |
| Revenue speeding up, two arms | Too few to tell; 65 and 5 flags written over 5 sessions | 0 of 200 |
| Price rules A and B (history, survivors) | Passed in part: more jumps and more falls | forward still collecting |
| Wide list | No rule, no test, no record | none kept |

## 3. Ranked plan

Ranked by what a reader gains per unit of risk and machine time. Each item names the stage it lands in. Every new
reading carries an untested badge and its record until a registered test passes. New blocks use the three-part shape
plainread asked for (what it says, what it means, how much to trust it) so its kit can wrap them later.

| Rank | Item | What the reader gets | Data | Test or record | Stage |
| --- | --- | --- | --- | --- | --- |
| 1 | Register the ground rules first | Nothing on screen; everything below hangs on it | – | One entry: try budget of 3 model tries for the new version, t above 3 for anything signed or found by search, new versions judged only on rows dated 2026-12 or later, at least 100 events and 30 closed formation dates before a verdict, a placebo and a shuffled-date run | A |
| 2 | Explosive row split into size and direction | "Chance of a big move: 79 in 100 (tested, passed for size)" and, as its own line in the row, "Direction: not known. No direction test has passed." | Stored | None new; wording follows the existing verdicts | A |
| 3 | "How much is just volatility", in plain words on the card | "About two thirds of this model's skill is that stocks which have been swinging keep swinging" with the stored figures; and "the 20 highest chances a date moved big 50 in 100 times on history; by recent swings alone, 42" | Stored results file | None new (stored history figures) | A |
| 4 | Today's 10, then the full board | Ten rows with reasons, risks and tradability, above the long lists. Coins and futures lists move off the default view into their own sub-tab | Stored | See 5 | A |
| 5 | Daily scorecard of the top 10 and top 50 | A running count: of each day's top 10, how many moved 25% inside 10 sessions, beside the top 10 by recent swings alone drawn from the same scored names | `explosive4-day` rows, stored closes | New forward entry, registered before any row is graded: model top 10 and top 50 against the swings-only top 10 and top 50, same day, same names; realised largest move in the window. Descriptive until 30 dates close | A |
| 6 | Why this name, what kills it | Facts beside each row: short interest and change, short-sale share, coverage spike, earnings date, catalysts4's chip when it lands; and risks: offering papers in a year, going-concern wording, reverse split, listing notice, share growth, runway under 4 quarters, thin trading. A fact not read says "not read" and why | `cheap-context`, growth cards, squeeze map, catalysts. Risk facts exist only for names the SEC step has read | Each shown as a stored fact, untested as a signal | A |
| 7 | Tradability columns and filters | Dollars traded a day; price; "one cent is 0.85% of this price" (arithmetic, a floor on the spread, not an estimate); filters for a dollar-volume floor and a price floor | Stored | None (facts) | A |
| 8 | New on the list, left the list | "New today: 3. Left: 2. Biggest rank moves" | `explosive4-day` rows | None (a description of the site's own lists) | A |
| 9 | Reconcile the two "passed" chances | One line when the big-move chance and the squeeze line point apart (AREC: 61 either way against 4 up), saying what each measures | Stored | None; a display rule | A |
| 10 | Under $10 setup parts and one overall count | Six parts, each shown on its own with its facts: business trend, technical state, squeeze fuel, catalyst ahead, insider activity, coverage and sentiment (slot left empty until sentiment3 lands). Each reads favourable, against, neutral or not read by a fixed rule. The overall line is a count ("4 of 5 read parts favourable, 1 against"), not a blended score | Growth cards, `closes_daily`, squeeze map, catalysts index, stored Form 4 counts | Registered before any outcome, with a recorder for the whole wide list: top fifth by count against the rest, 20 and 60 sessions, after costs, t above 3; and the "avoid" flags against the rest for a 25% fall. Earliest verdict about April 2027 | B |
| 11 | Risk flags as first-class columns | Dilution record in a fixed word (serial, regular, occasional, rare, buys back) with its facts; runway; reverse splits; listing notice; "closed under $1 for N sessions in a row" (worked from closes; a fact, not a notice) | As 6; split-safe share counts depend on dataaudit's W2 fix | Facts; the label's rule is fixed in the design note | B |
| 12 | One-click screens with counts | Growing and funded; squeeze candidates; report inside 20 sessions; breaking out on volume; beaten down with insider buying; avoid: heavy diluters or going concern. Each shows its count and how many names it could not judge | Stored row fields | None (filters). Each screen says it is a filter, not a tested list | B |
| 13 | Row drawer summary | One screen: what the company does (SEC industry line), the three strongest facts, the three biggest risks, the range card, next catalyst; the full growth card under it | Stored | None | B |
| 14 | CSV checked | The file downloaded and re-read once; the bounded share figure in it | – | – | B |
| 15 | Plan and pace for the unread names | A measured pace from the collector's own notes, the days left, and the order (most traded first, as now) | Collector notes | Owner decision on pace | B (report) |
| 16 | Label and input audit of explosive4 | How many history rows had a split inside the feature or label window; whether earnings dates were known on the day used; how many symbols in the history stop before its end | Local cache only | Registered as a descriptive audit before it runs | C |
| 17 | Own-volatility re-score | The same stored predictions judged on "moved twice its own usual 10-session size", and AUC inside each volatility tenth: how much is timing rather than level. Also the top-10-a-date history figure the scorecard needs | Local cache | Registered diagnostic, published either way | C |
| 18 | New version beside the frozen one | A close-and-volume model (volatility forecast as distance to the 25% bar, jump count, volume, price, earnings in window times the stock's own past report move, a market-wide big-move offset) scored on about 2,390 stocks with 252 stored closes, so the list is no longer a 110-name shortlist | `closes_daily`; history fit on the local cache up to 2026-11 | Forward only, on rows from 2026-12: Brier gain over frozen explosive4 on the names both score, by-date t of 2 or more, both halves. Earliest verdict about mid-February 2027. Shown as "new version, untested" beside v4; never replaces it without the owner | C |
| 19 | Contraction ablation | Whether "tight range before the move" helps. The frozen model's weight on it is negative (−0.24) | Local cache | One registered run, counted in the try budget; expected "does not help"; wording that implies it helps is then removed | C |
| 20 | Fuel and spark record | Top tenth with a dated report inside 10 sessions against top tenth without | Stored; catalysts4's event store when it lands | Forward record only | C |
| 21 | Squeeze v3 scorer re-run | The owed re-run that saves the right fit's weights | Local cache | Existing entry; no bar or verdict changes. Showing v3 in place of v2 stays an owner decision | C, if the machine is free |

## 4. Stages

- **u10explode-a.patch: read an Explosive row, and start its clock.** Items 1 to 9. Register entries first (ground
  rules; the top-10 and top-50 scorecard). The scorecard's writer is a collector step that reads only stored rows.
  The default view becomes: lead line, Today's 10, the stock list, scorecard; coins and futures move to their
  existing sub-tab. 375 px layout for the new blocks.
- **u10explode-b.patch: Under $10.** Items 10 to 15. Register entry for the setup parts and the wide-list recorder
  first. The wide table gains the risk columns, the screens bar and the drawer summary; the registered lists above
  it are untouched and no list is shortened.
- **u10explode-c.patch: the model.** Items 16 to 21. Heavy runs one at a time, niced, when no other builder's check
  is running. If the machine stays crowded, C ships the audit, the re-score and the new version's recorder, and the
  squeeze re-run waits.

Why this order: forward records cannot be backfilled, so the two clocks (A's scorecard, B's wide-list record) start
before the model work, which changes no row a reader sees until its own months have passed.

## 5. What each stage needs from others

| Builder | What I use | If it has not landed |
| --- | --- | --- |
| catalysts4 | Its chip and "next event" record per stock | The row shows the stored earnings date only |
| plainread | `src/lib/plain/` three-part line and `<Term>` | Blocks are written in the three-part shape with plain markup |
| dataaudit | W1 (split-day change) and W2 (share-count bound) fixes | My risk columns show "not comparable" by the same rule; I do not edit its files |
| models5 | Calibration and conformal ranges; the leaderboard | I add no calibration layer. The question "is 79 in 100 reliable at that level" is handed to it |
| sentiment3 | Coverage and sentiment columns | The part reads "not landed yet" |
| datafound | Feature store | The new version's features are pure functions it can absorb |

None of `src/lib/plain/`, `src/lib/catalyst-id/` or `src/lib/sentiment-core/` is on origin/main at 7d12a25.

## 6. What I would not build, and why

1. **An up or down tilt on any row.** No direction test has passed on this site; the one worth running (inside the
   top tenth) is expected to fail and belongs to swing2 by the research plan. The row will say "direction not known".
2. **A bid-ask spread estimate.** No bid or ask is stored. A spread guessed from daily highs and lows is noisy for
   single small stocks and would look like a measurement. The row shows dollar volume and the one-cent floor instead.
3. **Float, borrow fee, utilisation.** No lawful point-in-time float; borrow data is paid. Shares outstanding from
   SEC filings is shown where read.
4. **Halts as a new column or input.** Stored from 2026-12 only, and showing them needs the feed owner's consent
   (research report). Where the tab already shows them, nothing changes.
5. **A dilution forecast ("likely to sell shares within 90 days").** The dilution brief's model needs years of
   filings read on the server. This plan shows the record and the facts with a fixed label; the forecast stays a
   separate job.
6. **Coins and futures version 2.** The research counts 20 to 30 independent coin episodes, under the 30 needed to
   score; models5 owns the coin and futures feature work. Stage C states the episode count; the cards keep rank only.
7. **Server-side sorting.** The wide table already draws only the rows in view (`WindowedTable`) and sorts 2,127
   rows in the browser from one stored read. I will measure the payload in stage B and trim it if it is large.
8. **A blended 0-to-100 "quality" score.** The parts are shown and counted. A single weighted number would hide
   which part is missing and invite a precision nothing here has earned.
9. **A sub-$1 "compliance" label or delisting forecast.** Only the countable fact (sessions closed under $1) and a
   filed listing notice where one is stored.
10. **Widening the revenue-growth forward record to the wide list.** Its register entry names the tested lists'
    companies. A separate new entry is the clean way; that is an owner decision (below).

## 7. Owner decisions

1. **SEC reading pace for the unread wide-list names** (938 at the last table build). Keep the current pace, or
   raise the per-pass count inside the SEC fair-access limit. Stage B will report the measured pace first.
2. **Revenue-growth forward record for the wide list:** a new, separate register entry (my default), or leave it
   to the tested lists only.
3. **Today's 10 replaces the three-list default view** (coins and futures move to their sub-tab; nothing is
   removed). My default: yes.
4. **Squeeze v3 in place of v2 on screen** after the re-run (open since 12-08).
5. **Warrants and rights on the wide list** (for example SQFTW): the list is never shortened, so my default is to
   keep them and mark the kind, with a filter that hides them by choice.

## 8. Not verified

- Layout, colours and the phone view of either tab (not seen by eye).
- Rows 13 to 110 of the big-move list, and any drawer.
- That every stored risk fact is fresh for the Explosive names: `cheap-context` covers the Under $10 price-list
  names, so many Explosive rows will read "not read" until the SEC step reaches them.
- The overlap between the wide list and the 2,390 stocks with 252 stored closes.
- The real SEC pace (database not read).
- Whether the 403 on the server-function route is a standing rule of the site or specific to a bare request.

## 9. Addendum, 2026-12-12 (stage A): scoring the whole eligible universe, and its cost

Asked by the coordinator after phase 1: the live list is the top of a shortlist of about 110 stocks; can the size
model be scored over every eligible stock from stored daily closes and volume, without a chart read per stock?
Proposed here, not built.

**A correction to section 3, item 18 first.** I called the new version "close-and-volume". The stored table
`closes_daily` has a volume column, but the reader that fills it writes no volume (`closes-daily.server.ts`
inserts `null`); only the few rows Marketstack wrote carry one. So what is stored for about 2,390 stocks is 252 or
more daily **closes only**. Volume history for the wide universe exists only in the Marketstack store, which has
daily bars since about 2026-12-09 and a 15-year history arriving over about three months.

| Route | What it scores | New outside requests | Is it the tested model? | Cost |
| --- | --- | --- | --- | --- |
| A. The frozen explosive4 on every eligible stock | About 3,700 | About 3,700 two-year chart reads a session from Yahoo, against 150 now. Yahoo already takes about half of the site's daily outside requests | Yes | Not recommended: about 25 times the chart reads, on the host the site leans on most |
| B. The frozen explosive4 from Marketstack bars | Up to about 2,600 US listings priced there | None new (the paid plan's own daily run) | Yes, if open, high, low and volume match the chart's within tolerance: needs a check on the 110 names both have | Cannot start until each stock has 141 stored bars: the history lane's pace puts that about three months out. One collector step of a few seconds a session |
| C. A new closes-only version | About 2,390 stocks with 252 stored closes | None | **No.** A new model: volatility forecast from closes as distance to the 25% bar, jump count, size of the 5-day and 20-day move, price, earnings in window where a date is stored. No volume inputs and no opening gaps | One fit on the local history cache (one niced run, my estimate 20 to 40 minutes of one core, one of the 3 tries in the ground rules); one collector step reading closes the swing step already reads each session (a few seconds); about 50 KB a session in the record. Untested until its own months pass: earliest verdict about mid-February 2027 |

What C gives up is known only in part: on the stored test, recent swings alone scored AUC 0.816 against the full
model's 0.861. A closes-only model sits somewhere between; where is not known until it is fitted.

**My recommendation:** C in stage C as planned, shown beside the frozen list and marked untested, with one line
saying it covers the wider universe and the frozen list does not; and B checked once the Marketstack history has
141 bars a stock, since B would widen the tested model itself. The owner already pays for the data B needs.

**Decision asked:** go ahead with C in stage C (my default), and whether B is worth a check when the history fills.
