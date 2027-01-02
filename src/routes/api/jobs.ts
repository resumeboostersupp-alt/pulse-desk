import { createFileRoute } from "@tanstack/react-router";

// The collector's lanes (backend plan phase 1, src/lib/jobs/). A scheduler calls this; it is not a page.
//   /api/jobs?lane=grade|stocks|feeds|bets|house   runs that lane once per half-hour window (the GitHub Watch calls all
//                                                  five at once). Outside the lanes' window it returns at once without
//                                                  touching the database; &force=1 runs it outside the window.
//   /api/jobs?plan=1                               the lane plan: each lane's steps in order and the hosts it owns.
//   /api/jobs?mode=lanes-off|lanes-on|grading-lanes|grading-collector   switches jobs-mode (run-lane.server.ts).
//   /api/jobs?mode=revgrowth-on|revgrowth-off     switches the revenue-growth history step (revgrowth-history.server.ts).
//   /api/jobs?mode=revgrowth-allow-missing|revgrowth-retry-missing   when the SEC answered 404 for files that should
//                                                  exist: go on without them, or ask for them again.
//   /api/jobs?revgrowth=run                       one pass of that step with a whole call's 270 s to itself: as many SEC
//                                                  data-set files as fit, then the groups of companies, then, once, the
//                                                  registered scoring. Call it again until it answers stage "scored".
//   /api/jobs?revgrowth=status                    where it stands (the cursor), touching nothing.
//   /api/jobs?revgrowth=results                   the text of src/lib/revgrowth-results.ts once scored (404 before).
//   /api/jobs?revgrowth=rows&part=N               one group's stored decision rows (gzip), for scoring on the Actions
//                                                  runner if the server cannot finish inside its limit.
//   /api/jobs?revgrowth=purge                     frees the stored history once the committed results file says scored.
//   /api/jobs?mode=catalyst-filings-on|catalyst-filings-off   switches keeping the dated SEC filing history the Under $10
//                                                  context step already reads (catalyst-filings.server.ts; catalysts4).
//   /api/jobs?mode=tiingo-on|tiingo-off           switches the Tiingo research history step (tiingo-research.server.ts;
//                                                  research only: nothing from Tiingo is shown on a page).
//   /api/jobs?tiingo=probe                        at most 9 small requests that say what the key can do; facts only kept.
//   /api/jobs?tiingo=run                          one pass of the history step with a call to itself (up to 30 tickers).
//   /api/jobs?tiingo=status                       where it stands, the quota and the last probe, touching nothing.
//   /api/jobs?tiingo=plan&name=starter|power|commercial   which plan's stated limits the caps are 80% of (Starter until set).
//   /api/jobs?tiingo=retry-empty                  puts tickers written down as empty or failed back in the queue.
//   /api/jobs?mode=smalldeals-on|smalldeals-off and mode=smalldeals-sample-on|off switch the small-company deals reader
//   and its one-off labelling sample (smalldeals/reader.server.ts; both off until the owner decides).
//   /api/jobs?mode=smalldeals-judge               the deals' registered forward test, judged once at the register's
//                                                  point (smalldeals-4; smalldeals-backfill.yml once a day; write window)
//   /api/jobs?mode=smalldeals-run                 the small-deals reader alone for up to 50 s, inside the database's write
//                                                  window only (smalldeals-backfill.yml); every other half hour once the
//                                                  12-month backfill is done. Same switch, pause and SEC pace as the step.
//   /api/jobs?mode=smalldeals-newsrooms          band companies' own newsrooms and press-release pages (robots.txt honoured,
//                                                  a refusal held for good) into the deals tab's news rows (write window only).
//   /api/jobs?mode=smalldeals-keywords           deal phrases (strategic investment, partnership ...): stored headlines, then the
//                                                  SEC's full-text search unless the SEC pause holds (smalldeals-backfill.yml; write
//                                                  window only; keywords.server.ts).
//   /api/jobs?mode=collector-tail                jobs1: the steps this half hour's collector run skipped for want of time, run
//                                                 right after it under a lease of its own (jobs/tail.ts; collect.yml, rt-clock.mjs).
//   /api/jobs?mode=bets-grade                     grades closed Kalshi and Polymarket bets alone for up to 50 s, inside the
//                                                  write window only (bets-grade.yml, betsnext 2026-12-14); the collector's own
//                                                  grade step runs only when this has not graded for 65 minutes.
//   /api/jobs?mode=signals1-grade                 grades the Signal card's indicator rule (register 2026-12-14-signals1-indicator-
//                                                  rule-forward) from closes_daily, 20 sessions on; judges it once when due into kv
//                                                  signals1-forward-verdict (signals1-grade.yml, once a day; write window only).
//   /api/jobs?mode=value1-grade                   grades the Undervalued list's monthly forward records whose 63rd session has
//                                                  closed and judges the register entry 2026-12-14-value1-value-score-forward
//                                                  (value/grade.server.ts; value1-grade.yml; write window only; store only).
//   /api/jobs?mode=learn1-grade                   learn1: grades the ratings' forward record 20 sessions on and judges it once
//                                                  when due (kv learn1-wl-verdict); write window only (learn1-ratings.yml).
//   /api/jobs?mode=learn1-survivor[&restart=1]    learn1: one step of the survivorship check on the Tiingo store (totals only,
//                                                  kv learn1-survivor); write window only (learn1-ratings.yml, input survivor).
//   /api/jobs?mode=ratings5-survivor               ratings5: the survivorship measurement on the Tiingo store, once (totals only,
//                                                  kv ratings5-survivor; a later call returns them); write window only.
//   /api/jobs?mode=lag1-pool                      lag1: the likely-laggard pool and list with and without the companies-only
//                                                 rule, counts and symbols; reads only (register 2026-12-31-lag1-*).
//   /api/jobs?mode=buys4-map                      buys4: which BUY surfaces hold a likely laggard now (the list in force, else one
//                                                 worked out and not stored; fresh=1 always works it out). buys9: counts the BUYs
//                                                 the pages show, the older rule's count beside each. Reads only.
//   /api/jobs?mode=buys7-dry                      buys7: the ten fastest revenue accelerations the newest session's list would hold
//                                                 (shadow test) and the counts behind it. Reads only.
//   /api/jobs?mode=buys13-dry                     buys13: the steadier stock list the newest session would get (shadow test), counts
//                                                 and largest weights. Reads only.
//   /api/jobs?mode=buys8-check                    buys8: the listings that left the exchanges (last close kept, stopped-on
//                                                 day, why) and how many each stock forward record had named; counts
//                                                 only. Reads only.
//   /api/jobs?mode=buys10-figures                 buys10: read-only, the company figures back to 2009 beside the site's other
//                                                 copy of the same filings, 200 companies; no price, no outside host.
//   /api/jobs?mode=buys10-fails-trial-on|off      buys10: switches the one dry read of an SEC fails-to-deliver file (off by default).
//   /api/jobs?mode=buys10-fails-trial             buys10: that read, once, counts only (2026-12-28-buys8-fails-file-prices-dry);
//                                                 answers the kept counts after it; database window only.
//   /api/jobs?mode=learn2-laggards                learn2: the month's likely-laggard list (register 2026-12-20-learn2-laggard-forward,
//                                                 frozen model src/lib/learn/laggard-model.ts) into estimates and kv
//                                                 learn2-laggards; write window only (learn2-laggards.yml).
//   /api/jobs?mode=ratings6-lag-short-grade[&dry=1]  ratings6: the likely-laggard lists' 120-session short reading
//                                                 (2026-12-22-ratings6-lag-short-forward; kv ratings6-lag-short-record);
//                                                 write window only (learn2-laggards.yml). dry=1 writes nothing.
//   /api/jobs?mode=sig2-dv-coverage               sig2: counts of stocks holding 10 of 20 stored dollar volumes ($1M a day);
//                                                 read-only, database window only.
//   /api/jobs?mode=sig3-asof-check                sig3: read-only check of the round's as-of amendments (squeeze records against
//                                                 FINRA first-seen times, board lists' tier A sessions, stored laggard lists).
//   /api/jobs?mode=sig3-own-cost                  sig3: read-only re-read of the graded stock buy records at the site's own
//                                                 cost line (2026-12-24-sig3-own-cost-reread); database window only.
//   /api/jobs?mode=buys6-check                    buys6: read-only, stock BUYs a surface before and now, and live bet calls by
//                                                 edge kind (2026-12-28-buys6-strict-buy-shown); buys9: where the changeover to the
//                                                 newest close stands, and near misses by condition. Database window only.
//   /api/jobs?mode=bet-cards[-make|-on|-off]      kpm157, kpm159: "What to bet on": counts of the cards by kind and why the others have
//                                                 none; -make writes what was shown and the cards (dry=1: counts only); the switch.
//                                                 Database window only; no ending of a bet is read.
//   /api/jobs?mode=coin-cards-make|-on|-off       card1: the coin cards of the same part, called by collect.yml after the lanes (dry=1:
//                                                 counts only, also while off); the switch. In the lanes' window; counts stand in bet-cards.
//   /api/jobs?mode=btc15-buys-status|-on|-off     card5: would buying Kalshi's 15-minute Bitcoin question by our own chance have paid:
//                                                 counts only, and the switch of its record. No exchange is asked, no result read.
//   /api/jobs?mode=share-real[-on|-off]           kpm193: for every question with a chance of ours, the first price after it: counts by
//                                                 kind, and the switch of its record. No exchange is asked, no result read.
//   /api/jobs?mode=pick-counts                    proof1: read-only, how many stocks each list suggested, by day; counts only, no price
//                                                 after a pick and no result. Database window only.
//   /api/jobs?mode=pick-input&what=coverage|picks[&after=N]|prices&symbols=A,B  proof2: read-only, what the count of what happened to our
//                                                 picks is made from, a page at a time; coverage is counts alone. Database window only.
//   /api/jobs?mode=pick-keep-make[&dry=1]|-on|-off  proof1: keeps each list as shown, once a session (the Screener's lap does it by
//                                                 itself while the switch is on); dry=1 writes nothing. Database window only.
//   /api/jobs?mode=price-after-buy-counts         algo34: read-only, how many new BUYs a day, stored later prices and fit controls by kind;
//                                                 never a later price of a BUY of ours, nor a result. Database window only.
//   /api/jobs?mode=prices-missing[-on|-off]       kpm171: read-only counts: which bets leave the price list and by which door, why the coin
//                                                 record has no row of an exchange, and which games the older outside pass asks about;
//                                                 -on, -off with &what=log|controls. No exchange is asked. Database window only.
//   /api/jobs?mode=weather-card-make|-status|-on|-off  card13: our new chance for a day's high in seven cities, and practice cards on its
//                                                 long shots. -make: twice an hour from bets5-verdicts.yml (dry=1: counts, writes
//                                                 nothing, at any hour); -on, -off with &what=record|cards; -status: counts only.
//                                                 Asks nobody. Database window only.
//   /api/jobs?mode=nba-chance-make|-status|-on|-off  card7: our own chance for NBA games before the start. -make: twice an hour from
//                                                 bets5-verdicts.yml (dry=1: counts from what is kept; asks and writes nothing);
//                                                 -on, -off with &what=record|cards; -status: counts only. Database window only.
//   /api/jobs?mode=nfl-chance-make|-status|-on|-off  card8: our own chance for NFL games before the start, a record only, no card.
//                                                 -make: twice an hour from bets5-verdicts.yml (dry=1: counts, writes nothing);
//                                                 -status: counts only. Asks nobody. Database window only.
//   /api/jobs?mode=mlb-chance-make|-status|-on|-off  card10: our own chance for MLB games before the start, a record only, no card.
//                                                 -make: twice an hour from bets5-verdicts.yml; asks The Odds API for the list of games
//                                                 (free) and the scores (at most 32 credits a month) while on (dry=1: counts, asks and
//                                                 writes nothing); -status: counts only. Database window only.
//   /api/jobs?mode=line-read|line-cards-make      card2: the bookmakers' lines of the games about to start, then the cards from them, called by
//                                                 collect.yml after the lanes (dry=1: counts only, also while off; asks nobody). -on, -off
//                                                 after either name (line-read-on, line-cards-on, ...); line-cards: counts of both, read only.
//   /api/jobs?mode=coin-places[-on|-off]          card3: the empty places of the regular gap check read coin bets that can have a card:
//                                                 the switch, and the last run as counts. No request is added. Database window only.
//   /api/jobs?mode=best-places[-on|-off]          kpm173: why Kalshi prices on Best bets are old and which rows have no chance, as counts.
//                                                 -on, -off with what=prices (old prices read in places already paid for) or what=chances
//                                                 (a held chance on rows about news and price). No request is added. Database window only.
//   /api/jobs?mode=card-easy[-on|-off]            card20: the easier words on the bet cards, Best bets and beside BUYs that are two bets:
//                                                 the switch, and what the stored rules of the open cards say. Database window only.
//   /api/jobs?mode=card-look[-on|-off]            card29: today's bets in one list in the order they end, with what ends within three hours marked:
//                                                 the switch, and the list as it would read now. Database window only.
//   /api/jobs?mode=card-funnel                   kpm186: how many open bets there are by exchange and kind, and at which step on the way to a card the others
//                                                 fall out; the hockey chances of the days kept too. Counts only, no switch. Database window only.
//   /api/jobs?mode=game-places[-on|-off]          kpm186: the empty places of the regular gap check read bets on coming games that could have a card: the
//                                                 switch, and the last run as counts. No request is added. Database window only.
//   /api/jobs?mode=grading-places[-on|-off]       kpm188: the empty places of the grading job's last Kalshi request read the same bets two to three
//                                                 minutes before the cards (game-places must be on too); coin-reason-on|-off: a coin bet nobody offers on
//                                                 both sides is counted as that. The switches, the last run and the age of prices as counts. Database window only.
//                                                 kpm197: grading-room-on|-off: with a full queue up to 30 bets Kalshi has not settled wait one call for them.
//   /api/jobs?mode=grading-waits[-on|-off]       kpm198: closed bets without an ending, as counts by what the exchange last said, age, kind and times
//                                                 asked; the names set aside; questions and requests a day. On: old ones are asked about less often. No
//                                                 result is read. Database window only.
//   /api/jobs?mode=cents-missing                 kpm189: how many cents the bets with a chance of ours lack for a card, split into the gap between the
//                                                 prices, the fee, the rule's room, our range and our lead over the price. Means and counts, no switch. Database window only.
//   /api/jobs?mode=board-asks[-on|-off]           kpm194: the half-hourly run keeps the soonest question's name of seven Kalshi series and asks for their
//                                                 prices in one request: the switch, the saving by day, and the run's requests by step. Database window only.
//   /api/jobs?mode=buys-traced                   kpm195: every BUY on the boards and every row of Best bets followed to its stored question, rule and price:
//                                                 counts by kind, exchange and fault, and (kpm197) each BUY with a fault by name, with the figure and the two
//                                                 values that differ; no result of a bet. Never call it from a job with a public log. Database window only.
//   /api/jobs?mode=buys-traced-keep              kpm197: the same look each half hour, counts only, kept 30 days (buy_traces) for Data status.
//   /api/jobs?mode=pairs-funnel                  kpm191: pairs of bets on two exchanges, step by step to "under $1 after both fees and for sale", and what
//                                                 they would leave. Counts and sums of stored rows, no switch, used by nothing. Database window only.
//   /api/jobs?mode=card-twins                    card12: how many open game bets are one bet on both exchanges, and how many cards had such a twin. Counts only, no switch.
//   /api/jobs?mode=poly-spreads                  kpm184: how Polymarket writes its open game bets, whose point spread each is by its own rule, and how
//                                                 many would have a chance of ours or a card. Counts only, no switch, used by nothing. Database window only.
//   /api/jobs?mode=card-ends[-on|-off]            card33: how a bet ends in plain words on its card: the switch, and what the cards of now would say.
//                                                 Database window only.
//   /api/jobs?mode=card-first[-on|-off]           card34: three sentences for a first visit above the bet cards, and the looks that go with them: the switch
//                                                 and the words. Database window only.
//   /api/jobs?mode=card-line[-on|-off]            card45: one line on the site's pages while a practice card is open: the switch and its words. Database window only.
//   /api/jobs?mode=card-when[-on|-off]            card42: per kind of bet card the day it is judged, rows so far and needed, the pace, and what each
//                                                 answer changes: read-only counts of rows, and the switch. No result is read. Database window only.
//   /api/jobs?mode=card-find[-on|-off]            card44: every bet card kept as it was first shown, the list of old cards and the record of the
//   /api/jobs?mode=card-keep-on|-off              made-up $100: both switches and counts of rows. card-keep only keeps; card-find also shows. Database window only.
//   /api/jobs?mode=whole-rules[-on|-off]          kpm177: what the exchange's rule says on overtime, a tie, a move, a call-off or someone who does
//                                                 not play: the switch, and counts per kind of bet of rules cut by us and read whole, some
//                                                 seconds a call: ask again until done is true (fresh=1 begins anew). No request is added.
//                                                 Database window only.
//   /api/jobs?mode=late-bets                      kpm174: the clock's one call in minute 12 of a half hour (rt-clock.mjs): the exchanges' lane when
//                                                 no run of it began, or a read by name once Kalshi's own pause is over. Both off until
//                                                 late-bets-on&what=start|pause (off: late-bets-off). Lanes' window (13 minutes) only.
//   /api/jobs?mode=own-checks                     kpm175: read-only, requests to Kalshi and refusals by who asked (our live check, visitors,
//                                                 jobs), nine days, and every caller of the last day. own-checks-on lets five boards answer
//                                                 our own live check from the stored copy (off: own-checks-off).
//   /api/jobs?mode=politics-by-name[-on|-off]     kpm178: counts of how page loads read the Politics prices (the walk of Kalshi's list, or the
//                                                 shown questions by name), and the switch. Asks nobody.
//   /api/jobs?mode=price-ages                     kpm182: read-only, how old the stored Kalshi prices are by the half hour they were read in, how
//                                                 much of it is lost half hours, and the day's refusals. Database window only.
//   /api/jobs?mode=lost-half-hours                algo35: read-only, 14 days of half hours without Kalshi's list, the age of the stored prices and
//                                                 the pages read to make them good. -on and -off with &what=catch-up|stand-in (both off).
//                                                 mode=clock-stand-in: the second clock asks whether it may start a missed run.
//   /api/jobs?mode=half-hours                     kpm174: read-only, the half hours of 14 days without a read of Kalshi's list, by cause, and
//                                                 the switches. Database window only.
//   /api/jobs?mode=kpm151-buys                    kpm151: read-only, what every BUY now on the two boards rests on, as counts;
//                                                 no ending of a bet is read. Database window only.
//   /api/jobs?mode=sig4-best-first-grade          sig4: read-only check of the Best buys report card's first grades (tiers,
//                                                 liquidity basis, unlabelled names, own-cost re-read); database window only.
//   /api/jobs?mode=sig4-value-lists               sig4: read-only, the kept Undervalued lists and the list each newest record
//                                                 read (2026-12-24-sig4-value-list-in-force); database window only.
//   /api/jobs?mode=sig4-si-change                 sig4: read-only, the short-interest change records and their dry-run grade
//                                                 (2026-12-24-sig4-si-change-forward); database window only.
//   /api/jobs?mode=sig5-picks-readiness           sig5: read-only, the Picks month-end's next window (amended deadline
//                                                 2026-12-24-sig5-picks-first-session-deadline), stage, refusals, rule
//                                                 flags stored and the collector's Picks notes; database window only.
//   /api/jobs?mode=sig5-si-change-grade[&dry=1]   sig5: grades the short-interest change records once at their 20th
//                                                 session, judges once from 2027-12-31 (si-change-grade.yml); dry=1
//                                                 writes nothing; database window only.
//   /api/jobs?mode=ratings6-insider-grade[&dry=1]    ratings6: the insider-cluster forward record's grader
//                                                 (2026-12-22-ratings5-insider-cluster-forward; kv ratings6-insider-record).
//   /api/jobs?mode=learn2-laggard-grade           learn2: grades each list 120 sessions on against SPY, keeps the live record
//                                                 (kv learn2-laggard-record) and judges once when due; write window only.
//   /api/jobs?mode=models3-tie-void[&write=1]   models3: the one NFL tie row graded a miss before the tie rule, voided by
//                                                 that rule (owner YES 2026-12-25); dry unless write=1, idempotent; database window.
//   /api/jobs?mode=models3-check                 models3: read only. The tie void's plan, the late Props injury rows, wx-ens-v1's
//                                                 rows, the buy records' first grade sessions and the swing/spark misses.
//   /api/jobs?mode=models4-check                 models4: read only. The Weather rows' observation trail by day, the Props rows
//                                                 written from a current season record, the Explosive records' chart counts.
//   /api/jobs?mode=models5-check                 models5: read only. The Props rows' season copy and repeat pairs by write day,
//                                                 inj-props-v1/v2 and both late kinds, weak3's recalibration rows, Weather challengers.
//   /api/jobs?mode=models6-check                 models6: read only. The forward weather log's voices and shifted figures by
//                                                 climate date, the collector's forward notes, the current-record Props rows.
//   /api/jobs?mode=sig6-on-time                   sig6: read-only, each buy-side forward record's slots against the cut-off
//                                                 before the session or month its grade starts from, and session slots dated
//                                                 on a day with no session (2026-12-24-sig6-monthly-on-time); database window only.
//   /api/jobs?mode=sig6-liquidity                 sig6: read-only, the newest session's stock BUYs by liquidity and its basis
//                                                 (usual, session, marketstack), in and out of the nightly scan; database window.
//   /api/jobs?mode=sig7-check                     sig7: read-only, the newest session's one-class-per-company drops (the stored
//                                                 SEC ticker list's size and reach) and the $1B+ scan BUYs by liquidity basis, with
//                                                 what Marketstack's stored figure makes of the unknown ones; database window.
//   /api/jobs?mode=learn1-ratings                 learn1: every scanned stock's winners and losers rating (the shipped model,
//                                                  src/lib/learn/wl-model-results.ts) into kv learn1-ratings and the forward record
//                                                  (estimates kind learn1-wl-day), once per stored session; write window only
//                                                  (learn1-ratings.yml).
//   /api/jobs?mode=proof-digest[&force=1]        the weekly digest (proof-digest.server.ts; proof-digest.yml, Sundays): written
//                                                  once per week into kv "proof-digest:<Sunday>" in the write window only;
//                                                  the answer is content-free. force=1 writes last week's if it is missing.
//   /api/jobs?mode=bets5-verdicts                 writes each BUY verdict on a Kalshi or Polymarket market once, grades the written
//                                                 ones from bet_results and keeps the record in kv (register 2026-12-14-bets5-
//                                                 verdict-forward; bets5-verdicts.yml, twice an hour; write window only; store only).
//   /api/jobs?mode=bets7-history                 bets7: judges 2026-12-20-bets7-history-v2-backtest and -time-decay-backtest once
//                                                 (kv bets7-history-v2-judged) and keeps the history gate's cells (kv bets7-
//                                                 history-v2) for the boards; bets7-history.yml; write window only; store only.
//   /api/jobs?timing=value-board[&venue=kalshi|polymarket|both]   tabs16: read only. One full read of a bets board with each
//                                                 read's time, and the timings of the kept board pages show. No outside host.
//   /api/jobs?nfl=clv                           accuracy2: read only. The NFL forward figures' closing-line value (nfl-clv.ts).
//   /api/jobs?bets=record[&keys=bets5,bets6,...][&full=1][&breakdown=0]   bets8: read only. The kept bets records (kv
//                                                 bets5-verdict-record, -judged, bets6-ladder-record, bets7-history-v2,
//                                                 -judged, bets8-forward-record) and the graded verdicts grouped by exchange,
//                                                 kind, subject, price band and hours to close. Touches no outside host.
//   /api/jobs?bets=grading-backlog[&venue=kalshi|polymarket][&limit=N]   audit13: read only. Each bet /api/health counts as
//                                                 waiting on this site's grading, its records' closes, the grading queue's
//                                                 memory and why the queue would or would not take it (grading-backlog.server.ts).
//   /api/jobs?bets=mark-fill                     learn7: read only. The described-only mark-fill study (bets-mark-fill.ts): paper
//                                                 quotes at the mark filled by the stored tapes, held to settlement after the
//                                                 maker fee, by exchange and price band. Touches no outside host.
//   /api/jobs?bets=mark-fill-floor               bets11: read only. The same fills re-read with a coin-flip floor on the error
//                                                 of a cell where every market settled one way (bets11-mark-fill.ts).
//   /api/jobs?mode=media6-features              each asset's news sentiment features as of now (level, 24-hour change,
//                                                  surprise against its own 30 days, buzz, driving headlines) into
//                                                  entity_sentiment_features, once a day, write window only (media6-features.yml;
//                                                  media6/entity.server.ts). Store only.
//   /api/jobs?media6=features&at=ISO[&kind=K]    every asset's newest feature row KNOWN by that time (known_at <= at), for
//                                                  a model's training or scoring (learn1); database window only.
//   /api/jobs?media6=status                       the features job's last run (kv media6-features-state).
//   /api/jobs?mode=bets-hot                       re-reads the 100 most traded open bets of each exchange once (one request per
//                                                  exchange) into bet_snaps (src 'hot'), inside the write window only (the
//                                                  first step of bets-grade.yml; betsnext2 stage E). The stored list is unchanged.
//   /api/jobs?mode=pair-quotes[&dry=1|&status=1]  kpm1: the Kalshi side of the questions both exchanges list, re-read in at
//                                                  most two requests (100 a day, its own cap) into kv bets-pair-quotes, which
//                                                  the board lays over older stored quotes. dry=1 asks and reports but keeps no
//                                                  quote; status=1 asks nothing. Off until ?mode=pair-quotes-on (-off ends it).
//   /api/jobs?mode=catch-all-rules               kpm2: which stored Kalshi catch-all rules the lock-in test accepts (a count).
//   /api/jobs?mode=rule-terms                    kpm4: how many stored rules say who decides, a tie, a called-off event and the rest,
//                                                  by exchange, and where names or matched rules disagree (counts, a few examples). kpm5: &pairs=1 adds every matched pair
//                                                  with its difference, its kind and both stored rules, and how many rows of each record of pairs hold each kind (ids only, no result).
//   /api/jobs?mode=reading-plan[-on|-off]          kpm2: the switch of the Kalshi reading plan (reading-plan.ts), off until -on:
//                                                  the bets-hot re-read passes over markets known to be over. Asks nothing.
//   /api/jobs?mode=alerts-send                    each family member's alerts written to their private outbox, and the ones
//                                                  their settings send at once pushed outside their quiet hours (reach,
//                                                  nextlevel bet 2; alerts-send.yml; database window only; counts only).
//   /api/jobs?mode=sec-filings-on|sec-filings-off switches the SEC filing-history backfill (history/sec-filings.server.ts; off
//                                                  until the owner decides).
//   /api/jobs?mode=ftd-on|ftd-off                 switches the SEC fails-to-deliver reader (history/ftd.server.ts; off until the owner decides).
//   /api/jobs?datafound=j5                        runs a registered stage C study from the store; kept in kv datafound-study:<id>. j1 is closed (audit33): its rows are not aligned.
//   /api/jobs?datafound=j1-stored|j5-stored       reads what such a run left behind, or null if there was none. Runs nothing.
//   /api/jobs?mode=features-on|features-off       switches the shared feature table's nightly writer (features/write.server.ts).
//   /api/jobs?mode=src5-gate-settle&dry=1|&write=1  free sources round 5: Kalshi's own settlement fields for the props
//                                                  gate's units that settled neither yes nor no, at most 4 requests through
//                                                  the Kalshi queue; dry=1 stores nothing, write=1 keeps kv src5-gate-settlements.
//   /api/jobs?mode=src5-event-candles-probe&dry=1  at most 3 Kalshi event-candle requests compared with the gate's
//                                                  frozen rungs, nothing stored (register 2026-12-25-src5-event-candles-same-quote).
//   /api/jobs?mode=src5-event-candles-on|off      the freezer's event-candle switch (off until that probe passes).
//   /api/jobs?mode=models7-gate-freeze&dry=1|&write=1  prediction models round 7: the props gate's model and b, fitted on
//                                                  the LEARN units only (register 2026-12-25-models7-props-gate-freeze-trigger);
//                                                  dry=1 prints b, n and the hash and stores nothing; write=1 keeps kv
//                                                  props-gate-frozen once and refuses if it exists. This site's store only.
//   /api/jobs?mode=bp3-check                      beat the price round 3: read only. props-book-v1's and props-count-v1's Props
//                                                  rows by write day, source (sportsbook line or game line) and silent reason,
//                                                  and the history scale's spread (registers 2026-12-26-bp3-props-book-forward
//                                                  and -props-count-forward). Counts only, no outcome.
//   /api/jobs?mode=bp4-check                      beat the price round 4: read only. The settlement-day Weather rows by climate
//                                                  date and hour and their silent reasons, the btc15 rows' Kalshi quotes by day
//                                                  and why one is missing, and the Climate rows' own chance by write day
//                                                  (registers 2026-12-26-bp4-weather-settlement-day-forward and -btc15-exchange-
//                                                  quote-forward). Counts only, no outcome.
//   /api/jobs?mode=models8-exam-check             prediction models round 8: read only. The props gate's exam units read so far
//                                                  by week and stat, built, priced, waiting for an injury report and left out by
//                                                  reason, placebo coverage, the freezer's pace, one hash over every chance
//                                                  (register 2026-12-26-models8-props-gate-exam-reader). Scores nothing.
//   /api/jobs?mode=models9-gtemp                  prediction models round 9: read only. The open KXGTEMP event's contracts, their
//                                                  rule text and the series' settlement sources (three Kalshi requests through
//                                                  the site's paced queue), and what gtemp-ytd-v1 makes of them from the kept
//                                                  GISTEMP and ERA5 copies (register 2026-12-26-models9-gtemp-ytd-forward).
//                                                  Writes nothing; database window only.
//   /api/jobs?mode=models9-check                  prediction models round 9: read only, store only. The Weather rows from 12-25
//                                                  by write day and city with wx-nws-v1 / wx-ens-v1 spoken and their stored silent
//                                                  reasons, and the KXGTEMP rows with gtemp-ytd-v1 by write day. Counts only.
//   /api/jobs?mode=algo1-dry                     the learning engine round 1: read only. One night's history scan printed in
//                                                  full (gap table, calibration, top-10 weakness cells, drift flags, the
//                                                  candidate search and its proposals); writes nothing.
//   /api/jobs?mode=algo1-run                     the engine's nightly write (no workflow yet): one algo_nightly row and the
//                                                  proposals upserted, once a UTC night, only when kv algo-engine is on.
//   /api/jobs?mode=algo1-check                   read only, counts only: nights stored, the newest night's counts,
//                                                  proposals by status, the switch.
//   /api/jobs?mode=algo-engine-on|algo-engine-off  the engine's switch (off by default).
//   /api/jobs?mode=algo1-dry&partial=1            algo2: the dry scan with today's rows kept in the drift read.
//   /api/jobs?mode=algo2-check                   the learning engine round 2: read only, counts only. The nightly trigger
//                                                  (newest night, kv feed:algo-engine), the registered learning rule's stored
//                                                  updates and blend counts, crowd rows past due without a grade, and the
//                                                  climate-report store behind the rain challengers.
//   /api/jobs?mode=algo2-rule-dry                the learning rule's update for tonight, computed and not written.
//   /api/jobs?mode=algo2-nightly                 the collector's "algo engine" step by hand (once a UTC night from 00:30Z,
//                                                  only while kv algo-engine is on).
//   /api/jobs?mode=algo3-dry                     the learning engine round 3: read only. Tonight's closing line value block
//                                                  (close per contract, CLV of ours and of each registered challenger,
//                                                  the history agreement), the skeptic's verdict on every proposal and the
//                                                  edge labels, computed and not written.
//   /api/jobs?mode=algo3-check                   read only, counts only: nights carrying the algo3 block, proposals by
//                                                  skeptic verdict, forward crowd rows since 2026-12-28.
//   /api/jobs?mode=e2e12-check[&asOf=ISO]       data end to end round 12: read only. The climate-report store's trace: its
//                                                  refusal record (hosts, time, status), the last good list read, the request
//                                                  tally around the record, and per station the finished days held (by source,
//                                                  and held before asOf), newest report and month-to-date day.
//   /api/jobs?mode=e2e12-acis-dry               one ACIS request per climate-store station and one NOAA NCEI request, each
//                                                  compared with the stored climate reports (exact-match shares); nothing stored.
//   /api/jobs?mode=e2e12-acis-on|e2e12-acis-off  the ACIS rain feed's switch (register 2026-12-27-e2e12-climate-store-acis-feed;
//                                                  off until the dry read is clean).
//   /api/jobs?mode=bp11-correction-dry          Weather's 21-day station correction made both ways (the store's days, and with
//                                                  ACIS on days without a climate report), and how often ACIS equals the
//                                                  report; one previous-runs request a station, nothing stored.
//   /api/jobs?mode=bp11-correction-check        read only, store only: its switch, the days held per station, rows by source.
//   /api/jobs?mode=bp11-correction-on|bp11-correction-off  its switch (register 2026-12-27-bp11-weather-correction-acis-input;
//                                                  off until the dry read is clean).
//   /api/jobs?mode=weak48-acis-dry              read only, store only: how often ACIS and the final climate report give the same
//                                              daily figure at the forward weather log's stations. Counts; settles nothing.
//   /api/jobs?mode=bp12-check                   read only, store only: the blend-centred challenger on Denver's and
//                                                  Philadelphia's rows, whether the two bulletin copies agree, and the
//                                                  first count of rows whose correction used ACIS days. Counts only.
//   /api/jobs?mode=bp13-map                     read only, store only: per market family, whether we make our own chance, the
//                                                  gate it must pass, tonight's counts, and how likely a good or a useless
//                                                  forecast is to pass by the gate's date. No result of an open record.
//   /api/jobs?mode=bp15-cbb-dry[&go=1]          CollegeBasketballData (reader switched off): the owner's three one-call
//                                                  checks, at most once a UTC day: counts, dates, status words and names,
//                                                  never a rating. It keeps its own private copy (algo13). Without
//                                                  go=1 it asks nothing and prints the shared month's budget.
//   /api/jobs?mode=algo13-cbb-fit[&go=1]        the college basketball curve's home edge and scale, fitted once ever on last
//                                                  season (two calls, only after the dry reads allow it). Without go=1 it asks
//                                                  nothing and says whether it may; afterwards it prints the kept result.
//   /api/jobs?mode=algo4-dry                     the learning engine round 4: read only. Tonight's search with the cuts it
//                                                  skips as repeats, closing line value v2 (Props, every stored price), which
//                                                  contracts have no close, and the conformal intervals with their coverage on
//                                                  held-out history, computed and not written.
//   /api/jobs?mode=algo4-check                   read only, counts only: nights carrying the algo4 block, props-offline rows,
//                                                  forward counts of closing line value v2.
//   /api/jobs?mode=algo5-dry                     the learning engine round 5: read only. Which stored input our chances do not
//                                                  use separates our misses tonight (names and counts), and the stock BUY
//                                                  forward records as they stand, computed and not written.
//   /api/jobs?mode=algo5-check                   read only, counts only: nights carrying the algo5 block, the stock records.
//   /api/jobs?mode=test-days                      audit33: read only: the readings nothing starts by itself with their day and call, and the
//                                                 tests whose day passed with no answer written down. No answer is read.
//   /api/jobs?mode=props-gate-decide[&go=1]       audit33: decides the props gate once, from 2027-02-16 10:00 UTC (audit33/gate-decision.server.ts);
//                                                 without go=1 only counts. Refuses before that day without reading anything.
//   /api/jobs?mode=outside-history-rest[&go=1]    audit34: scores the two readings kept beside the outside view's history, once
//   /api/jobs?mode=models4-props-read[&go=1]      audit34: our prop chance from a current record against the price, once
//   /api/jobs?mode=models4-weather-read[&go=1]    audit34: are the evening's temperature readings on the rows, and did their trend
//                                                 say which way we missed, once
//   /api/jobs?mode=buys-map[&go=1]                audit34: where BUYs go wrong (kpm151), each kind once. All four: counts only
//                                                 without go=1, and no ending is read while an open test holds the contracts.
//   /api/jobs?mode=algo10-calendar[&year=2027]    the learning engine round 10: every look the register names in a year, by date,
//                                                  with rows so far, rows needed and the chance it is ready. Read only.
//   /api/jobs?mode=looks[&dry=1][&id=<entry>]     the learning engine round 11: every look the site can read, by date, or one
//                                                  register entry's. Counts until due, then read once and kept; dry=1 writes
//                                                  nothing. The three algoN-looks below answer their own part of it.
//   /api/jobs?mode=algo9-looks[&dry=1]            the learning engine round 9: the looks of the morning Weather chance, against our
//                                                  first write and after fees (both from 2027-03-31). Counts until due, then once.
//   /api/jobs?mode=algo21-on|algo21-off&id=<entry>  the learning engine round 21: the switch of a judge built off. Off: it
//                                                  counts only. On: it reads its test once, at its count or day.
//   /api/jobs?mode=algo29-on|algo29-off&what=record|show  our own chance on NFL and NHL games, both off until switched on.
//                                                  record: keep the scores and write the chances; show: the line on a bet's row.
//   /api/jobs?mode=algo29-status                  read only, counts only: rows, games, BUYs written and how old score and price were.
//                                                  &what=late: BUY rows on NFL and NHL games made after a known start, by series, with games.
//   /api/jobs?mode=kpm158-on|kpm158-off&what=record|show  our own chance on daily Bitcoin and Ether questions, both off until switched
//                                                  on. record: work out and keep the chances; show: the sentence on a bet.
//   /api/jobs?mode=kpm158-status                  read only, counts only: questions read, left out and why, chances and their age, rows, MB.
//   /api/jobs?mode=kpm166-on|kpm166-off&what=record|show|call  the bookmakers' line on every game of the lists the site reads anyway, all off
//                                                  until switched on. record: keep, match and write the lines; show: the sentence on a
//                                                  bet; call: the outside kind of BUY from such a line, under the present rule.
//   /api/jobs?mode=kpm166-status                  read only, counts only: questions at each gate, lists, leagues, rows, MB.
//   /api/jobs?mode=algo26-starts[&record=<name>][&from=day&to=day]  read only, times only: rows of each forward record on games written over an
//                                                  hour before the start, within it, after it, or with no start on record.
//   /api/jobs?mode=algo27-prices[&what=buys][&after=<id>]  read only, times only: every daily price on a Kalshi game (or the boards'
//                                                  BUY rows) against the game's start, in parts: call again with after=<next> until done.
//   /api/jobs?mode=algo28-starts[&what=late][&after=<id>]  read only, times only: where known starts come from, the exchanges' other
//                                                  times beside them and the ages of the prices behind new BUYs; what=late:
//                                                  the boards' BUY rows made after a known start, by league and time since it.
//   /api/jobs?mode=algo14-check                   read only, store only: the days the two kept blend bulletins begin with, and whether
//                                                  four kept answers exist, their dates and counts. Never a verdict or result.
//   /api/jobs?mode=algo17-dry                     read only, store only: whether the alarm for our own chance getting worse would
//                                                  be on, per family, since when and on how many contracts. Changes nothing.
//   /api/jobs?mode=algo9-check                    read only: morning Weather rows by day, and the rungs kept on the Props rows.
//   /api/jobs?mode=src21-dry&feed=bea|canada|news&dry=1   one read of a replacement source; stores nothing.
//   /api/jobs?mode=src21-on|src21-off&feed=...    the switch of that source (off until its dry read is clean).
//   /api/jobs?mode=src21-compare[&dry=1]          Marketstack beside the stored Yahoo closes, counts and gaps from the store:
//                                                  dry=1 works it out and stores nothing, without it the kept result.
//   /api/jobs?mode=src21-compare-on|-off          whether the nightly reconciliation keeps that result (off by default).
//   /api/jobs?mode=history-fills&dry=1|&run=NAME[&after=SYM][&all=1]   sig24: the sessions the long price history lacks, from
//                                                  closes already stored (sig24/history-fills.server.ts); -undo&run=NAME,
//                                                  -on, -off and -check beside it; -screener&dry=1|&run=NAME and
//                                                  -screener-undo&run=NAME for the Screener's packs. Store reads only.
//   /api/jobs?mode=voices-dry&feed=mastodon|lemmy|speeches|writing&dry=1   sent1: one read of a new source; stores nothing, prints
//                                                  counts and no words of a post.
//   /api/jobs?mode=voices-on|voices-off&feed=...  sent1: the switch of that source (off until its dry read is clean).
//   /api/jobs?mode=voices-lot&feed=mastodon|lemmy[&seed=]  sent1: 200 pairs of a post's words and its subject, for our own
//                                                  hand reading only: never into the repository, a log or an artifact.
//   /api/jobs?mode=fear-lines-dry                 sent4: the lines of fear and big traders' bets as the page would show them, and
//                                                  the markets without a price before; read only.
//   /api/jobs?mode=fear-lines-on|fear-lines-off   sent4: show them on the Sentiment tab (off by default).
//   /api/jobs?mode=read-samples[&source=...]      read1: read only: which raw answers are kept for the second reader; with a source, that answer.
//   /api/jobs?mode=read-samples-on|-off           read1: keep one answer of each source that has none (off by default; no request of its own).
//   /api/jobs?mode=mood-days-check                sent5: read only, counts only: the days kept of bitcoin fund money and of the coins'
//                                                  options gauge, the survey months noted, and their room.
//   /api/jobs?mode=mood-days-on|mood-days-off     sent5: keep them (off by default; no request of its own).
//   /api/jobs?mode=mood-days-dry                  sent5: the Sentiment tab's lines with the four new ones; read only.
//   /api/jobs?mode=mood-days-lines-on|-off        sent5: show those four (needs fear-lines on as well).
//   /api/jobs?mode=mood-days-positions            sent5: read only: weekly futures positions to the end of 2022, for scripts/sent5-count.mjs.
//   /api/jobs?mode=survey-sheets-dry&dry=1        sent6: one read of the New York Fed's survey workbook (the file the site reads once a
//                                                  day): its sheets' names, counts and headings. Stores nothing, hands out no reading.
//   /api/jobs?mode=said-check                     sent7: read only, counts only: speeches and articles held, and the pieces a line rests on.
//   /api/jobs?mode=said-dry                       sent7: the lines of What central banks said as a page would show them; stores nothing.
//   /api/jobs?mode=said-lines-on|said-lines-off   sent7: show them (off by default; no request).
//   /api/jobs?mode=managers-survey-dry&dry=1      sent7: one read of Eurostat's table of managers' answers; no value printed, nothing stored.
//   /api/jobs?mode=one-reading-dry                sent8: the one short reading a market as a page would show it; store reads only, nothing written.
//   /api/jobs?mode=one-reading-on|one-reading-off sent8: show it, with the other lines behind "Show me more" (off by default; needs fear-lines on).
//   /api/jobs?mode=managers-survey-on|-off        sent7: read it once a day and show its two lines (needs said-lines on as well).
//   /api/jobs?mode=voices-check                   sent1: read only, counts only: what is held, the clock check, the privacy rule.
//   /api/jobs?mode=src22-dry&feed=stations|positions&dry=1   one read of a new source; stores nothing.
//   /api/jobs?mode=src22-on|src22-off&feed=...    the switch of that source (off until its dry read is clean).
//   /api/jobs?mode=src22-check                    read only, counts only: rows held by the two sources and times out of order.
//   /api/jobs?mode=algo8-looks[&dry=1]            the learning engine round 8: the looks of 2027 (props-shape-v1 from 02-17, the
//                                                  Weather shadows and their family from 03-31). Counts until due, then once.
//   /api/jobs?mode=algo8-check                    read only: nights carrying the algo8 block, and Weather rows with a run age.
//   /api/jobs?mode=algo8-runs-dry&dry=1           one read of the Weather models' run times; stores nothing.
//   /api/jobs?mode=algo8-runs-on|algo8-runs-off   the switch of that two-hourly reader (off until the dry read is clean).
//   /api/jobs?mode=algo7-looks[&dry=1]            the learning engine round 7: the January 2027 looks of bp9's and bp8's Props
//                                                  tests. Counts until one is due, then that look read once and kept.
//   /api/jobs?mode=algo6-dry                     the learning engine round 6: read only. buys7's record in the watch, stock
//                                                  records whose stored company figures cannot be right, which kinds of idea
//                                                  have passed; computed and not written.
//   /api/jobs?mode=algo6-air-dry&dry=1           one read of GFS rain and wind for the Weather stations; stores nothing.
//   /api/jobs?mode=algo6-air-on|algo6-air-off    the switch of that six-hourly reader (off until the dry read is clean).
//   /api/jobs?mode=algo6-check                   read only: nights carrying the algo6 block, and that watch as it stands.
//   /api/jobs?mode=bp-scoreboard[&group=Props]    beat the price round 2: read only. The site's own shown chance against the price
//                                                  per group (first crowd row per contract, graded): Brier, log loss, the gap
//                                                  with its day-clustered interval and t, the Murphy split, halves, and cuts by
//                                                  stat or station, hours left, price band and disagreement (register
//                                                  2026-12-26-bp2-scoreboard-read). Never a forward challenger's field.
//   /api/jobs?mode=sig17-scorecard                signals round 17: read only. The weekly progress scorecard: per crowd group per
//                                                  ISO week our shown chance against the price on graded rows (closed with no
//                                                  yes or no counted, never scored), btc15 counts only, every judged register
//                                                  entry with its verdict and date, the rest as waiting until their dates
//                                                  (register 2026-12-27-sig17-weekly-scorecard-read). Never a forward challenger's field.
//   /api/jobs?mode=bp5-check                      beat the price round 5: read only. Weather rows by write with wx-nws-v1, wx-ens-v1
//                                                  and nbm-centre-v1 counts and silent reasons; Economy rows by basis and why
//                                                  no own chance; the kept NBM bulletin copy and its switch. Counts only.
//   /api/jobs?mode=bp5-nbm-dry&dry=1              one read of NOAA's blend station bulletin (noaa-nbm-grib2-pds) for the
//                                                  board's seven stations, printed, nothing stored (bp5/nbm-read.server.ts).
//   /api/jobs?mode=bp5-nbm-on|bp5-nbm-off         the once-a-day bulletin reader's switch (off until the dry read is clean).
//   /api/jobs?mode=bp9-check                      beat the price round 9: read only. The blend bulletin's due rule, the late-news
//                                                  cell's units and price moves (settlements only at a registered checkpoint),
//                                                  which of our chances moved across inactives, and the practice status rows.
//   /api/jobs?mode=bp8-check                      beat the price round 8: read only. props-role-q-v1's Props rows by write day
//                                                  (stamped, spoke, touched by a Questionable teammate, move from props-role-v1),
//                                                  silent reasons (bp8/check.server.ts). Counts and our own chances only, no outcome.
//   /api/jobs?mode=bp7-check                      beat the price round 7: read only. The store-only Props news rows (right after
//                                                  inactives, after a newer report copy), the price's and our chance's move across
//                                                  inactives, and the Props rows' news flags by day (bp7/check.server.ts). Counts only.
//   /api/jobs?mode=src7-check                     sources round 7: read only, counts only. Graded first rows per group and due
//                                                  day (crowd, the more-stations Weather record, btc15), the wx-more rows by
//                                                  write day and series, the research NBM series per station, and which Kalshi
//                                                  temperature and NFL series the bets board's stored snaps hold.
//   /api/jobs?mode=src7-wx-more-dry&dry=1         one board read of the nine more Kalshi temperature series (the Weather page's
//                                                  own reader), printed per series; no row, no kept copy (src7/write.server.ts).
//   /api/jobs?mode=src7-wx-more-on|off            the "weather more" step's switch (off until the dry read is clean).
//   /api/jobs?mode=sig23-check                    read only, counts only: the coin, commodity and currency reading records' days,
//                                                  names and readings (sig23/record.server.ts); never how a price moved.
//   /api/jobs?mode=sig23-dry&dry=1                five daily charts and the stored lists, printed; nothing is written.
//   /api/jobs?mode=sig23-on|off                   the "readings record" step's switch (off until the dry read is clean).
//   /api/jobs?mode=sig23-describe                 refuses before 2027-12-31; then each year end is worked out once and kept.
//   /api/jobs?mode=bp2-check                      read only: props-role-v1's rows by write day, silent reasons and ratio spread
//                                                  (register 2026-12-26-bp2-props-role-forward). Counts only, no outcome.
//   /api/jobs?mode=src6-exam-injuries&dry=1       free sources round 6: one read of nflverse's injuries file (github.com, the
//                                                  pacer), nothing stored: the completed exam weeks it would keep, and weeks
//                                                  13 to 15 against the committed lists (register 2026-12-26-src6-props-exam-
//                                                  injury-site-read; passes at most 2 team-weeks differing). Refused before the freeze.
//   /api/jobs?mode=src6-exam-injuries-on|off      the "nfl injury" step's weekly exam read (kv src6-exam-injuries; off until the dry read passes).
//   /api/jobs?mode=src6-exam-injuries-check       read only: the site's kept exam weeks, the switch, the due rule and the
//                                                  union the exam reader uses. No request.
//   /api/jobs?mode=src1-probe&dry=1             free sources round 1: one read of each new source (Chicago Fed labour
//                                                  table, Sleeper's add list, RocketLaunch.Live's next five), parsed and
//                                                  printed, nothing stored; database window only (src1.server.ts).
//   /api/jobs?mode=src1-on|src1-off               switches that round's readers (off until the probe has answered once).
//                                                  &only=cflmi,sleeper re-probes or switches on just those sources (src2).
//   /api/jobs?mode=src2-probe&dry=1             free sources round 2: the NWS product types, MAV's locations and one
//                                                  GFS MOS bulletin, parsed and printed, nothing stored (src2.server.ts).
//   /api/jobs?mode=src2-on|src2-off               switches that round's GFS MOS reader (off until the probe is ok).
//   /api/jobs?mode=src4-gate-probe&dry=1        free sources round 4: Kalshi's archive cutoff, one archived event's
//                                                  markets and one market's hourly candles for the props gate, at most 3
//                                                  requests through the Kalshi queue, nothing stored (src4/gate-archive.server.ts).
//   /api/jobs?mode=src4-gate-on|src4-gate-off     switches the props gate's archive reads (off until the probe is ok).
//   /api/jobs?mode=src4-check&dry=1             counts only: the gate's events and units by source, and the Sleeper
//                                                  pre-kickoff record's counts and cells; asks nothing.
//   /api/jobs?mode=marketstack-on|marketstack-off switches the Marketstack step (marketstack.server.ts; paid plan, hard
//                                                  stop at 97,000 requests a month counted in api_quota).
//   /api/jobs?marketstack=probe                   at most 8 requests that say what the key can do; facts only kept.
//   /api/jobs?marketstack=run                     one pass with a call to itself: up to 240 s and as many requests as
//                                                  that time allows at 150 a minute (marketstack.yml calls it every 30 minutes).
//   /api/jobs?marketstack=status                  the health block: used / allowed, lanes, listings, accuracy, probe.
//   /api/jobs?marketstack=plan&name=basic|professional|business   which plan the cap is 80% of (never above 97,000).
//   /api/jobs?marketstack=cost&name=symbol|request                 how a request for several symbols is counted.
//   /api/jobs?marketstack=step&name=directory|eod|history|misc|accuracy|fill|realtime&on=1|0   one part on or off.
//   /api/jobs?runs=graders                        weak5: the Kalshi graders' notes of the last 48 hours by cause (clean, wait,
//                                                  followed, fault) and the runs where two or more stopped (reads only).
//   /api/jobs?runs=failures                       weak3: the collector runs of the last 48 hours that failed for a new reason
//                                                  (standing refusals left out), each with its step and note. Reads only.
//   /api/jobs?timing=stock|calendar|kalshi|polymarket|today|congress[&symbol=AAPL]   tabs26: what the page's stored reads cost: each
//                                                  loader's time, statements, rows and bytes. Reads only, no outside
//                                                  request, database window only (timing=value-board: the plays board).
//   /api/jobs?outside=asof&before=ISO[&series=coinmetrics:CapMVRVCur|...][&ids=BTC,ETH]   the outside as-of store
//                                                  (sources2 round 2): newest vintage known at or before `before`.
//   /api/jobs?marketstack=asof&before=ISO[&series=intraday-1min|index|bond|commodity][&ids=A,B]   the stored as-of
//                                                  series for models: only rows known at or before `before`.
//   /api/jobs?clock=dry|moves|status              earn3: the stored SEC times: how many rows are right, late or without the
//                                                  SEC's text; how many papers of each kind change session. Reads only.
//   /api/jobs?clock=closes                         audit32: at which hour the site's own stored prices stood nearest to each
//                                                  stored daily close of currencies, coins and futures. Reads only.
//   /api/jobs?catalysts5=days&part=N[&late=1]     the events of 400 US listings by day, without a price, on the right
//                                                  clock (late=1: as read before), for a study run again (earn3).
//   /api/jobs?clock=mend|undo[&again=1]           rewrites those times from the SEC's text, a chunk at a time, on from where
//                                                  the last call stopped; undo puts the late ones back.
//   /api/jobs?cause=probe[&go=1]                  cause1: how far back the news feed goes: 18 requests, once, for times, numbers and
//                                                  tickers, and whether past minute prices answer. Without go=1 it asks nothing and says what it would ask.
//   /api/jobs?mode=cause-news-on|off              cause1: past headlines around the days drawn by lot (off by default).
//   /api/jobs?mode=cause-news-days-on|off         cause1: whole days after those, newest first (off by default).
//   /api/jobs?cause=status|run|clock              cause1: counts; one run of the reader (cause-news.yml); the proof of the times.
//   /api/jobs?cause=part[&after=UNIT]             cause1: the kept windows WITH headlines, 100 at a time, gzipped, for our own
//                                                  research only: never into the repository, a log or an artifact.
//   /api/jobs?mode=cause-minutes-on|off           cause2: past minute prices around days drawn by lot (off by default).
//   /api/jobs?cause=spread                        cause2: do story times gather after the half hour, and how late are they
//                                                 beside our newswire and the SEC. Store only; counts and minutes.
//   /api/jobs?cause=minutes-enroll[&go=1]         cause2: POST the list of days (gzipped text); counts, with go=1 kept.
//   /api/jobs?cause=minutes-status|minutes-run    cause2: counts; one run of the reader (cause-minutes.yml).
//   /api/jobs?cause=minutes-part[&after=UNIT]     cause2: the kept numbers, 400 units at a time, gzipped, for our own study.
//   /api/jobs?mode=cause-papers-on|off            cause3: the companies' own news papers (8-K, not results), read last in line
//                                                  (off by default).
//   /api/jobs?papers=status|run                   cause3: counts; one run of the reader (cause-papers.yml).
//   /api/jobs?papers=enroll&list=drawn[&go=1]     cause3: counts the papers beside the days drawn in cause1 by subject and year;
//                                                  with go=1 it puts them on the reader's list. No request to the SEC.
//   POST /api/jobs?papers=enroll&list=all|lot[&go=1]  the same for a list of days sent as text, gzipped (at most 3 MB).
//   /api/jobs?papers=part[&after=NUMBER]          cause3: the papers read WITH their words, 500 at a time, gzipped, for our own
//                                                  research only: never into the repository, a log or an artifact.
//   /api/jobs?trends=status|build                 earn6: counts; what the "Company documents" page and the line on a stock page
//                                                  show, worked out from the store (company-trends.yml, once a weekday).
//   /api/jobs?trends=part[&after=CIK]             earn6: the kept first-filed figures, 500 companies at a time, gzipped.
//   /api/jobs?mode=company-figures-on|off         earn6: keep those figures from the SEC file already downloaded for each stock
//                                                  page; no request of its own (off by default).
//   /api/jobs?numbers=status|build[&dry=1]        earn8: counts; "What the numbers show", worked out from the store (company-trends.yml,
//                                                  once a weekday; dry=1 counts and writes nothing, also while it is off).
//   /api/jobs?numbers=part[&after=CIK]            earn8: the six more kept figures, 500 companies at a time, gzipped.
//   /api/jobs?numbers=industries                  earn9: how many companies can be read, by industry, now and a year before. Counts only.
//   /api/jobs?numbers=names[&year=YYYY][&after=]  earn10: how many kept report sentences of one year name another listed company, and
//                                                  beside which words. Counts only; writes nothing; 2023 and 2024 are refused.
//   /api/jobs?numbers=names&lot=1[&year=YYYY][&after=]  earn13: those sentences themselves, each with the first company it names, gzipped,
//                                                  for their readers; when `next` is not null ask again with after=.
//   /api/jobs?numbers=names-kept[&lot=1]          earn13: counts of the sentences kept from whole reports; lot=1 gives them, gzipped (from 2027-04-15).
//   /api/jobs?mode=report-names-on|off            earn13: keep the few sentences of each new report that name another listed company (off); shown nowhere.
//   /api/jobs?signs=status|build[&dry=1]          earn11: counts of late notices, withdrawn figures and the like by company; "Signs of
//                                                trouble in its papers", worked out from the store (numbers=build does it too).
//   /api/jobs?signs=lot&sign=doubt|weak           earn11: stored sentences for the readers of part two, gzipped.
//   /api/jobs?mode=company-signs-on|off           earn11: show those signs (off by default; needs number-trends).
//   /api/jobs?signs=build&dry=1&said=1            earn12: the count as if the companies' own sentences were on; writes nothing.
//   /api/jobs?mode=company-signs-said-on|off      earn12: what companies write about doubt and weak controls, on that page and in the labels (off).
//   /api/jobs?mode=report-said-on|off             earn12: keep the sentence that states it, picked from each new report (off); shown nowhere.
//   /api/jobs?signs=lot&sign=picked               earn12: those picked sentences for their readers, gzipped (from 2027-04-15).
//   /api/jobs?mode=filing-label-strict-on|off     earn11: the labels on doubt and weak controls only where the sentence says so (off).
//   /api/jobs?mode=number-figures-on|off          earn8: keep those six from the SEC file already downloaded (off by default).
//   /api/jobs?mode=number-trends-on|off           earn8: work the lines out and show them (off by default).
//   /api/jobs?mode=report-words-on|off            earn6: the words of yearly and quarterly reports, last in line (off by default).
//   /api/jobs?words=status|run                    earn6: counts; one run of that reader (company-words.yml).
//   /api/jobs?words=part[&after=NUMBER]           earn6: its kept passages, for the corpus outside the repository only.
//   /api/jobs?datafound=j1-right|j1-right-stored  earn6: J1 on the SEC's time read right: runs once and is stored; reads that.
//   /api/jobs?mode=fund-holdings-on|off           fund1: what funds hold (13F), read last in line, the newest two quarters (off
//   /api/jobs?mode=fund-holdings-back-on|off      by default); older quarters need the second switch as well.
//   /api/jobs?fund=status                         fund1: counts.
//   /api/jobs?fund=probe[&go=1]                   fund1: what a first look at the SEC's files would ask; with go=1 it asks (seven
//                                                  requests at most, from 2026-12-31 16:35 UTC, minute 8 of a half hour).
//   /api/jobs?fund=next|piece&n=K                 fund1: the plan and one piece of a file, for fund-holdings.yml only.
//   POST /api/jobs?fund=stocks|reports|lines|finish&quarter=DAY  what that job packed, gzipped JSON (at most 4 MB).
//   /api/jobs?fund=part|managers&quarter=DAY[&after=X]  positions, or managers for the sheet to be labelled, gzipped, for our
//                                                  own study only: never into the repository, a log or an artifact.
//   /api/jobs?fund=names&quarter=DAY[&lot=1][&go=1]  tickers for a quarter's stocks: counts, the 200 to read, kept with go=1.
//   /api/jobs?fund=changes|refs|splits            fund2: whether the lists between the two newest quarters are due, and what the
//                                                  job beside the packs needs for them (scripts/fund-changes.mjs). Reads only.
//   POST /api/jobs?fund=changes|turned|lists&quarter=DAY  fund2: what that job made, once its two programs agree.
//   /api/jobs?fund=trim[&go=1]                    empties the positions of quarters older than the newest two; sums stay.
//   /api/jobs?rise=status                         rise1: what the 15-year price history holds, by first year and last month, the
//                                                  work list's state, and the listings that stopped trading. Reads only.
//   /api/jobs?rise=years                          rows and names a year in each dated store since 2011 (rise/held.server.ts).
//   /api/jobs?rise=papers&part=N                  rise7: stored papers no study has used (6-K, takeover papers, reports, other 8-K
//                                                  subjects) by the session each could first move the price. Reads only.
//   /api/jobs?rise=movers[&to=DAY][&go=1]         rise8: the 20 stocks that move most like each stock, from stored closes, for
//                                                  "these stocks moved with it" (rise-movers.yml, Saturdays). Dry unless go=1;
//                                                  to: as it stood at an earlier close.
//   /api/jobs?rise=gone                           of the US stocks trading each year, how many stopped since and how many the
//                                                  history holds: totals only (2026-12-30-rise1-listings-gone-by-year).
//   /api/jobs?rise=gone-test[&go=1]               rise2-d: does Marketstack serve US companies that are gone? Dry: the twenty
//                                                  names, what is stored on them, the budget and what all gone companies would
//                                                  cost. go=1 asks (about 35 requests, never past 80 over all runs, misc share).
//   /api/jobs?rise=early                          rise3-a: the filings from 2011 to 2018: how many companies, how many read, what is
//                                                  left. Counts only, no request.
//   /api/jobs?rise=early-check                    rise3-a: for 2019, whether the packed days and kinds match the stored filings.
//   /api/jobs?mode=filings-before-2019-on|off     rise3-a: switches that reading (off by default; about 6,000 SEC requests once).
//   /api/jobs?rise=bars[&after=X|&symbols=A,B][&raw=1]   the checked reader (rise/bars.ts): the next US listings after X with
//                                                  open, high, low, close and volume on today's share basis, refused days and
//                                                  doubts, gzipped (scripts/rise1-fetch.mjs). Database window only.
//   /api/jobs?marketstack=display&name=on|research                 whether passed figures may be shown.
//   /api/jobs?marketstack=clear                   forgets "not on this plan" marks and pauses (after a plan change).
//   /api/jobs?marketstack=accuracy-again          runs the accuracy comparison again from the start.
//   /api/jobs?marketstack=history-again           puts every ticker whose history read came back empty or failed back in the queue.
//   /api/jobs?warm=1[&force=1]                    the market-hours refresh (market-refresh.yml, every 5 minutes on
//                                                  weekdays): reads the board into memory while the NYSE is open.
//                                                  Writes nothing to the database (warm-refresh.server.ts).
//   /api/jobs?sentiment=pending[&limit=N]       the bet stance job's read (sentiment4/bets.server.ts; sentiment-score.yml):
//                                                  stamps first-seen links, refreshes moods, returns unscored pairs. In
//                                                  the database window only.
//   /api/jobs?sentiment=status                    the scoring's state (newest run, last day's counts, latency).
//   POST /api/jobs?sentiment=store                the job's probabilities for those pairs (at most 400 KB a call), in the
//                                                  database window only.
//   /api/jobs?cryptodev=status                    the crypto developer store for the Actions reader (rt2 stage 0): GitHub's
//                                                  pause if any, the last Actions pass, and the coins with whole rows.
//                                                  Database window only (crypto-dev.yml).
//   POST /api/jobs?cryptodev=store                 the Actions reader's pass of every coin's GitHub repositories (at most
//                                                  3 MB), merged part by part into kv feed:crypto-dev; database window only.
//   POST /api/jobs?clock=beat                      the clock's heartbeat (rt2; scripts/rt-clock.mjs): one kv row, a beat
//                                                  per chain, database window only; /api/health's "clock" block reads it.
//   POST /api/jobs?actions=store                  keeps the repository's recent GitHub job runs (the Watch job posts
//                                                  them) in kv "actions-runs" for Data status; refused outside the
//                                                  database window so it never wakes the database (actions-runs.ts).
//   /api/jobs?universe=run                        one pass of the whole-universe step (universe-wide.server.ts): the list of
//                                                  every stock from Marketstack's directory and the site's own, the nightly
//                                                  scans' closes, Yahoo's batched daily read (stops for the day on a refusal),
//                                                  and Marketstack's rotation told which listings no free source prices.
//   /api/jobs?universe=status                     counts by venue, prices and their age; touches nothing.
//   /api/jobs?screener=build                      screener2: the Screener's every-stock rows (screener_rows), a slice at a time.
//   /api/jobs?screener=census                     every distinct US listing with a stored close, by store and close date.
//   /api/jobs?screener=status                     the every-stock build's cursor and the header's counts; touches nothing.
//   /api/jobs?screener=grade                      screener3: grades 2026-12-20-screener2-wide-indicator-forward 20 sessions
//                                                  on (and the 60-session figure, described only), keeps kv
//                                                  screener2-wide-record (screener-grade.yml, once a day; write window only).
//   /api/jobs?mode=universe-on|universe-off       switches that step (on unless switched off).
//   POST /api/jobs?livecheck=store               keeps the live check's summary (scripts/smoke.mjs, live-check.yml) in kv
//                                                  "live-check" after cleaning it (live-check.ts); at most 64 KB.
//   GET  /api/jobs?macro=fred&ids=A,B[&full=1]   FRED series through the official API with the server's key (fred.ts
//                                                  fredForCopy; dataaudit9): macro.yml's repository copy and the macro
//                                                  backtests, so no runner asks the refused CSV host. full=1: whole history.
//   GET  /api/jobs?accuracy=truth                the accuracy check's second sources (accuracy-truth.ts): board stocks against
//                                                  Marketstack's stored closes, the daily price audit, Marketstack's comparison.
//   POST /api/jobs?accuracy=store                keeps the accuracy check's summary (scripts/accuracy.mjs, accuracy-check.yml)
//                                                  in kv "accuracy-check" after cleaning it (accuracy-check.ts); at most 64 KB.
//   /api/jobs?mode=filings-on|filings-off       switches the company filings reader (filings/reader.server.ts).
//   /api/jobs?filings=docs[&acc=A,B]             one call of the reader (up to 50 s, database window only): the next
//                                                  documents as plain text, gzipped NDJSON (summary line first); acc
//                                                  serves those accessions again (at most 6). filings-features.yml.
//   /api/jobs?filings=facts                      the same for compact XBRL facts (one companyfacts read a company).
//   /api/jobs?filings=status                     where the reader stands; touches no outside host.
//   /api/jobs?filings=inventory                  earn1: papers by kind and year, how late new ones are, sentences kept, room and
//                                                  requests left; store only, no outside host, no price.
//   /api/jobs?filings=forms                      earn7: papers of each form and 8-K item by year, and how many were opened; store only.
//   /api/jobs?filings=forward                    the session's forward-record rows (after 17:00 New York, window only).
//   /api/jobs?filings=export&part=N              one part of the scoring export (gzipped JSON lines; 404 past the end).
//   /api/jobs?mode=filings-history-on|filings-history-off   company figures back to 2009 (filings/history.ts; off by default).
//   /api/jobs?filings=history-dry                what switching that on would ask; asks no outside host, writes nothing.
//   /api/jobs?filings=history&part=N             one part of those figures (gzipped JSON lines; 404 past the end);
//                                                  &sales=1 adds the sales by heading, in smaller parts.
//   POST /api/jobs?filings=store                 the Actions job's features for what it was served (at most 2 MB a
//                                                  call), database window only.
//   /api/jobs?mode=save-snapshot&part=under-10|explosive   snapdb: the board read live (else the collector's kept copy)
//                                                  and stored in saved_snapshots when newer and changed. Database
//                                                  window only. Called by under-10-snapshot.yml and explosive-snapshot.yml
//                                                  instead of committing public/snapshots/*.json (a commit redeployed).
//   POST /api/jobs?snapshot=macro                  snapdb: the runner's FRED readings ({takenAt, series}, at most 600 KB)
//                                                  stored in saved_snapshots; database window only (macro.yml).
//   POST /api/jobs?snapshot=nfl-season             nfl2: the season's box scores built from nflverse on the runner (at most
//                                                  3 MB) stored in saved_snapshots; database window only (nfl-season.yml).
// Every call needs CRON_SECRET as a bearer token, as /api/collect does; without the secret it only runs in development.
const LANES = ["grade", "stocks", "feeds", "bets", "house"] as const;

/** Whether the caller sent the cron secret (or, with none set, this is not production). */
function allowed(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const sent = request.headers.get("authorization");
  return secret ? sent === `Bearer ${secret}` : process.env.NODE_ENV !== "production";
}

export const Route = createFileRoute("/api/jobs")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!allowed(request)) return new Response("Not allowed", { status: 401 });
        if (new URL(request.url).searchParams.get("cause") === "minutes-enroll") {
          // cause2: the list of days for the minute reader, gzipped (scripts/cause2-days.mjs). Counts; with go=1 it is kept.
          const { tickWindowOpen } = await import("@/lib/tick-window");
          if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
          const sent = Buffer.from(await request.arrayBuffer());
          if (sent.length > 3_000_000) return Response.json({ ok: false, error: "at most 3 MB a call" }, { status: 413 });
          let text = "";
          try {
            text = (await import("node:zlib")).gunzipSync(sent, { maxOutputLength: 6_000_000 }).toString("utf8");
          } catch {
            return Response.json({ ok: false, error: "the body is not gzipped text" }, { status: 400 });
          }
          try {
            const [{ getSql }, { enrollMinutes }] = await Promise.all([import("@/lib/db"), import("@/lib/cause/minutes.server")]);
            return Response.json({ ok: true, ...(await enrollMinutes(await getSql(), text, new URL(request.url).searchParams.get("go") === "1")) }, { headers: { "cache-control": "no-store" } });
          } catch (error) {
            return Response.json({ ok: false, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }, { status: 500 });
          }
        }
        if (new URL(request.url).searchParams.get("papers") === "enroll") {
          // cause3: a list of days (cause1-picks lines, or one session by lot a line), gzipped. Counts; with go=1 it is kept.
          const { tickWindowOpen } = await import("@/lib/tick-window");
          if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
          const q = new URL(request.url).searchParams, list = q.get("list");
          if (list !== "all" && list !== "lot") return Response.json({ ok: false, error: "list is all or lot" }, { status: 400 });
          const sent = Buffer.from(await request.arrayBuffer());
          if (sent.length > 3_000_000) return Response.json({ ok: false, error: "at most 3 MB a call" }, { status: 413 });
          let text = "";
          try {
            text = (await import("node:zlib")).gunzipSync(sent, { maxOutputLength: 6_000_000 }).toString("utf8");
          } catch {
            return Response.json({ ok: false, error: "the body is not gzipped text" }, { status: 400 });
          }
          try {
            const [{ getSql }, { enroll }] = await Promise.all([import("@/lib/db"), import("@/lib/cause/papers.server")]);
            return Response.json({ ok: true, ...(await enroll(await getSql(), list, text, q.get("go") === "1")) }, { headers: { "cache-control": "no-store" } });
          } catch (error) {
            return Response.json({ ok: false, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }, { status: 500 });
          }
        }
        const fundPost = new URL(request.url).searchParams.get("fund");
        if (fundPost) {
          // fund1: what the Actions job made of a set's pieces. Stock numbers come in here and never go out.
          const { tickWindowOpen } = await import("@/lib/tick-window");
          if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
          const quarter = (new URL(request.url).searchParams.get("quarter") ?? "").slice(0, 10), sent = Buffer.from(await request.arrayBuffer());
          if (sent.length > 4_000_000) return Response.json({ ok: false, error: "at most 4 MB a call" }, { status: 413 });
          let body: unknown;
          try {
            body = JSON.parse((await import("node:zlib")).gunzipSync(sent, { maxOutputLength: 40_000_000 }).toString("utf8"));
          } catch {
            return Response.json({ ok: false, error: "the body is not gzipped JSON" }, { status: 400 });
          }
          try {
            const [{ getSql }, f] = await Promise.all([import("@/lib/db"), import("@/lib/funds/store.server")]), sql = await getSql();
            if (fundPost === "finish") return Response.json(await f.finish(sql, quarter, body as Parameters<typeof f.finish>[2]));
            if (fundPost === "lists") { const c = await import("@/lib/funds/changes.server"); return Response.json(await c.storeLists(sql, quarter, body as Parameters<typeof c.storeLists>[2])); }
            if (!Array.isArray(body)) return Response.json({ ok: false, error: "a list is expected" }, { status: 400 });
            if (fundPost === "stocks") return Response.json({ ok: true, s: await f.storeStocks(sql, quarter, body) });
            if (fundPost === "reports") return Response.json({ ok: true, stored: await f.storeReports(sql, quarter, body) });
            if (fundPost === "lines") return Response.json({ ok: true, stored: await f.storeStockLines(sql, quarter, body) });
            if (fundPost === "changes") return Response.json({ ok: true, stored: await (await import("@/lib/funds/changes.server")).storeChanges(sql, quarter, body) });
            if (fundPost === "turned") return Response.json({ ok: true, stored: await (await import("@/lib/funds/changes.server")).storeTurned(sql, quarter, body) });
            return Response.json({ ok: false, error: "fund is one of stocks, reports, lines, finish, changes, turned, lists" }, { status: 400 });
          } catch (error) {
            // a database error may quote the row it choked on, and with it a stock number: only its name leaves
            return Response.json({ ok: false, error: error instanceof Error && /^(its tables|not the quarter|a stock number)/.test(error.message) ? error.message : "it could not be stored" }, { status: 500 });
          }
        }
        if (new URL(request.url).searchParams.get("snapshot") === "macro") {
          const { tickWindowOpen } = await import("@/lib/tick-window");
          if (!tickWindowOpen(new Date())) return Response.json({ ok: false, stored: false, why: "outside the database window; send it in the next one" }, { status: 409 });
          const text = await request.text();
          if (text.length > 600_000) return Response.json({ ok: false, error: "at most 600 KB a call" }, { status: 413 });
          let body: unknown = null;
          try {
            body = JSON.parse(text);
          } catch {
            return Response.json({ ok: false, error: "the body is not JSON" }, { status: 400 });
          }
          try {
            const [{ getSql }, { storeSnapshot }] = await Promise.all([import("@/lib/db"), import("@/lib/saved-snapshots.server")]);
            const r = await storeSnapshot(await getSql(), "macro", body, "actions runner");
            return Response.json({ ok: r.stored || r.nothingNew === true, ...r }, { status: r.why.startsWith("not stored: ") ? 400 : 200 });
          } catch (error) {
            return Response.json({ ok: false, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }, { status: 500 });
          }
        }
        if (new URL(request.url).searchParams.get("snapshot") === "nfl-season") {
          // nfl2 (2026-12-20): the season's box scores, built from nflverse on the runner (nfl-season.yml), kept in
          // saved_snapshots when newer and changed; the NFL tab reads the newer of it and the file built into the site.
          const { tickWindowOpen } = await import("@/lib/tick-window");
          if (!tickWindowOpen(new Date())) return Response.json({ ok: false, stored: false, why: "outside the database window; send it in the next one" }, { status: 409 });
          const text = await request.text();
          if (text.length > 3_000_000) return Response.json({ ok: false, error: "at most 3 MB a call" }, { status: 413 });
          let body: unknown = null;
          try {
            body = JSON.parse(text);
          } catch {
            return Response.json({ ok: false, error: "the body is not JSON" }, { status: 400 });
          }
          try {
            const [{ getSql }, { storeSnapshot }] = await Promise.all([import("@/lib/db"), import("@/lib/saved-snapshots.server")]);
            const r = await storeSnapshot(await getSql(), "nfl-season", body, "actions runner");
            return Response.json({ ok: r.stored || r.nothingNew === true, ...r }, { status: r.why.startsWith("not stored: ") ? 400 : 200 });
          } catch (error) {
            return Response.json({ ok: false, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }, { status: 500 });
          }
        }
        if (new URL(request.url).searchParams.get("sentiment") === "store") {
          const { tickWindowOpen } = await import("@/lib/tick-window");
          if (!tickWindowOpen(new Date())) return Response.json({ ok: false, stored: false, why: "outside the database window; send it in the next one" }, { status: 409 });
          const text = await request.text();
          if (text.length > 400_000) return Response.json({ ok: false, error: "at most 400 KB a call" }, { status: 413 });
          const { cleanStore, storeScores } = await import("@/lib/sentiment4/bets.server");
          let body = null;
          try {
            body = cleanStore(JSON.parse(text));
          } catch {
            body = null;
          }
          if (!body) return Response.json({ ok: false, error: "not a score batch (run, model, revision, ms, rows)" }, { status: 400 });
          try {
            const sql = await (await import("@/lib/db")).getSql();
            return Response.json({ ok: true, ...(await storeScores(sql, body, Date.now())) });
          } catch (error) {
            return Response.json({ ok: false, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }, { status: 500 });
          }
        }
        if (new URL(request.url).searchParams.get("filings") === "store") {
          const { tickWindowOpen } = await import("@/lib/tick-window");
          if (!tickWindowOpen(new Date())) return Response.json({ ok: false, stored: false, why: "outside the database window; send it in the next one" }, { status: 409 });
          const text = await request.text();
          if (text.length > 2_000_000) return Response.json({ ok: false, error: "at most 2 MB a call" }, { status: 413 });
          const { cleanBatch, storeBatch } = await import("@/lib/filings/reader.server");
          let batch = null;
          try {
            batch = cleanBatch(JSON.parse(text));
          } catch {
            batch = null;
          }
          if (!batch) return Response.json({ ok: false, error: "not a filings batch (version fl1, docs, features, sections, changes, events)" }, { status: 400 });
          try {
            const sql = await (await import("@/lib/db")).getSql();
            return Response.json({ ok: true, ...(await storeBatch(sql, batch)) });
          } catch (error) {
            return Response.json({ ok: false, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }, { status: 500 });
          }
        }
        if (new URL(request.url).searchParams.get("clock") === "beat") {
          const { tickWindowOpen } = await import("@/lib/tick-window");
          if (!tickWindowOpen(new Date())) return Response.json({ ok: false, stored: false, why: "outside the database window" }, { status: 409 });
          const text = await request.text();
          if (text.length > 16_000) return Response.json({ ok: false, error: "at most 16 KB" }, { status: 413 });
          const C = await import("@/lib/rt-clock-health");
          let beat = null;
          try {
            beat = C.cleanBeat(JSON.parse(text), Date.now());
          } catch {
            beat = null;
          }
          if (!beat) return Response.json({ ok: false, error: "not a clock beat (v 1, chain a or b, at, startedAt)" }, { status: 400 });
          try {
            const sql = await (await import("@/lib/db")).getSql();
            await C.storeBeat(sql, beat);
            return Response.json({ ok: true, stored: true, rowsWritten: 1 });
          } catch (error) {
            return Response.json({ ok: false, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }, { status: 500 });
          }
        }
        if (new URL(request.url).searchParams.get("cryptodev") === "store") {
          const { tickWindowOpen } = await import("@/lib/tick-window");
          if (!tickWindowOpen(new Date())) return Response.json({ ok: false, stored: false, why: "outside the database window; send it in the next one" }, { status: 409 });
          const text = await request.text();
          const A = await import("@/lib/crypto-dev-actions");
          if (text.length > A.MAX_PASS_BYTES) return Response.json({ ok: false, error: "at most 3 MB a call" }, { status: 413 });
          let pass = null;
          try {
            pass = A.cleanPass(JSON.parse(text), Date.now());
          } catch {
            pass = null;
          }
          if (!pass) return Response.json({ ok: false, error: "not a crypto developer pass (version cd1, startedAt, finishedAt, repos)" }, { status: 400 });
          try {
            const [{ getSql }, { storeActionsPass }] = await Promise.all([import("@/lib/db"), import("@/lib/crypto-dev.server")]);
            return Response.json({ ok: true, ...(await storeActionsPass(await getSql(), pass, Date.now())) });
          } catch (error) {
            return Response.json({ ok: false, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }, { status: 500 });
          }
        }
        if (new URL(request.url).searchParams.get("actions") === "store") {
          const { tickWindowOpen } = await import("@/lib/tick-window");
          if (!tickWindowOpen(new Date())) return Response.json({ ok: false, stored: false, why: "outside the database window; the next Watch run stores it" }, { status: 409 });
          const text = await request.text();
          if (text.length > 128_000) return Response.json({ ok: false, error: "at most 128 KB" }, { status: 413 });
          const { cleanActionsRuns, ACTIONS_RUNS_KEY } = await import("@/lib/actions-runs");
          let log = null;
          try {
            log = cleanActionsRuns(JSON.parse(text), Date.now());
          } catch {
            log = null;
          }
          if (!log) return Response.json({ ok: false, error: "not a run list (gh run list --json workflowName,createdAt,status,conclusion,event,url)" }, { status: 400 });
          try {
            const sql = await (await import("@/lib/db")).getSql();
            await sql`insert into kv (key, value, at) values (${ACTIONS_RUNS_KEY}, ${JSON.stringify(log)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
            return Response.json({ ok: true, stored: true, workflows: log.latest.length, refresh: log.refresh, rowsWritten: 1 });
          } catch (error) {
            return Response.json({ ok: false, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }, { status: 500 });
          }
        }
        const params = new URL(request.url).searchParams;
        const accuracy = params.get("accuracy") === "store";
        if (params.get("livecheck") !== "store" && !accuracy) return Response.json({ ok: false, error: "POST takes livecheck=store or accuracy=store" }, { status: 400 });
        const text = await request.text();
        if (text.length > 128_000) return Response.json({ ok: false, error: "at most 128 KB" }, { status: 413 });
        let raw: unknown = null;
        try {
          raw = JSON.parse(text);
        } catch {
          return Response.json({ ok: false, error: "the body is not JSON" }, { status: 400 });
        }
        if (accuracy) {
          const { cleanAccuracy, ACCURACY_KEY } = await import("@/lib/accuracy-check");
          const kept = cleanAccuracy(raw);
          if (!kept) return Response.json({ ok: false, error: "not an accuracy summary (needs at, tabs and checked)" }, { status: 400 });
          try {
            const sql = await (await import("@/lib/db")).getSql();
            await sql`insert into kv (key, value, at) values (${ACCURACY_KEY}, ${JSON.stringify(kept)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
            return Response.json({ ok: true, level: kept.level, checked: kept.checked, fail: kept.fail });
          } catch (error) {
            return Response.json({ ok: false, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }, { status: 500 });
          }
        }
        const { cleanLiveCheck, LIVE_CHECK_KEY } = await import("@/lib/live-check");
        const summary = cleanLiveCheck(raw);
        if (!summary) return Response.json({ ok: false, error: "not a live-check summary (needs at, loads and counts)" }, { status: 400 });
        try {
          const sql = await (await import("@/lib/db")).getSql();
          await sql`insert into kv (key, value, at) values (${LIVE_CHECK_KEY}, ${JSON.stringify(summary)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
          // enterprise1: the run's service-level samples (page load, pages working); a failed write never fails the store.
          const [{ liveCheckSamples }, { writeSamples }] = await Promise.all([import("@/lib/slo"), import("@/lib/slo.server")]);
          const sloSamples = await writeSamples(sql, liveCheckSamples(summary), "live-check");
          return Response.json({ ok: true, level: summary.level, loads: summary.loads, hard: summary.hard, sloSamples });
        } catch (error) {
          return Response.json({ ok: false, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }, { status: 500 });
        }
      },
      GET: async ({ request }) => {
        if (!allowed(request)) return new Response("Not allowed", { status: 401 });
        const params = new URL(request.url).searchParams;
        try {
          if (params.get("accuracy") === "truth") {
            // The accuracy check's second sources (dataaudit4, accuracy-truth.ts): reads only, no outside host.
            const [{ getSql }, { runTruth }] = await Promise.all([import("@/lib/db"), import("@/lib/accuracy-truth.server")]);
            return Response.json(await runTruth(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (params.get("macro") === "fred") {
            // dataaudit9 F1: FRED series for the repository copy (macro.yml) and the macro backtests, read through the
            // official API with the server's key, so no runner asks the refused CSV host. No database, no other host.
            const { fredForCopy } = await import("@/lib/fred");
            const ids = (params.get("ids") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
            if (!ids.length) return Response.json({ ok: false, error: "ids=A,B (FRED series ids, at most 40)" }, { status: 400 });
            const read = await fredForCopy(ids, { full: params.get("full") === "1" });
            return Response.json({ ok: read.missing.length === 0 && read.refused.length === 0, ...read }, { headers: { "cache-control": "no-store" } });
          }
          if (params.get("cryptodev") === "status") {
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            const [{ getSql }, { actionsStatus }] = await Promise.all([import("@/lib/db"), import("@/lib/crypto-dev.server")]);
            return Response.json({ ok: true, ...(await actionsStatus(await getSql(), Date.now())) }, { headers: { "cache-control": "no-store" } });
          }
          const media6Arg = params.get("media6");
          if (media6Arg === "features" || media6Arg === "status") {
            const [{ getSql }, m6] = await Promise.all([import("@/lib/db"), import("@/lib/media6/entity.server")]);
            if (media6Arg === "status") {
              const [row] = await (await getSql())<{ value: unknown; at: string }>`select value, at::text as at from kv where key = ${m6.M6_STATE_KEY}`;
              return Response.json({ ok: true, state: row?.value ?? null, at: row?.at ?? null }, { headers: { "cache-control": "no-store" } });
            }
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            const at = params.get("at") ?? new Date().toISOString();
            if (!Number.isFinite(Date.parse(at))) return Response.json({ ok: false, error: "at=an ISO time" }, { status: 400 });
            const kind = params.get("kind");
            if (kind && !["equity", "crypto", "futures", "fx"].includes(kind)) return Response.json({ ok: false, error: "kind=equity|crypto|futures|fx" }, { status: 400 });
            const rows = await m6.featuresKnownBy(await getSql(), new Date(at).toISOString(), (kind ?? undefined) as Parameters<typeof m6.featuresKnownBy>[2]);
            return Response.json({ ok: true, at: new Date(at).toISOString(), rows }, { headers: { "cache-control": "no-store" } });
          }
          if (params.get("timing") === "value-board") {
            // tabs16: read only. One full read of a plain bets board with each read's time in ms, beside the timings the
            // last kept board (the one pages show) was worked out with and its age. Writes nothing; no outside host.
            const m = await import("@/lib/bet-value.server");
            const sql = await (await import("@/lib/db")).getSql();
            const venue = params.get("venue") ?? "kalshi";
            const kept = await m.readKeptBoard(sql, venue).catch(() => null);
            const timings: Record<string, number> = {};
            const board = await m.valueBoard(sql, { venue }, Date.now(), timings);
            return Response.json({ ok: true, venue: board.venue, timings, cards: board.cards.length, total: board.total, kept: kept ? { at: kept.at, stale: kept.stale, timings: kept.timings } : null }, { headers: { "cache-control": "no-store" } });
          }
          const timingArg = params.get("timing");
          if (timingArg) {
            // tabs26: what a page's stored reads cost (read-timing.server.ts): each loader's time, statements, rows and
            // bytes. Reads only (a write is not sent), no outside request, database window only.
            const T = await import("@/lib/read-timing.server");
            const page = T.TIMING_PAGES.find((p) => p === timingArg);
            if (!page) return Response.json({ ok: false, error: `timing=value-board|${T.TIMING_PAGES.join("|")}` }, { status: 400 });
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            return Response.json(await T.readTiming(await (await import("@/lib/db")).getSql(), page, params.get("symbol") ?? "AAPL"), { headers: { "cache-control": "no-store" } });
          }
          if (params.get("nfl") === "clv") {
            // accuracy2: the NFL forward figures' closing-line value (2026-12-21-accuracy2-nfl-closing-line-value), read
            // only from the stored rows and the kept core; no outside request, no write.
            const { readNflClv } = await import("@/lib/nfl-data.server");
            return Response.json({ ok: true, ...(await readNflClv()) }, { headers: { "cache-control": "no-store" } });
          }
          if (params.get("bets") === "mark-fill") {
            // learn7: the described-only mark-fill study (2026-12-21-learn7-bets-mark-fill-study), read only from the
            // stored quotes, tapes and results; no outside request, no write, no order.
            const [{ getSql }, { readMarkFillStudy }] = await Promise.all([import("@/lib/db"), import("@/lib/bets-mark-fill.server")]);
            return Response.json({ ok: true, ...(await readMarkFillStudy(await getSql())) }, { headers: { "cache-control": "no-store" } });
          }
          if (params.get("bets") === "mark-fill-floor") {
            // bets11: the same fills re-read with an honest error where every market in a cell settled one way
            // (2026-12-21-bets11-mark-fill-floored-read), described only; read only, no outside request, no order.
            const [{ getSql }, { readMarkFillInputs }, { markFillFloorRead }] = await Promise.all([import("@/lib/db"), import("@/lib/bets-mark-fill.server"), import("@/lib/bets11-mark-fill")]);
            const { ticks, trades, results } = await readMarkFillInputs(await getSql());
            return Response.json({ ok: true, ...markFillFloorRead(ticks, trades, results), readAt: new Date().toISOString() }, { headers: { "cache-control": "no-store" } });
          }
          if (params.get("bets") === "grading-backlog") {
            const [{ getSql }, { readBacklog }] = await Promise.all([import("@/lib/db"), import("@/lib/audit13/grading-backlog.server")]);
            return Response.json({ ok: true, ...(await readBacklog(await getSql(), { venue: params.get("venue") ?? undefined, limit: Number(params.get("limit") ?? 200) || 200 })) }, { headers: { "cache-control": "no-store" } });
          }
          if (params.get("bets") === "record") {
            // bets8: the bets forward records for the owner, builders and the integrator, read only (kv rows and one
            // grouped read of bet_verdicts). keys=bets5,bets5-judged,bets6,bets7,bets7-judged,bets8 (default all);
            // full=1 includes the history gate's live cells; breakdown=0 leaves out the grouped read.
            const { OWNER_KEYS, ownerRead } = await import("@/lib/bets8.server");
            const keys = (params.get("keys") ?? Object.keys(OWNER_KEYS).join(",")).split(",").map((k) => k.trim()).filter(Boolean);
            const bad = keys.filter((k) => !OWNER_KEYS[k]);
            if (bad.length) return Response.json({ ok: false, error: `keys=${Object.keys(OWNER_KEYS).join("|")} (comma-separated)` }, { status: 400 });
            const sql = await (await import("@/lib/db")).getSql();
            return Response.json(await ownerRead(sql, { keys, full: params.get("full") === "1", breakdown: params.get("breakdown") !== "0" }), { headers: { "cache-control": "no-store" } });
          }
          const sentimentArg = params.get("sentiment");
          if (sentimentArg === "pending" || sentimentArg === "status") {
            const [{ getSql }, s4] = await Promise.all([import("@/lib/db"), import("@/lib/sentiment4/bets.server")]);
            if (sentimentArg === "status") {
              const sql = await getSql();
              const [status, lineage] = await Promise.all([s4.scoringStatus(sql, Date.now()), s4.scoringLineage(sql, Date.now())]);
              return Response.json({ ...status, lineage, coverage: s4.coverageCheck(lineage) }, { headers: { "cache-control": "no-store" } });
            }
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            const limit = Number(params.get("limit") ?? s4.PENDING_RULE.limit);
            return Response.json({ ok: true, ...(await s4.pendingPairs(await getSql(), Date.now(), Number.isFinite(limit) ? limit : s4.PENDING_RULE.limit)) }, { headers: { "cache-control": "no-store" } });
          }
          if (params.get("warm") === "1") {
            const { warmRefresh } = await import("@/lib/warm-refresh.server");
            return Response.json(await warmRefresh(Date.now(), { force: params.get("force") === "1", origin: new URL(request.url).origin }), { headers: { "cache-control": "no-store" } });
          }
          if (params.get("plan")) {
            const { laneSteps, STEP_PLAN, SHARED_HOSTS, LANE_ROLE, laneReach, hostOwner } = await import("@/lib/jobs/lanes");
            const order = Object.keys(STEP_PLAN);
            const owned: Record<string, string[]> = Object.fromEntries(LANES.map((l) => [l, [] as string[]]));
            for (const host of [...laneReach().keys()].sort()) {
              const owner = hostOwner(host);
              if (owner) owned[owner].push(host);
            }
            return Response.json({ lanes: LANES.map((l) => ({ lane: l, role: LANE_ROLE[l], steps: laneSteps(l, order), owns: owned[l] })), shared: SHARED_HOSTS });
          }
          const modeArg = params.get("mode");
          if (modeArg === "catalyst-filings-on" || modeArg === "catalyst-filings-off") {
            const [{ getSql }, { setFilingsMode }] = await Promise.all([import("@/lib/db"), import("@/lib/catalyst-filings.server")]);
            return Response.json({ catalystFilings: await setFilingsMode(await getSql(), modeArg === "catalyst-filings-on") });
          }
          if (modeArg === "revgrowth-on" || modeArg === "revgrowth-off") {
            const [{ getSql }, { setRevgrowthMode }] = await Promise.all([import("@/lib/db"), import("@/lib/revgrowth-history.server")]);
            const state = await setRevgrowthMode(await getSql(), modeArg === "revgrowth-on");
            return Response.json({ ok: true, revgrowth: { on: state.on, stage: state.stage } });
          }
          if (modeArg === "revgrowth-allow-missing" || modeArg === "revgrowth-retry-missing") {
            const [{ getSql }, { setMissingRule }] = await Promise.all([import("@/lib/db"), import("@/lib/revgrowth-history.server")]);
            const state = await setMissingRule(await getSql(), modeArg === "revgrowth-allow-missing" ? "allow" : "retry");
            return Response.json({ ok: true, revgrowth: { stage: state.stage, missing: state.missing, allowMissing: state.allowMissing === true } });
          }
          if (modeArg === "tiingo-on" || modeArg === "tiingo-off") {
            const [{ getSql }, { setTiingoMode }] = await Promise.all([import("@/lib/db"), import("@/lib/tiingo-research.server")]);
            const state = await setTiingoMode(await getSql(), modeArg === "tiingo-on");
            return Response.json({ ok: true, tiingo: { on: state.on, stage: state.stage, plan: state.plan } });
          }
          if (modeArg === "smalldeals-on" || modeArg === "smalldeals-off" || modeArg === "smalldeals-sample-on" || modeArg === "smalldeals-sample-off") {
            const [{ getSql }, { setSwitch }] = await Promise.all([import("@/lib/db"), import("@/lib/history/switches")]);
            const id = modeArg.startsWith("smalldeals-sample") ? "smalldeals-sample" : "smalldeals";
            return Response.json({ ok: true, [id]: await setSwitch(await getSql(), id, modeArg.endsWith("-on")) });
          }
          if (modeArg === "filings-on" || modeArg === "filings-off") {
            const [{ getSql }, { setSwitch }] = await Promise.all([import("@/lib/db"), import("@/lib/history/switches")]);
            return Response.json({ ok: true, filings: await setSwitch(await getSql(), "filings", modeArg === "filings-on") });
          }
          if (modeArg === "filings-new-on" || modeArg === "filings-new-off") {
            const [{ getSql }, { setSwitch }] = await Promise.all([import("@/lib/db"), import("@/lib/history/switches")]);
            return Response.json({ ok: true, "filings-new": await setSwitch(await getSql(), "filings-new", modeArg === "filings-new-on") });
          }
          if (modeArg === "filings-history-on" || modeArg === "filings-history-off") {
            const [{ getSql }, { setSwitch }] = await Promise.all([import("@/lib/db"), import("@/lib/history/switches")]);
            return Response.json({ ok: true, "filings-history": await setSwitch(await getSql(), "filings-history", modeArg === "filings-history-on") });
          }
          if (modeArg === "cause-news-on" || modeArg === "cause-news-off" || modeArg === "cause-news-days-on" || modeArg === "cause-news-days-off") {
            // cause1: past headlines for research (cause/reader.server.ts). Both off by default; the second needs the first.
            const [{ getSql }, { setSwitch }] = await Promise.all([import("@/lib/db"), import("@/lib/history/switches")]), which = modeArg.startsWith("cause-news-days") ? "cause-news-days" as const : "cause-news" as const;
            return Response.json({ ok: true, [which]: await setSwitch(await getSql(), which, modeArg.endsWith("-on")) });
          }
          if (modeArg === "cause-minutes-on" || modeArg === "cause-minutes-off") {
            // cause2: past minute prices for research (cause/minutes.server.ts). Off by default.
            const [{ getSql }, { setSwitch }] = await Promise.all([import("@/lib/db"), import("@/lib/history/switches")]);
            return Response.json({ ok: true, "cause-minutes": await setSwitch(await getSql(), "cause-minutes", modeArg === "cause-minutes-on") });
          }
          if (modeArg === "cause-papers-on" || modeArg === "cause-papers-off") {
            // cause3: the companies' own news papers for research (cause/papers.server.ts). Off by default.
            const [{ getSql }, { setSwitch }] = await Promise.all([import("@/lib/db"), import("@/lib/history/switches")]);
            return Response.json({ ok: true, "cause-papers": await setSwitch(await getSql(), "cause-papers", modeArg === "cause-papers-on") });
          }
          if (modeArg === "fund-holdings-on" || modeArg === "fund-holdings-off" || modeArg === "fund-holdings-back-on" || modeArg === "fund-holdings-back-off") {
            // fund1: what funds hold (funds/store.server.ts). Off by default.
            const [{ getSql }, { setSwitch }] = await Promise.all([import("@/lib/db"), import("@/lib/history/switches")]), which = modeArg.startsWith("fund-holdings-back") ? "fund-holdings-back" as const : "fund-holdings" as const;
            return Response.json({ ok: true, [which]: await setSwitch(await getSql(), which, modeArg.endsWith("-on")) });
          }
          if (modeArg === "company-figures-on" || modeArg === "company-figures-off" || modeArg === "report-words-on" || modeArg === "report-words-off") {
            // earn6: first-filed figures (no request of its own) and the words of reports (last in line). Off by default.
            const [{ getSql }, { setSwitch }] = await Promise.all([import("@/lib/db"), import("@/lib/history/switches")]), which = modeArg.startsWith("company-figures") ? "company-figures" as const : "report-words" as const;
            return Response.json({ ok: true, [which]: await setSwitch(await getSql(), which, modeArg.endsWith("-on")) });
          }
          if (modeArg === "number-figures-on" || modeArg === "number-figures-off" || modeArg === "number-trends-on" || modeArg === "number-trends-off") {
            // earn8: six more first-filed figures (no request of its own), and "What the numbers show". Off by default.
            const [{ getSql }, { setSwitch }] = await Promise.all([import("@/lib/db"), import("@/lib/history/switches")]), which = modeArg.startsWith("number-figures") ? "number-figures" as const : "number-trends" as const;
            return Response.json({ ok: true, [which]: await setSwitch(await getSql(), which, modeArg.endsWith("-on")) });
          }
          if (modeArg === "company-signs-on" || modeArg === "company-signs-off" || modeArg === "company-signs-said-on" || modeArg === "company-signs-said-off" || modeArg === "report-said-on" || modeArg === "report-said-off" || modeArg === "report-names-on" || modeArg === "report-names-off" || modeArg === "filing-label-strict-on" || modeArg === "filing-label-strict-off") {
            // earn11: signs of trouble in company papers, and the stricter labels on doubt and weak controls. Off by default.
            const [{ getSql }, { setSwitch }] = await Promise.all([import("@/lib/db"), import("@/lib/history/switches")]), which = modeArg.startsWith("company-signs-said") ? "company-signs-said" as const : modeArg.startsWith("company-signs") ? "company-signs" as const : modeArg.startsWith("report-said") ? "report-said" as const : modeArg.startsWith("report-names") ? "report-names" as const : "filing-label-strict" as const;
            return Response.json({ ok: true, [which]: await setSwitch(await getSql(), which, modeArg.endsWith("-on")) });
          }
          if (modeArg === "fear-lines-dry" || modeArg === "fear-lines-on" || modeArg === "fear-lines-off") {
            // sent4: fear and big traders' bets, one line a market, on the Sentiment tab. Off by default; stores nothing.
            const { getSql } = await import("@/lib/db");
            if (modeArg === "fear-lines-dry") return Response.json({ ok: true, ...(await (await import("@/lib/sent4/lines.server")).buildLines(await getSql())) }, { headers: { "cache-control": "no-store" } });
            return Response.json({ ok: true, "fear-lines": await (await import("@/lib/history/switches")).setSwitch(await getSql(), "fear-lines", modeArg === "fear-lines-on") });
          }
          if (modeArg === "read-samples" || modeArg === "read-samples-on" || modeArg === "read-samples-off") {
            // read1: one raw answer a source, for the second reader. The first only reads the store.
            const { getSql } = await import("@/lib/db"), sql = await getSql(), head = { headers: { "cache-control": "no-store" } };
            if (modeArg === "read-samples") return Response.json({ ok: true, samples: await (await import("@/lib/read/samples.server")).readSamples(sql, params.get("source")) }, head);
            return Response.json({ ok: true, "read-samples": await (await import("@/lib/history/switches")).setSwitch(sql, "read-samples", modeArg === "read-samples-on") }, head);
          }
          if (modeArg === "mood-days-check" || modeArg === "mood-days-dry" || modeArg === "mood-days-positions") {
            // sent5: store reads only, nothing written.
            const { getSql } = await import("@/lib/db"), sql = await getSql(), head = { headers: { "cache-control": "no-store" } };
            if (modeArg === "mood-days-dry") return Response.json({ ok: true, ...(await (await import("@/lib/sent4/lines.server")).buildLines(sql, Date.now(), true)) }, head);
            const keep = await import("@/lib/sent5/keep.server");
            return Response.json({ ok: true, ...(modeArg === "mood-days-check" ? await keep.checkDays(sql) : await keep.positionsToCount(sql)) }, head);
          }
          if (modeArg === "survey-sheets-dry") {
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            if (params.get("dry") !== "1") return Response.json({ ok: false, note: "runs only as dry=1; it stores nothing" }, { status: 400 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/sent6/sheets.server")]);
            return Response.json(await m.drySheets(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "mood-days-on" || modeArg === "mood-days-off" || modeArg === "mood-days-lines-on" || modeArg === "mood-days-lines-off") {
            const [{ getSql }, { setSwitch }] = await Promise.all([import("@/lib/db"), import("@/lib/history/switches")]), which = modeArg.startsWith("mood-days-lines") ? "mood-days-lines" as const : "mood-days" as const;
            return Response.json({ ok: true, [which]: await setSwitch(await getSql(), which, modeArg.endsWith("-on")) });
          }
          if (modeArg === "said-check" || modeArg === "said-dry" || modeArg === "managers-survey-dry") {
            // sent7: what central banks said, beside the currency it is about. Nothing is written; only the last one asks a host.
            const { tickWindowOpen } = await import("@/lib/tick-window"), head = { headers: { "cache-control": "no-store" } };
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            if (modeArg === "managers-survey-dry") return params.get("dry") === "1" ? Response.json(await (await import("@/lib/sent7/managers.server")).dryManagers(), head) : Response.json({ ok: false, note: "runs only as dry=1; it stores nothing" }, { status: 400 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/sent7/said.server")]);
            return Response.json(modeArg === "said-check" ? await m.checkSaid(await getSql()) : { ok: true, ...(await m.buildSaid(await getSql())) }, head);
          }
          if (modeArg === "one-reading-dry" || modeArg === "one-reading-on" || modeArg === "one-reading-off") {
            // sent8: one short reading a market out of the lines above. Off by default; stores nothing.
            const { getSql } = await import("@/lib/db"), sql = await getSql();
            if (modeArg !== "one-reading-dry") return Response.json({ ok: true, "one-reading": await (await import("@/lib/history/switches")).setSwitch(sql, "one-reading", modeArg === "one-reading-on") });
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            return Response.json({ ok: true, ...(await (await import("@/lib/sent8/one.server")).dryOne(sql)) }, { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "said-lines-on" || modeArg === "said-lines-off" || modeArg === "managers-survey-on" || modeArg === "managers-survey-off") {
            const [{ getSql }, { setSwitch }] = await Promise.all([import("@/lib/db"), import("@/lib/history/switches")]), which = modeArg.startsWith("said-lines") ? "said-lines" as const : "managers-survey" as const;
            return Response.json({ ok: true, [which]: await setSwitch(await getSql(), which, modeArg.endsWith("-on")) });
          }
          if (modeArg === "filings-before-2019-on" || modeArg === "filings-before-2019-off") {
            const [{ getSql }, { setSwitch }] = await Promise.all([import("@/lib/db"), import("@/lib/history/switches")]);
            return Response.json({ ok: true, "filings-before-2019": await setSwitch(await getSql(), "filings-before-2019", modeArg === "filings-before-2019-on") });
          }
          const fl = params.get("filings");
          if (fl) {
            const [{ getSql }, f] = await Promise.all([import("@/lib/db"), import("@/lib/filings/reader.server")]);
            const sql = await getSql();
            if (fl === "forward") {
              const { tickWindowOpen } = await import("@/lib/tick-window");
              if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
              const { writeBoth } = await import("@/lib/filings/forward.server");
              const both = await writeBoth(sql);
              return Response.json(both, { status: both.ok ? 200 : 500 });
            }
            if (fl === "status") return Response.json({ ok: true, ...(await f.filingsStatus(sql, Date.now())) }, { headers: { "cache-control": "no-store" } });
            if (fl === "export") {
              const part = Number(params.get("part"));
              const body = Number.isInteger(part) && part >= 0 ? await f.exportPart(sql, part) : null;
              if (!body) return Response.json({ ok: false, error: "no such part" }, { status: 404 });
              return new Response(new Uint8Array(body), { headers: { "content-type": "application/gzip", "cache-control": "no-store" } });
            }
            if (fl === "inventory") return Response.json({ ok: true, ...(await (await import("@/lib/filings/inventory.server")).filingsInventory(sql, Date.now())) }, { headers: { "cache-control": "no-store" } });
            if (fl === "forms") return Response.json({ ok: true, ...(await (await import("@/lib/filings/forms.server")).formsByYear(sql)) }, { headers: { "cache-control": "no-store" } });
            if (fl === "new-dry") return Response.json({ ok: true, ...(await (await import("@/lib/filings/new.server")).newDry(sql, Date.now())) }, { headers: { "cache-control": "no-store" } });
            if (fl === "history-dry") return Response.json({ ok: true, ...(await f.historyDry(sql)) }, { headers: { "cache-control": "no-store" } });
            if (fl === "history") {
              const part = Number(params.get("part"));
              const body = Number.isInteger(part) && part >= 0 ? await f.historyPart(sql, part, params.get("sales") === "1") : null;
              if (!body) return Response.json({ ok: false, error: "no such part" }, { status: 404 });
              return new Response(new Uint8Array(body), { headers: { "content-type": "application/gzip", "cache-control": "no-store" } });
            }
            if (fl === "docs" || fl === "facts" || fl === "new") {
              const acc = (params.get("acc") ?? "").split(",").filter((a) => /^\d{10}-\d{2}-\d{6}$/.test(a)).slice(0, 6);
              const run = fl === "new" ? await (await import("@/lib/filings/new.server")).serveNew(sql) : fl === "facts" ? await f.serveFacts(sql) : await f.serveDocs(sql, {}, acc.length ? acc : undefined);
              await (await import("@/lib/net-meter")).flushNetMeter(sql).catch(() => 0);
              if (!run.body) return Response.json({ ok: true, ran: false, why: run.why, stop: run.stop, refused: run.refused }, { headers: { "cache-control": "no-store" } });
              return new Response(new Uint8Array(run.body), { headers: { "content-type": "application/gzip", "cache-control": "no-store", "x-filings-served": String(run.served), "x-filings-stop": encodeURIComponent(run.stop), "x-filings-refused": run.refused ? "1" : "0" } });
            }
            return Response.json({ ok: false, error: "filings is one of new, docs, facts, status, inventory, forms, new-dry, export, forward, history-dry, history" }, { status: 400 });
          }
          if (modeArg === "save-snapshot") {
            const part = params.get("part");
            if (part !== "under-10" && part !== "explosive") return Response.json({ ok: false, error: "part is under-10 or explosive" }, { status: 400 });
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, stored: false, why: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runSaveSnapshot }] = await Promise.all([import("@/lib/db"), import("@/lib/saved-snapshots.server")]);
            const r = await runSaveSnapshot(await getSql(), part);
            // Counts and reasons only: the workflow's log is public.
            return Response.json({ ok: r.stored || r.nothingNew === true, ...r }, { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "smalldeals-run") {
            // The small-deals reader alone, up to 50 s, inside the write window only (smalldeals-backfill.yml calls it).
            const [{ getSql }, { runSmallDealsJob }] = await Promise.all([import("@/lib/db"), import("@/lib/smalldeals/reader.server")]);
            return Response.json(await runSmallDealsJob(await getSql()));
          }
          if (modeArg === "bets-hot") {
            // betsnext2 stage E: the most traded bets of each exchange re-read once, inside the write window only (the
            // first step of bets-grade.yml, before grading, so the two never ask an exchange at once).
            const [{ getSql }, { runBetsHotJob }] = await Promise.all([import("@/lib/db"), import("@/lib/bets.server")]);
            const sql = await getSql();
            const run = await runBetsHotJob(sql);
            await (await import("@/lib/net-meter")).flushNetMeter(sql).catch(() => 0);
            return Response.json(run);
          }
          if (modeArg === "pair-quotes" || modeArg === "pair-quotes-on" || modeArg === "pair-quotes-off") {
            // kpm1: the Kalshi side of the questions both exchanges list, re-read in at most two requests (a step of
            // bets-grade.yml). Database window only; off until -on. Counts and ages only (the workflow's log is public).
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, ran: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runPairQuotes, setPairSwitch }] = await Promise.all([import("@/lib/db"), import("@/lib/pair-quotes.server")]);
            const sql = await getSql();
            if (modeArg !== "pair-quotes") return Response.json(await setPairSwitch(sql, modeArg === "pair-quotes-on"), { headers: { "cache-control": "no-store" } });
            const run = await runPairQuotes(sql, { dry: params.get("dry") === "1", status: params.get("status") === "1" });
            if (run.requests) await (await import("@/lib/net-meter")).flushNetMeter(sql).catch(() => 0);
            return Response.json(run, { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "catch-all-rules") {
            // kpm2-d: how the lock-in rule reads the stored rules of Kalshi's catch-all outcomes. Stored rows only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { catchAllRules }] = await Promise.all([import("@/lib/db"), import("@/lib/mispriced.server")]);
            return Response.json(await catchAllRules(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "rule-terms") {
            // kpm4: how many stored rules say each thing a visitor needs, and where names and rules disagree. Stored rows only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { ruleTermsCount }] = await Promise.all([import("@/lib/db"), import("@/lib/bet-terms.server")]);
            return Response.json(await ruleTermsCount(await getSql(), { pairs: new URL(request.url).searchParams.get("pairs") === "1" }), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "reading-plan" || modeArg === "reading-plan-on" || modeArg === "reading-plan-off") {
            // kpm2-c (register 2026-12-30-kpm2-reading-plan): the switch of the Kalshi reading plan; with no suffix it only
            // reads the switch. It asks no exchange: the most-traded re-read (bets-hot) does, with the same two requests.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { readPlanSwitch, setPlanSwitch }] = await Promise.all([import("@/lib/db"), import("@/lib/reading-plan.server")]);
            const sql = await getSql();
            return Response.json(modeArg === "reading-plan" ? { ok: true, ...(await readPlanSwitch(sql)) } : await setPlanSwitch(sql, modeArg === "reading-plan-on"), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "alerts-send") {
            // reach (nextlevel bet 2): each family member's alerts written to their outbox, the ones their settings send
            // at once pushed outside their quiet hours. Its own workflow (alerts-send.yml), database window only, never
            // the grade lane. Answers counts only (the workflow's log is public).
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, ran: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runAlertsSend }, { readAccessConfig }, { siteOrigin }] = await Promise.all([import("@/lib/db"), import("@/lib/reach/send.server"), import("@/lib/family/access.server"), import("@/lib/family/guard.server")]);
            const listed = new Set((readAccessConfig().people ?? []).map((p) => p.name));
            return Response.json(await runAlertsSend(await getSql(), { origin: siteOrigin(request), listed: (name) => listed.has(name) }), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "value1-grade") {
            // value1: the Undervalued list's forward test, its own job (never the grade lane). Store only; write window
            // only; the answer is counts and the one-line headline (the workflow's log is public).
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, ran: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runValueGrade }] = await Promise.all([import("@/lib/db"), import("@/lib/value/grade.server")]);
            return Response.json(await runValueGrade(await getSql(), { budgetMs: 40_000 }), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "smalldeals-judge") {
            // smalldeals-4: the deals' registered forward test is judged here ONCE (kv smalldeals-forward-verdict, never
            // rewritten), at the register's point; until then it answers "not yet". Store only; write window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            const [{ getSql }, { judgeForward }] = await Promise.all([import("@/lib/db"), import("@/lib/smalldeals/forward.server")]);
            return Response.json(await judgeForward(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "proof-digest") {
            // nextlevel bet 4 (proof builder): the weekly digest, written once per week into kv, write window only. The
            // answer names the week and whether it was written, never the content (the Actions log is public).
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, written: false, why: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runDigestJob }] = await Promise.all([import("@/lib/db"), import("@/lib/proof-digest.server")]);
            return Response.json(await runDigestJob(await getSql(), Date.now(), params.get("force") === "1"), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "smalldeals-label") {
            // owneryes (register 2026-12-14-smalldeals-firm-machine-labels): machine labels for the drawn labelling sample
            // from its stored text (source "machine"); hand labels win. Store only; write window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runMachineLabels }] = await Promise.all([import("@/lib/db"), import("@/lib/smalldeals/machine-labels.server")]);
            return Response.json(await runMachineLabels(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "smalldeals-newsrooms") {
            // owneryes (owner 2026-12-14: "look for articles this and put them in the small company deals tab"): band
            // companies' own newsrooms, robots.txt honoured, one request at a time per host, a refusal held for good.
            // Up to 40 s, write window only (smalldeals-newsrooms.yml; newsrooms.server.ts).
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runNewsroomJob }] = await Promise.all([import("@/lib/db"), import("@/lib/smalldeals/newsrooms.server")]);
            const started = Date.now();
            const sql = await getSql();
            const run = await runNewsroomJob(sql, started, { until: started + 40_000 });
            await (await import("@/lib/net-meter")).flushNetMeter(sql).catch(() => 0);
            return Response.json(run, { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "smalldeals-keywords") {
            // owneryes (owner 2026-12-14: "There must be deals use strategic investments and partnerships as example key
            // words"; register 2026-12-14-smalldeals-keyword-discovery): stored headlines scanned for deal phrases, then
            // the SEC's full-text search through the one SEC helper, up to 40 s, unless the SEC pause holds. Write window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runKeywordJob }] = await Promise.all([import("@/lib/db"), import("@/lib/smalldeals/keywords.server")]);
            const started = Date.now();
            const sql = await getSql();
            const run = await runKeywordJob(sql, started, { until: started + 40_000 });
            await (await import("@/lib/net-meter")).flushNetMeter(sql).catch(() => 0);
            return Response.json(run, { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "senate-ptr") {
            // owneryes (owner accepted the Senate eFD agreement, 2026-12-14): the Senate PTR reader alone, up to 45 s,
            // inside the write window only (senate-ptr.yml calls it once a day). Any refusal holds it until cleared.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runSenateJob }] = await Promise.all([import("@/lib/db"), import("@/lib/senate-trades.server")]);
            const sql = await getSql();
            const run = await runSenateJob(sql);
            await (await import("@/lib/net-meter")).flushNetMeter(sql).catch(() => 0);
            return Response.json(run, { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "signals1-grade") {
            // signals1 stage 2: the grader of 2026-12-14-signals1-indicator-rule-forward, alone, inside the write window
            // only (signals1-grade.yml, once a day). Store only; not a collector step, so the grade lane is untouched.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, ran: false, why: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runSignalsGrade }] = await Promise.all([import("@/lib/db"), import("@/lib/signals/grade.server")]);
            return Response.json(await runSignalsGrade(await getSql(), { budgetMs: 40_000 }), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "bets5-verdicts") {
            // bets5: the forward record of 2026-12-14-bets5-verdict-forward, alone, inside the write window only
            // (bets5-verdicts.yml, twice an hour). Writes each BUY verdict once, grades from bet_results, keeps the record
            // in kv. Store only, no exchange asked; not a collector step, so the grade lane is untouched. Counts only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, ran: false, why: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runVerdictJob }] = await Promise.all([import("@/lib/db"), import("@/lib/bet-verdict-job.server")]);
            return Response.json(await runVerdictJob(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "bets7-history") {
            // bets7: the two backtests on the stored daily marks (2026-12-20-bets7-history-v2-backtest, judged once, and
            // 2026-12-20-bets7-time-decay-backtest) and the history gate's cells for the boards (kv bets7-history-v2),
            // inside the write window only (bets7-history.yml). Store only, no exchange asked; not a collector step.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, ran: false, why: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runHistoryJob }] = await Promise.all([import("@/lib/db"), import("@/lib/bets7.server")]);
            return Response.json(await runHistoryJob(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "media6-features") {
            // media6: the entity sentiment features job, alone, inside the write window only (media6-features.yml, once a
            // day before the open). Store only; not a collector step, so the grade lane is untouched.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, ran: false, why: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runMedia6Features }] = await Promise.all([import("@/lib/db"), import("@/lib/media6/entity.server")]);
            return Response.json(await runMedia6Features(await getSql(), { budgetMs: 40_000, force: params.get("force") === "1" }), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "learn1-grade") {
            // learn1: grades the model's forward record (2026-12-14-learn1-wl-model-forward) from closes_daily and judges
            // it once when due; inside the write window only (learn1-ratings.yml's first call). Store only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runWlGrade }] = await Promise.all([import("@/lib/db"), import("@/lib/learn/wl-grade.server")]);
            return Response.json(await runWlGrade(await getSql(), { budgetMs: 30_000 }), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "learn1-survivor") {
            // learn1 stage 2: the survivorship check (2026-12-19-learn1-wl-challenger-b-survivorship), one step a call
            // (state in kv), the Tiingo store's registered scorer: totals only are kept. Inside the write window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runSurvivor }] = await Promise.all([import("@/lib/db"), import("@/lib/learn/wl-survivor.server")]);
            return Response.json(await runSurvivor(await getSql(), { budgetMs: 40_000, restart: params.get("restart") === "1" }), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "ratings5-survivor") {
            // ratings5 item 2: the survivorship measurement (2026-12-22-ratings5-survivorship-measure), the Tiingo store's
            // registered scorer: totals only, kept once in kv ratings5-survivor (a later call returns them, touching
            // nothing). Inside the write window only (ratings5-survivor.yml, dispatched by the integrator).
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runSurvivor5, readSurvivor5 }] = await Promise.all([import("@/lib/db"), import("@/lib/ratings5/survivor.server")]);
            const sql = await getSql();
            const step = await runSurvivor5(sql);
            return Response.json({ ...step, totals: await readSurvivor5(sql) }, { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "learn1-ratings") {
            // learn1: every scanned stock's winners and losers rating from the store, once per stored session, and the
            // forward record of 2026-12-14-learn1-wl-model-forward; inside the write window only (learn1-ratings.yml).
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runRatings }] = await Promise.all([import("@/lib/db"), import("@/lib/learn/ratings.server")]);
            return Response.json(await runRatings(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "learn5-card") {
            // learn5 item 1: the report card of every BUY and SELL rating, each from its own graded forward record (kv
            // learn5-report-card; the Research page reads that one row). Store reads and one kv write; inside the write
            // window only (learn1-ratings.yml's last call, after the grades). Descriptive: it judges nothing.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runReportCard }] = await Promise.all([import("@/lib/db"), import("@/lib/learn/report-card.server")]);
            return Response.json(await runReportCard(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "sig2-dv-coverage") {
            // sig2: how many stocks hold the stored dollar volumes the likely-laggard list and the insider-cluster grader
            // need (10 of 20 sessions, $1M a day). Read-only counts, never a list; inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { dvCoverage }] = await Promise.all([import("@/lib/db"), import("@/lib/sig2/dv-coverage.server")]);
            return Response.json(await dvCoverage(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "sig3-own-cost") {
            // sig3 (2026-12-24-sig3-own-cost-reread): the graded stock buy records re-read at the site's own cost line.
            // Descriptive and read-only; inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { sig3OwnCost }] = await Promise.all([import("@/lib/db"), import("@/lib/sig3/own-cost.server")]);
            return Response.json(await sig3OwnCost(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "buys6-check") {
            // buys6 (2026-12-28-buys6-strict-buy-shown): stock BUYs each surface draws now against the older rule, any
            // disagreement between surfaces, and live bet calls by edge kind. Counts, read-only; database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { buys6Check }] = await Promise.all([import("@/lib/db"), import("@/lib/buys6/check.server")]);
            return Response.json(await buys6Check(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg && (modeArg === "bets-funnel" || modeArg === "outside-view-2-make" || ["", "-on", "-off"].some((x) => modeArg === `chance-reading${x}` || modeArg === `outside-view-2${x}`))) {
            // kpm156: why a board has no BUY (bets-funnel, read only); the switch of the re-reads' free places
            // (chance-reading); version 2 of the outside view: its switch and counts, and -make, the half-hourly step of
            // bets-grade.yml (dry=1 keeps nothing). Stored rows only: no exchange is asked, no ending of a bet is read.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, reading, view2] = await Promise.all([import("@/lib/db"), import("@/lib/kpm156/reading.server"), import("@/lib/kpm156/view2.server")]);
            const sql = await getSql(), noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "bets-funnel") return Response.json(await (await import("@/lib/kpm156/funnel.server")).funnelNow(sql), noStore);
            if (modeArg === "outside-view-2-make") return Response.json(await view2.makeView2(sql, Date.now(), { dry: params.get("dry") === "1" }), noStore);
            const { CHANCE_SWITCH_KEY } = await import("@/lib/kpm156/reading");
            const key = modeArg.startsWith("chance-reading") ? CHANCE_SWITCH_KEY : view2.VIEW2_SWITCH_KEY;
            if (modeArg.endsWith("-on") || modeArg.endsWith("-off")) return Response.json({ ok: true, ...(await reading.setSwitch(sql, key, modeArg.endsWith("-on"))) }, noStore);
            return Response.json(key === CHANCE_SWITCH_KEY ? { ok: true, ...(await reading.readSwitch(sql, key)) } : await view2.view2Status(sql), noStore);
          }
          if (modeArg && ["", "-make", "-on", "-off"].some((x) => modeArg === `outside-view-3${x}`)) {
            // kpm196: version 3 of the outside view: its switch and counts, and -make, the half-hourly step of bets-grade.yml, which
            // does nothing while the switch is off (dry=1 works the list out and keeps nothing). Stored rows only: no exchange is
            // asked, and no ending of a bet is read before its judge's day.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, reading, view3] = await Promise.all([import("@/lib/db"), import("@/lib/kpm156/reading.server"), import("@/lib/kpm196/view3.server")]);
            const sql = await getSql();
            const got = modeArg === "outside-view-3-make" ? await view3.makeView3(sql, Date.now(), { dry: params.get("dry") === "1" }) : modeArg === "outside-view-3" ? await view3.view3Status(sql) : { ok: true, ...(await reading.setSwitch(sql, view3.VIEW3_SWITCH_KEY, modeArg.endsWith("-on"))) };
            return Response.json(got, { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "best-one" || modeArg === "best-one-on" || modeArg === "best-one-off") {
            // kpm164: Best bets with one row a bet: its switch, and the list before and after in counts (read only, and
            // worked out whether the switch is on or not). Stored rows only: no exchange is asked, no ending of a bet is read.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, reading, one] = await Promise.all([import("@/lib/db"), import("@/lib/kpm156/reading.server"), import("@/lib/kpm164/one.server")]);
            const sql = await getSql();
            if (modeArg !== "best-one") await reading.setSwitch(sql, one.ONE_SWITCH_KEY, modeArg === "best-one-on");
            return Response.json(await one.oneStatus(sql), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "best-places" || modeArg === "best-places-on" || modeArg === "best-places-off") {
            // kpm173: why Kalshi prices on Best bets are old, and what the site holds for the rows without a chance, as counts; and the two
            // switches (what=prices, what=chances). Stored rows only: no exchange is asked, no ending of a bet is read.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, places] = await Promise.all([import("@/lib/db"), import("@/lib/kpm173/places.server")]);
            const sql = await getSql();
            return Response.json(modeArg === "best-places" ? await places.placesStatus(sql) : await places.setPlaces(sql, params.get("what"), modeArg === "best-places-on"), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "best-newer" || modeArg === "best-newer-on" || modeArg === "best-newer-off") {
            // kpm170: rows of Best bets whose only outside figure is old: counts by source, and our own coin chance for them behind
            // its switch. Stored values only: no exchange is asked, no ending of a bet is read.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, reading, one, newer] = await Promise.all([import("@/lib/db"), import("@/lib/kpm156/reading.server"), import("@/lib/kpm164/one.server"), import("@/lib/kpm170/newer.server")]);
            const sql = await getSql();
            if (modeArg !== "best-newer") await reading.setSwitch(sql, newer.NEWER_SWITCH_KEY, modeArg === "best-newer-on");
            return Response.json(await one.newerStatus(sql), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "bet-cards" || modeArg === "bet-cards-make" || modeArg === "bet-cards-on" || modeArg === "bet-cards-off") {
            // kpm157, kpm159: "What to bet on" and the record of what was shown. bet-cards: counts by kind and why the others have
            // no card, read only; -make: the half-hourly step of bets5-verdicts.yml (dry=1 works out the counts and writes
            // nothing, also while the switch is off); -on, -off. Stored rows only: no exchange is asked, no ending of a bet read.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, cards] = await Promise.all([import("@/lib/db"), import("@/lib/kpm157/store.server")]);
            const sql = await getSql(), noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "bet-cards-make") {
              const dry = params.get("dry") === "1", made = await cards.makeCards(sql, Date.now(), { dry });
              // card42: the counts under the cards, at most every three hours and only while their switch is on. A failure leaves the cards as they are.
              if (!dry) await import("@/lib/card42/count.server").then((m) => m.refreshWhen(sql)).catch(() => null);
              // card44: every card that is on the page now is kept as it was first shown, for all kinds; only while its switch is on. A failure leaves the cards as they are.
              const kept = dry ? null : await import("@/lib/card44/keep.server").then((m) => m.keepCards(sql)).catch((e: unknown) => ({ on: true, note: e instanceof Error ? e.message.slice(0, 160) : "not kept" }));
              return Response.json(kept?.on ? { ...made, kept } : made, noStore);
            }
            if (modeArg !== "bet-cards") return Response.json(await cards.setCardSwitch(sql, modeArg === "bet-cards-on"), noStore);
            return Response.json(await cards.cardsStatus(sql), noStore);
          }
          if (modeArg === "coin-cards-make" || modeArg === "coin-cards-on" || modeArg === "coin-cards-off") {
            // card1 (2026-12-31-card1-coin-cards-rule): the cards for daily Bitcoin and Ether bets. Stored rows only: no exchange is
            // asked, no ending of a bet read. The Watch calls -make when its lanes have ended, mostly in minute 10 or 11.
            const minute = new Date().getUTCMinutes() % 30;
            if (minute >= 20) return Response.json({ ok: false, note: "outside the first twenty minutes of the half hour" }, { status: 409 });
            const [{ getSql }, coins] = await Promise.all([import("@/lib/db"), import("@/lib/card1/coins.server")]);
            const sql = await getSql(), noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "coin-cards-make") return Response.json(await coins.makeCoinCards(sql, Date.now(), { dry: params.get("dry") === "1" }), noStore);
            return Response.json(await coins.setCoinCards(sql, modeArg === "coin-cards-on"), noStore);
          }
          if (modeArg === "card-days" || modeArg === "card-days-on" || modeArg === "card-days-off") {
            // card15: the switch for what each practice card's day can tell, and its words. No row of a card is read.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, know] = await Promise.all([import("@/lib/db"), import("@/lib/card15/know.server")]);
            const sql = await getSql();
            if (modeArg !== "card-days") await know.setKnow(sql, modeArg === "card-days-on");
            return Response.json(await know.knowStatus(sql), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "card-when" || modeArg === "card-when-on" || modeArg === "card-when-off") {
            // card42: when each kind of card is judged, how far its count is and what each answer changes: the table, and the switch for the words under the cards. Counts of rows only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, when] = await Promise.all([import("@/lib/db"), import("@/lib/card42/count.server")]);
            const sql = await getSql();
            if (modeArg !== "card-when") await when.setWhen(sql, modeArg === "card-when-on");
            return Response.json(await when.whenStatus(sql), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "card-find" || modeArg === "card-find-on" || modeArg === "card-find-off" || modeArg === "card-keep-on" || modeArg === "card-keep-off") {
            // card44: the two switches for old cards and counts of the rows kept. No result is read, no card, price or amount is changed.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, keep] = await Promise.all([import("@/lib/db"), import("@/lib/card44/keep.server")]), sql = await getSql();
            const set = modeArg === "card-find" ? null : await (modeArg.startsWith("card-keep") ? keep.setKeep : keep.setFind)(sql, modeArg.endsWith("-on"));
            return Response.json(set && !set.ok ? set : await keep.keepStatus(sql), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "card-winter" || modeArg === "card-winter-on" || modeArg === "card-winter-off") {
            // card18 (2026-12-31-card18-practice-size-seasons): the switch for what made-up winters did to a made-up $100, and its words. No row of a card is read, no amount is changed.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, winter] = await Promise.all([import("@/lib/db"), import("@/lib/card18/winter.server")]);
            const sql = await getSql();
            if (modeArg !== "card-winter") await winter.setWinter(sql, modeArg === "card-winter-on");
            return Response.json(await winter.winterStatus(sql), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "card-look" || modeArg === "card-look-on" || modeArg === "card-look-off") {
            // card29: the switch for today's bets in one list, and the list as it would read now. No row, price or amount is changed.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, look] = await Promise.all([import("@/lib/db"), import("@/lib/card29/look.server")]);
            const sql = await getSql();
            if (modeArg !== "card-look") await look.setLook(sql, modeArg === "card-look-on");
            return Response.json(await look.lookStatus(sql), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "card-funnel" || modeArg === "game-places" || modeArg === "game-places-on" || modeArg === "game-places-off") {
            // kpm186: where open bets stop on their way to a card, as counts; and the switch for reading bets on coming games in the empty
            // places of the gap check's own requests. Stored rows only: no exchange is asked here, no ending of a bet is read.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db"), sql = await getSql(), noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "card-funnel") return Response.json(await (await import("@/lib/kpm186/funnel.server")).cardFunnel(sql), noStore);
            const places = await import("@/lib/kpm186/places.server");
            return Response.json(modeArg === "game-places" ? await places.gamePlacesStatus(sql) : await places.setGamePlaces(sql, modeArg === "game-places-on"), noStore);
          }
          if (modeArg === "grading-places" || modeArg === "grading-places-on" || modeArg === "grading-places-off" || modeArg === "coin-reason-on" || modeArg === "coin-reason-off" || modeArg === "grading-room-on" || modeArg === "grading-room-off") {
            // kpm188: the two switches and their counts. Stored rows only: no exchange is asked here, no ending of a bet is read.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, places] = await Promise.all([import("@/lib/db"), import("@/lib/kpm188/places.server")]), sql = await getSql();
            return Response.json(modeArg === "grading-places" ? await places.gradingPlacesStatus(sql) : modeArg.startsWith("grading-room") ? await places.setGradingRoom(sql, modeArg.endsWith("-on")) : modeArg.startsWith("coin-reason") ? await places.setCoinReason(sql, modeArg.endsWith("-on")) : await places.setGradingPlaces(sql, modeArg.endsWith("-on")), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "grading-waits" || modeArg === "grading-waits-on" || modeArg === "grading-waits-off") {
            // kpm198: the queue of closed bets as counts, and its switch. Stored rows only: no exchange is asked, no ending of a bet is read.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, waits] = await Promise.all([import("@/lib/db"), import("@/lib/kpm198/queue.server")]), sql = await getSql();
            return Response.json(modeArg === "grading-waits" ? await waits.waitsStatus(sql) : await waits.setWaits(sql, modeArg === "grading-waits-on"), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "cents-missing") {
            // kpm189: means and counts of stored rows. Nothing is written, no exchange is asked, no result is read.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { centsStatus }] = await Promise.all([import("@/lib/db"), import("@/lib/kpm189/cents.server")]);
            return Response.json(await centsStatus(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "board-asks" || modeArg === "board-asks-on" || modeArg === "board-asks-off") {
            // kpm194: the switch, and where the half-hourly run's requests to Kalshi went. Stored counts only: no exchange is asked here.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, asks] = await Promise.all([import("@/lib/db"), import("@/lib/kpm194/asks.server")]), sql = await getSql();
            return Response.json(modeArg === "board-asks" ? await asks.asksStatus(sql) : await asks.setAsks(sql, modeArg === "board-asks-on"), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "buys-traced") {
            // kpm195: every BUY and every row of Best bets followed to its stored question, rule and price: counts, and each row with a fault by name (kpm197). No exchange is asked and no result is said; it writes nothing beyond the copies any view of a bet tab keeps.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { buysTraced }] = await Promise.all([import("@/lib/db"), import("@/lib/kpm195/trace.server")]);
            return Response.json(await buysTraced(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "buys-traced-keep") {
            // kpm197: the same look each half hour, its counts kept for 30 days and read by Data status. Counts only in the answer: a public log shows it.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { keepTrace }] = await Promise.all([import("@/lib/db"), import("@/lib/kpm197/keep.server")]);
            return Response.json(await keepTrace(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "pairs-funnel") {
            // kpm191: counts of stored pairs, step by step. Nothing is written, no exchange is asked, no result is read.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { pairsFunnel }] = await Promise.all([import("@/lib/db"), import("@/lib/kpm191/funnel.server")]);
            return Response.json(await pairsFunnel(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "card-twins") {
            // card12: counts of stored rows, and the sentences that decide them. Nothing is written, no exchange is asked, no result is read.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { twinsStatus }] = await Promise.all([import("@/lib/db"), import("@/lib/card12/twins.server")]);
            return Response.json(await twinsStatus(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "poly-spreads") {
            // kpm184: counts of stored rows. Nothing is written, no exchange is asked, no result is read; since kpm185 the running hockey, football and basketball records use the new reader.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { polySpreads }] = await Promise.all([import("@/lib/db"), import("@/lib/kpm184/count.server")]);
            return Response.json(await polySpreads(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "card-ends" || modeArg === "card-ends-on" || modeArg === "card-ends-off") {
            // card33: the switch for how a bet ends in plain words, and what the cards of now would say. No row, price or amount is changed; no result is read here.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, ends] = await Promise.all([import("@/lib/db"), import("@/lib/card33/ends.server")]);
            const sql = await getSql();
            if (modeArg !== "card-ends") await ends.setEnds(sql, modeArg === "card-ends-on");
            return Response.json(await ends.endsStatus(sql), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "card-first" || modeArg === "card-first-on" || modeArg === "card-first-off") {
            // card34: the switch for the first visit's three sentences. No row, price or amount is changed; no result is read here.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, first] = await Promise.all([import("@/lib/db"), import("@/lib/card34/first.server")]);
            const sql = await getSql();
            if (modeArg !== "card-first") await first.setFirst(sql, modeArg === "card-first-on");
            return Response.json(await first.firstStatus(sql), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "card-line" || modeArg === "card-line-on" || modeArg === "card-line-off") {
            // card45: the switch for the one line on the site's pages while a practice card is open, and what it would say. Nothing is sent to anybody. No row, price or amount is changed; no result is read here.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, line] = await Promise.all([import("@/lib/db"), import("@/lib/card45/line.server")]);
            const sql = await getSql();
            if (modeArg !== "card-line") await line.setLine(sql, modeArg === "card-line-on");
            return Response.json(await line.lineStatus(sql), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "card-easy" || modeArg === "card-easy-on" || modeArg === "card-easy-off") {
            // card20: the switch for the easier words on the bet cards and Best bets, and what the stored rules of the open cards say. No row, price or amount is changed.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, easy] = await Promise.all([import("@/lib/db"), import("@/lib/card20/easy.server")]);
            const sql = await getSql();
            if (modeArg !== "card-easy") await easy.setEasy(sql, modeArg === "card-easy-on");
            return Response.json(await easy.easyStatus(sql), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "whole-rules" || modeArg === "whole-rules-on" || modeArg === "whole-rules-off") {
            // kpm177: the switch, and counts from stored rules. No result, price or grade is read; no exchange is asked.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, whole] = await Promise.all([import("@/lib/db"), import("@/lib/kpm177/whole.server")]);
            const sql = await getSql();
            if (modeArg !== "whole-rules") await whole.setWhole(sql, modeArg === "whole-rules-on");
            // kpm182: the count goes on for some seconds a call, until it says done; the switch alone counts nothing.
            return Response.json(await whole.wholeStatus(sql, { count: modeArg === "whole-rules", fresh: params.get("fresh") === "1" }), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "btc15-buys-status" || modeArg === "btc15-buys-on" || modeArg === "btc15-buys-off") {
            // card5 (2026-12-31-card5-btc15-after-fees-forward): counts and the switch. The rows are written by the collector's btc step.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, buys] = await Promise.all([import("@/lib/db"), import("@/lib/card5/record.server")]);
            const sql = await getSql(), noStore = { headers: { "cache-control": "no-store" } };
            return Response.json(modeArg === "btc15-buys-status" ? await buys.buysStatus(sql) : await buys.setBuys(sql, modeArg === "btc15-buys-on"), noStore);
          }
          if (modeArg === "share-real" || modeArg === "share-real-on" || modeArg === "share-real-off") {
            // kpm193 (2027-01-01-kpm193-own-chance-share-real): counts and the switch. The rows are written at the end of each bets run.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, share] = await Promise.all([import("@/lib/db"), import("@/lib/kpm193/record.server")]);
            const sql = await getSql();
            return Response.json(modeArg === "share-real" ? await share.shareStatus(sql) : await share.setShare(sql, modeArg === "share-real-on"), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "pick-counts" || modeArg === "pick-keep-make" || modeArg === "pick-keep-on" || modeArg === "pick-keep-off") {
            // proof1 (2027-01-01-proof1-what-happened-to-our-picks): counts of the stocks we suggested, and the keeper of each list as
            // shown, with its switch. No price after a pick, no result and no host is read.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, keep, { pickCounts }] = await Promise.all([import("@/lib/db"), import("@/lib/proof1/keep.server"), import("@/lib/proof1/counts.server")]);
            const sql = await getSql(), noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "pick-counts") return Response.json(await pickCounts(sql), noStore);
            if (modeArg === "pick-keep-make") return Response.json(await keep.keepPicks(sql, Date.now(), { dry: params.get("dry") === "1" }), noStore);
            return Response.json(await keep.setKeep(sql, modeArg === "pick-keep-on"), noStore);
          }
          if (modeArg === "pick-input") {
            // proof2 (2027-01-01-proof1-what-happened-to-our-picks): stored picks and prices for the project's own count. Reads only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { pickInput }] = await Promise.all([import("@/lib/db"), import("@/lib/proof2/input.server")]);
            const r = await pickInput(await getSql(), { what: params.get("what"), after: params.get("after"), symbols: params.get("symbols") });
            return Response.json(r, { status: r.ok ? 200 : 400, headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "price-after-buy-counts") {
            // algo34 (2026-12-31-algo34-price-after-buy-counts): whether a test of prices after our BUYs could be judged. Reads only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { priceAfterCounts }] = await Promise.all([import("@/lib/db"), import("@/lib/algo34/counts.server")]);
            return Response.json(await priceAfterCounts(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "prices-missing" || modeArg === "prices-missing-on" || modeArg === "prices-missing-off") {
            // kpm171 (2026-12-31-kpm171-listings-that-leave): counts, and the switches of its log. No later price of ours, no result.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, gone] = await Promise.all([import("@/lib/db"), import("@/lib/kpm171/gone.server")]);
            const sql = await getSql(), noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg !== "prices-missing") return Response.json(await gone.setGone(sql, params.get("what"), modeArg === "prices-missing-on"), noStore);
            const [{ coinCounts }, { gameCounts }] = await Promise.all([import("@/lib/kpm171/coins.server"), import("@/lib/kpm171/games.server")]);
            return Response.json({ ok: true, at: new Date().toISOString(), listings: await gone.goneCounts(sql), coins: await coinCounts(sql), games: await gameCounts(sql) }, noStore);
          }
          if (modeArg === "politics-by-name" || modeArg === "politics-by-name-on" || modeArg === "politics-by-name-off") {
            // kpm178 (2026-12-31-kpm178-politics-prices-by-name): the switch and counts of page loads. Stored rows only: nobody is asked.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, page] = await Promise.all([import("@/lib/db"), import("@/lib/kpm178/page.server")]);
            const sql = await getSql();
            if (modeArg !== "politics-by-name") await page.setByName(sql, modeArg === "politics-by-name-on");
            return Response.json(await page.byNameStatus(sql), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "own-checks" || modeArg === "own-checks-on" || modeArg === "own-checks-off") {
            // kpm175 (2026-12-31-kpm175-our-own-checks-ask-less): who asks Kalshi, and the switch. Stored rows only: nobody is asked.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, own] = await Promise.all([import("@/lib/db"), import("@/lib/kpm175/own.server")]);
            const sql = await getSql();
            return Response.json(modeArg === "own-checks" ? await own.whoAsks(sql) : await own.setOwnChecks(sql, modeArg === "own-checks-on"), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "lost-half-hours" || modeArg === "lost-half-hours-on" || modeArg === "lost-half-hours-off" || modeArg === "clock-stand-in") {
            // algo35 (2027-01-01-algo35-lost-half-hours): counts, the two switches, and the second clock's one question. Stored rows only: nobody is asked.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, lost] = await Promise.all([import("@/lib/db"), import("@/lib/algo35/live.server")]);
            const sql = await getSql(), noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "clock-stand-in") return Response.json({ ok: true, on: await lost.standbyOn(sql) }, noStore);
            return Response.json(modeArg === "lost-half-hours" ? await lost.lostStatus(sql) : await lost.setLost(sql, params.get("what"), modeArg === "lost-half-hours-on"), noStore);
          }
          if (modeArg === "price-ages") {
            // kpm182: counts of the stored prices' ages beside the lost half hours. Stored rows only: nobody is asked.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { priceAges }] = await Promise.all([import("@/lib/db"), import("@/lib/kpm182/ages.server")]);
            return Response.json(await priceAges(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "late-bets" || modeArg === "late-bets-on" || modeArg === "late-bets-off" || modeArg === "half-hours") {
            // kpm174 (2026-12-31-kpm174-half-hours-without-kalshi): the late read of a half hour, its switches and the counts.
            const [{ tickWindowOpen }, { laneWindowOpen }] = await Promise.all([import("@/lib/tick-window"), import("@/lib/jobs/lanes")]);
            const now = Date.now(), call = modeArg === "late-bets";
            if (!(call ? laneWindowOpen(new Date(now)) : tickWindowOpen(new Date(now)))) return Response.json({ ok: false, note: call ? "outside the lanes' window" : "outside the database window" }, { status: 409 });
            const [{ getSql }, late] = await Promise.all([import("@/lib/db"), import("@/lib/kpm174/late.server")]);
            const sql = await getSql(), noStore = { headers: { "cache-control": "no-store" } };
            if (call) return Response.json(await late.runLate(sql, { now }), noStore);
            return Response.json(modeArg === "half-hours" ? await late.lateStatus(sql, now) : await late.setLate(sql, params.get("what"), modeArg === "late-bets-on"), noStore);
          }
          if (modeArg === "weather-card-make" || modeArg === "weather-card-on" || modeArg === "weather-card-off" || modeArg === "weather-card-status") {
            // card13 (2026-12-31-card13-weather-high-forward, -weather-cards-forward): our new weather chance, its record and its
            // practice cards, both off until switched on. Stored rows only: nobody is asked. Never a result.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, wx] = await Promise.all([import("@/lib/db"), import("@/lib/card13/live.server")]);
            const sql = await getSql(), noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "weather-card-make") return Response.json(await wx.makeWx(sql, Date.now(), { dry: params.get("dry") === "1" }), noStore);
            if (modeArg === "weather-card-status") return Response.json(await wx.wxStatus(sql), noStore);
            const what = params.get("what"), on = modeArg === "weather-card-on";
            if (what === "record") return Response.json(await wx.setRecord(sql, on), noStore);
            if (what === "cards") return Response.json(await (await import("@/lib/card13/cards.server")).setWxCards(sql, on), noStore);
            return Response.json({ ok: false, note: "what must be record (write our chances down) or cards (the practice cards)" }, noStore);
          }
          if (modeArg === "nba-chance-make" || modeArg === "nba-chance-on" || modeArg === "nba-chance-off" || modeArg === "nba-chance-status") {
            // card7 (2026-12-31-card7-nba-before-start-forward, -nba-cards-forward): our own NBA chance, its record and its practice
            // cards, both off until switched on. The Odds API is asked only by -make and only while the record is on. Never a result.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, nba] = await Promise.all([import("@/lib/db"), import("@/lib/card7/live.server")]);
            const sql = await getSql(), noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "nba-chance-make") return Response.json(await nba.makeNba(sql, Date.now(), { dry: params.get("dry") === "1" }), noStore);
            if (modeArg === "nba-chance-status") return Response.json(await nba.nbaStatus(sql), noStore);
            const what = params.get("what"), on = modeArg === "nba-chance-on";
            if (what === "record") return Response.json(await nba.setRecord(sql, on), noStore);
            if (what === "cards") return Response.json(await (await import("@/lib/card7/cards.server")).setNbaCards(sql, on), noStore);
            return Response.json({ ok: false, note: "what must be record (read the scores and write our chances down) or cards (the practice cards)" }, noStore);
          }
          if (modeArg === "nfl-chance-make" || modeArg === "nfl-chance-on" || modeArg === "nfl-chance-off" || modeArg === "nfl-chance-status") {
            // card8 (2026-12-31-card8-nfl-before-start-forward): our own NFL chance, its record only, off until switched on. It reads
            // what the site keeps of nflverse's files and asks nobody. Never a result.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, nfl] = await Promise.all([import("@/lib/db"), import("@/lib/card8/live.server")]);
            const sql = await getSql(), noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "nfl-chance-make") return Response.json(await nfl.makeNfl(sql, Date.now(), { dry: params.get("dry") === "1" }), noStore);
            if (modeArg === "nfl-chance-status") return Response.json(await nfl.nflStatus(sql), noStore);
            return Response.json(await nfl.setRecord(sql, modeArg === "nfl-chance-on"), noStore);
          }
          if (modeArg === "mlb-chance-make" || modeArg === "mlb-chance-on" || modeArg === "mlb-chance-off" || modeArg === "mlb-chance-status") {
            // card10 (2026-12-31-card10-mlb-before-start-forward): our own MLB chance, its record only, off until switched on. The Odds
            // API is asked only by -make and only while the record is on. Never a result.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, mlb] = await Promise.all([import("@/lib/db"), import("@/lib/card10/live.server")]);
            const sql = await getSql(), noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "mlb-chance-make") return Response.json(await mlb.makeMlb(sql, Date.now(), { dry: params.get("dry") === "1" }), noStore);
            if (modeArg === "mlb-chance-status") return Response.json(await mlb.mlbStatus(sql), noStore);
            return Response.json(await mlb.setRecord(sql, modeArg === "mlb-chance-on"), noStore);
          }
          if (modeArg && ["line-read", "line-read-on", "line-read-off", "line-cards", "line-cards-make", "line-cards-on", "line-cards-off"].includes(modeArg)) {
            // card2 (2026-12-31-card2-lines-on-time-rule, -line-cards-forward). line-read is the only one that may ask The Odds API,
            // at most three times a day and only while its switch is on. No exchange is asked, no ending of a bet read. The Watch
            // calls the two steps when its lanes have ended, mostly in minute 10 or 11.
            const minute = new Date().getUTCMinutes() % 30;
            if (minute >= 20) return Response.json({ ok: false, note: "outside the first twenty minutes of the half hour" }, { status: 409 });
            const [{ getSql }, read, cards] = await Promise.all([import("@/lib/db"), import("@/lib/card2/read.server"), import("@/lib/card2/cards.server")]);
            const sql = await getSql(), noStore = { headers: { "cache-control": "no-store" } }, dry = params.get("dry") === "1";
            if (modeArg === "line-read") return Response.json(await read.readLines(sql, Date.now(), { dry }), noStore);
            if (modeArg === "line-cards-make") return Response.json(await cards.makeLineCards(sql, Date.now(), { dry }), noStore);
            if (modeArg === "line-cards") return Response.json(await cards.lineCardStatus(sql, Date.now()), noStore);
            return Response.json(await (modeArg.startsWith("line-read") ? read.setReadSwitch : cards.setLineCards)(sql, modeArg.endsWith("-on")), noStore);
          }
          if (modeArg === "coin-places" || modeArg === "coin-places-on" || modeArg === "coin-places-off") {
            // card3 (2026-12-31-card3-coin-bet-places): its switch and the last run as counts. No exchange is asked here.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, places] = await Promise.all([import("@/lib/db"), import("@/lib/card3/places.server")]);
            const sql = await getSql();
            return Response.json(modeArg === "coin-places" ? await places.placesStatus(sql) : await places.setPlacesSwitch(sql, modeArg === "coin-places-on"), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "kpm151-buys") {
            // kpm151 (2026-12-30-kpm151-where-buys-go-wrong, item 3): counts over the BUYs on the boards. Read-only, store
            // only, database window only; it reads no ending of any bet.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { buysNow }] = await Promise.all([import("@/lib/db"), import("@/lib/kpm151/count.server")]);
            return Response.json(await buysNow(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "sig5-picks-readiness" || modeArg === "sig5-si-change-grade") {
            // sig5: the Picks month-end check (read-only) and the short-interest change record's grading job (its own
            // job, since the grade lane is full; dry=1 writes nothing). Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const sql = await getSql();
            const out =
              modeArg === "sig5-picks-readiness"
                ? await (await import("@/lib/sig5/picks-readiness.server")).picksReadiness(sql)
                : await (await import("@/lib/sig5/si-grade.server")).gradeSiChangeJob(sql, { dry: params.get("dry") === "1" });
            return Response.json(out, { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "sig4-best-first-grade" || modeArg === "sig4-value-lists" || modeArg === "sig4-si-change") {
            // sig4: three read-only checks (the Best buys card's first grades, the kept Undervalued lists, the
            // short-interest change records with their dry-run grade). Reads only; inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const sql = await getSql();
            const out =
              modeArg === "sig4-best-first-grade"
                ? await (await import("@/lib/sig4/best-first-grade.server")).bestFirstGrade(sql)
                : modeArg === "sig4-value-lists"
                  ? await (await import("@/lib/sig4/value-in-force.server")).valueListsCheck(sql)
                  : await (await import("@/lib/sig4/si-change.server")).siChangeDryRun(sql);
            return Response.json(out, { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "sig3-asof-check") {
            // sig3: a read-only check of this round's as-of amendments (squeeze records and FINRA first-seen times, the
            // board lists' sessions for tier A, the stored laggard lists). Reads only; inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { sig3AsofCheck }] = await Promise.all([import("@/lib/db"), import("@/lib/sig3/asof-check.server")]);
            return Response.json(await sig3AsofCheck(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "sig7-check") {
            // sig7 (2026-12-24-sig7-one-class-per-company, 2026-12-24-sig7-scan-marketstack-liquidity): reads only;
            // inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { sig7Check }] = await Promise.all([import("@/lib/db"), import("@/lib/sig7/check.server")]);
            return Response.json(await sig7Check(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "models3-tie-void" || modeArg === "models3-check") {
            // models3 (2026-12-25): the one tie row's void under the registered tie rule (owner YES, item A; register
            // 2026-12-25-models3-nfl-tie-row-void), dry unless write=1, and the round's read-only check. Store only;
            // inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const sql = await getSql();
            const out = modeArg === "models3-tie-void"
              ? await (await import("@/lib/models3/tie-void.server")).tieVoidRun(sql, { write: params.get("write") === "1" })
              : await (await import("@/lib/models3/check.server")).models3Check(sql);
            return Response.json(out, { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "models4-check") {
            // models4 (2026-12-25): the round's read-only check (counts only; src/lib/models4/check.server.ts). Store only;
            // inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            return Response.json(await (await import("@/lib/models4/check.server")).models4Check(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "models6-check") {
            // models6 (2026-12-25): the round's read-only check (counts only; src/lib/models6/check.server.ts). Store only;
            // inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            return Response.json(await (await import("@/lib/models6/check.server")).models6Check(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "models5-check") {
            // models5 (2026-12-25): the round's read-only check (counts only; src/lib/models5/check.server.ts). Store only;
            // inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            return Response.json(await (await import("@/lib/models5/check.server")).models5Check(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "sig6-on-time" || modeArg === "sig6-liquidity") {
            // sig6 (2026-12-24-sig6-monthly-on-time): were the buy-side records' rows written before the prices they are
            // graded on existed? Reads only; inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const sql = await getSql();
            const out = modeArg === "sig6-on-time" ? await (await import("@/lib/sig6/on-time.server")).onTimeCheck(sql) : await (await import("@/lib/sig6/liquidity.server")).liquidityCheck(sql);
            return Response.json(out, { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "ratings6-lag-short-grade" || modeArg === "ratings6-insider-grade") {
            // ratings6 item 2: the forward graders of 2026-12-22-ratings6-lag-short-forward (the likely-laggard lists'
            // short reading) and 2026-12-22-ratings5-insider-cluster-forward. Store only; inside the write window only
            // (learn2-laggards.yml); dry=1 computes the same and writes nothing.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const sql = await getSql();
            const dry = params.get("dry") === "1";
            const out = modeArg === "ratings6-lag-short-grade"
              ? await (await import("@/lib/ratings6/lag-short.server")).runLagShortGrade(sql, { dry, budgetMs: 30_000 })
              : await (await import("@/lib/ratings6/insider-grade.server")).runInsiderGrade(sql, { dry, budgetMs: 40_000 });
            return Response.json(out, { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "buys4-map") {
            // buys4: which BUY surfaces hold a likely laggard today, and what each says about it. Reads only; inside the
            // database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { surfaceMap }] = await Promise.all([import("@/lib/db"), import("@/lib/buys4/surface-map.server")]);
            return Response.json(await surfaceMap(await getSql(), { fresh: params.get("fresh") === "1" }), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "lag1-pool") {
            // lag1: the likely-laggard pool and list with and without the companies-only rule: counts and symbols, no later
            // price. Reads only; inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { poolCounts }] = await Promise.all([import("@/lib/db"), import("@/lib/learn/laggard.server")]);
            return Response.json(await poolCounts(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "buys7-dry") {
            // buys7: the list the newest closed session would get and the counts behind it, no return. Reads only; inside
            // the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { accelDry }] = await Promise.all([import("@/lib/db"), import("@/lib/buys7/accel.server")]);
            return Response.json(await accelDry(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "buys13-dry") {
            // buys13: the steadier list the newest closed session would get: counts and the largest weights, no return. Reads
            // only; inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { steadyDry }] = await Promise.all([import("@/lib/db"), import("@/lib/buys13/steady.server")]);
            return Response.json(await steadyDry(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "buys8-check") {
            // buys8: what is kept of the listings that left the exchanges, why they left, and how many of them each stock
            // forward record had named. Counts, no return. Reads only; inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { stoppedCheck }] = await Promise.all([import("@/lib/db"), import("@/lib/buys8/check.server")]);
            return Response.json(await stoppedCheck(await getSql(), Date.now() + 40_000), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "buys10-fails-trial-on" || modeArg === "buys10-fails-trial-off") {
            const [{ getSql }, { setSwitch }] = await Promise.all([import("@/lib/db"), import("@/lib/history/switches")]);
            return Response.json({ ok: true, "fails-trial": await setSwitch(await getSql(), "fails-trial", modeArg.endsWith("-on")) });
          }
          if (modeArg === "buys10-figures") {
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { figuresCheck }, { universe }] = await Promise.all([import("@/lib/db"), import("@/lib/buys10/figures-check.server"), import("@/lib/universe-data")]);
            return Response.json(await figuresCheck(await getSql(), universe.markets), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "buys10-fails-trial") {
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runFailsTrial }] = await Promise.all([import("@/lib/db"), import("@/lib/buys10/fails-trial.server")]);
            return Response.json(await runFailsTrial(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "learn2-laggard-grade" || modeArg === "learn2-laggards") {
            // learn2 stage 2: the likely-laggard list (2026-12-20-learn2-laggard-forward): grade each list 120 sessions on
            // against SPY and keep the live record, or write the month's list; inside the write window only
            // (learn2-laggards.yml). Store only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, L] = await Promise.all([import("@/lib/db"), import("@/lib/learn/laggard.server")]);
            const sql = await getSql();
            return Response.json(modeArg === "learn2-laggards" ? await L.runLaggards(sql) : await L.runLaggardGrade(sql, { budgetMs: 30_000 }), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "collector-tail") {
            // jobs1: the steps this half hour's collector run skipped for want of time, run right after it with a whole
            // function's time (jobs/tail.ts). Called by the Watch and the clock after their nudge; starts only in the
            // first 13 minutes of the half hour, waits while a collector run holds its lease, once a half hour.
            const [{ getSql }, { runCollectorTail }] = await Promise.all([import("@/lib/db"), import("@/lib/jobs/tail.server")]);
            const r = await runCollectorTail(await getSql());
            return Response.json({ ...r, ok: r.ok !== false }, { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "bets13-maker") {
            // bets13: the recorder of 2026-12-08-kalshi-dear-maker-tapes-forward (rules: 2026-12-22-bets13-kalshi-dear-
            // maker-recorder-rules). Paper orders are stored rows only; nothing can place an order. Inside the write window
            // only; bets-grade.yml calls it after the hot quotes and before grading. dry=1 reads the store only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, ran: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runMakerJob }, { shownStatus }] = await Promise.all([import("@/lib/db"), import("@/lib/bets13/maker.server"), import("@/lib/bets13/maker")]);
            const sql = await getSql();
            const run = await runMakerJob(sql, { dry: params.get("dry") === "1", budgetMs: 20_000 });
            await (await import("@/lib/net-meter")).flushNetMeter(sql).catch(() => 0);
            // algo14: counts only until the test is judged.
            return Response.json({ ...run, ...(run.status ? { status: shownStatus(run.status) } : {}) }, { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "bets13-coverage-grade") {
            // bets13: the grader of 2026-12-08-coverage-spike-forward (readings: 2026-12-22-bets13-coverage-spike-grader-
            // readings). Store only, inside the write window only; signals1-grade.yml calls it. dry=1 writes nothing.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, ran: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { runCoverageGrade }] = await Promise.all([import("@/lib/db"), import("@/lib/bets13/coverage-grade.server")]);
            return Response.json(await runCoverageGrade(await getSql(), { dry: params.get("dry") === "1" }), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "bets-grade") {
            // The Kalshi and Polymarket grading job alone, up to 50 s, inside the write window only (bets-grade.yml calls it).
            const [{ getSql }, { runBetsGradeJob }] = await Promise.all([import("@/lib/db"), import("@/lib/bets.server")]);
            const sql = await getSql();
            const run = await runBetsGradeJob(sql);
            await (await import("@/lib/net-meter")).flushNetMeter(sql).catch(() => 0);
            return Response.json(run);
          }
          if (modeArg === "sec-filings-on" || modeArg === "sec-filings-off" || modeArg === "ftd-on" || modeArg === "ftd-off") {
            const [{ getSql }, { setSwitch }] = await Promise.all([import("@/lib/db"), import("@/lib/history/switches")]);
            const id = modeArg.startsWith("ftd") ? "ftd" : "sec-filings";
            return Response.json({ ok: true, [id]: await setSwitch(await getSql(), id, modeArg.endsWith("-on")) });
          }
          // models6 audit F11: the live forward records as JSON (the Track record's own scorecard), read-only, so a
          // GitHub Actions job or an auditor can compare live records with their registered backtests.
          if (params.get("scorecard") === "1") {
            const [{ getSql }, { callScorecardCached }] = await Promise.all([import("@/lib/db"), import("@/lib/call-scorecard.server")]);
            return Response.json({ ok: true, scorecard: await callScorecardCached(await getSql()) }, { headers: { "cache-control": "no-store" } });
          }
          const study = params.get("datafound");
          if (study === "j1-stored" || study === "j5-stored") {
            // earn4: only reads what an earlier run left; it never runs the study.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/history/studies.server")]);
            return Response.json({ ok: true, ...(await m.storedStudy(await getSql(), study === "j1-stored" ? "j1" : "j5")) }, { headers: { "cache-control": "no-store" } });
          }
          if (study === "j1-right" || study === "j1-right-stored") {
            // earn6: J1 on the right clock (2026-12-30-earn6-filing-reaction-right-clock). Store only; scored once.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/history/j1-right.server")]), sql = await getSql();
            return Response.json({ ok: true, ...(study === "j1-right" ? await m.runJ1Right(sql) : { stored: await m.storedJ1Right(sql) }) }, { headers: { "cache-control": "no-store" } });
          }
          if (study === "j1") {
            // audit33: J1's rows were placed with the SEC's time read hours late. By its own kill rule no study may read them, so it is never scored.
            return Response.json({ ok: false, note: "J1 is not run: its rows are on the late reading of the SEC's time. The same question on the right time is datafound=j1-right." }, { status: 410 });
          }
          if (study === "j5") {
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/history/studies.server")]);
            const sql = await getSql();
            return Response.json({ ok: true, result: await m.runJ5(sql) });
          }
          if (modeArg === "features-on" || modeArg === "features-off") {
            const [{ getSql }, { setFeaturesMode }] = await Promise.all([import("@/lib/db"), import("@/lib/features/write.server")]);
            return Response.json({ ok: true, features: await setFeaturesMode(await getSql(), modeArg === "features-on") });
          }
          if (modeArg === "src5-gate-settle" || modeArg === "src5-event-candles-probe" || modeArg === "src5-event-candles-on" || modeArg === "src5-event-candles-off") {
            // Free sources round 5 (2026-12-25): the props gate's settlement values and event candles (src5/src5.server.ts).
            // Kalshi only through the site's queue; the frozen units are never rewritten. Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/src5/src5.server")]);
            const sql = await getSql();
            const headers = { "cache-control": "no-store" };
            if (modeArg === "src5-gate-settle") {
              const write = params.get("write") === "1";
              if (!write && params.get("dry") !== "1") return Response.json({ ok: false, note: "dry=1 (stores nothing) or write=1 (keeps kv src5-gate-settlements)" }, { status: 400 });
              return Response.json(await m.readGateSettlements(sql, { write }), { headers });
            }
            if (modeArg === "src5-event-candles-probe") {
              if (params.get("dry") !== "1") return Response.json({ ok: false, note: "runs only as dry=1 (it stores nothing)" }, { status: 400 });
              return Response.json(await m.probeEventCandles(sql), { headers });
            }
            return Response.json(await m.setEventCandles(sql, modeArg === "src5-event-candles-on"), { headers });
          }
          if (modeArg === "models7-gate-freeze") {
            // Prediction models round 7 (2026-12-25): the one-time freeze of the props gate's model and b (models7/freeze.server.ts).
            // Reads this site's store only; write=1 is the WRITE that opens the gate's exam weeks. Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const write = params.get("write") === "1";
            if (!write && params.get("dry") !== "1") return Response.json({ ok: false, note: "dry=1 (stores nothing) or write=1 (keeps kv props-gate-frozen once)" }, { status: 400 });
            const [{ getSql }, { gateFreeze }] = await Promise.all([import("@/lib/db"), import("@/lib/models7/freeze.server")]);
            const out = await gateFreeze(await getSql(), { write });
            return Response.json(out, { status: out.ok ? 200 : 409, headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "bp3-check") {
            // Beat the price round 3 (2026-12-26): read only (bp3/inputs.server.ts). props-book-v1's and props-count-v1's
            // rows by write day, source and silent reason; counts only, never an outcome. Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { bp3Check }] = await Promise.all([import("@/lib/db"), import("@/lib/bp3/inputs.server")]);
            return Response.json(await bp3Check(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "bp4-check") {
            // Beat the price round 4 (2026-12-26): read only (bp4/check.server.ts). The settlement-day Weather rows, the
            // btc15 rows' exchange quotes and the Climate rows' own chance, by day; counts only, never an outcome.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { bp4Check }] = await Promise.all([import("@/lib/db"), import("@/lib/bp4/check.server")]);
            return Response.json(await bp4Check(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "models9-gtemp") {
            // Prediction models round 9 (2026-12-26): which source the yearly global temperature question settles on,
            // and gtemp-ytd-v1's reading of it (market.functions.ts gtempDryRead). Kalshi through the site's paced queue
            // only; kv reads of the two kept copies; writes nothing. Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const out = await (await import("@/lib/market.functions")).gtempDryRead();
            return Response.json(out, { status: out.ok ? 200 : 409, headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "models9-check") {
            // Prediction models round 9 (2026-12-27): store only, counts and stored reasons only (models9/check.server.ts).
            // Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { models9Check }] = await Promise.all([import("@/lib/db"), import("@/lib/models9/check.server")]);
            return Response.json(await models9Check(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "models8-exam-check") {
            // Prediction models round 8 (2026-12-26): the props gate's exam reader (props-exam/check.server.ts). Reads this
            // site's store only, writes nothing, prints counts and a hash and never a score. Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { models8ExamCheck }] = await Promise.all([import("@/lib/db"), import("@/lib/props-exam/check.server")]);
            const out = await models8ExamCheck(await getSql());
            return Response.json(out, { status: out.ok ? 200 : 409, headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "bp5-check" || modeArg === "bp5-nbm-dry" || modeArg === "bp5-nbm-on" || modeArg === "bp5-nbm-off") {
            // Beat the price round 5 (2026-12-26, bp5/): the check reads the store only (counts, never an outcome); the dry
            // read asks NOAA's public bucket once and stores nothing; the switch is one kv row. Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const sql = await getSql();
            const noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "bp5-check") return Response.json(await (await import("@/lib/bp5/check.server")).bp5Check(sql), noStore);
            const m = await import("@/lib/bp5/nbm-read.server");
            if (modeArg === "bp5-nbm-dry") {
              if (params.get("dry") !== "1") return Response.json({ ok: false, note: "the read runs here only as dry=1 (it stores nothing); the warm job keeps it once switched on" }, { status: 400 });
              return Response.json(await m.bp5NbmDry(sql), noStore);
            }
            return Response.json(await m.setBp5NbmMode(sql, modeArg === "bp5-nbm-on"), noStore);
          }
          if (modeArg === "algo1-dry" || modeArg === "algo1-run" || modeArg === "algo1-check" || modeArg === "algo-engine-on" || modeArg === "algo-engine-off") {
            // The learning engine, round 1 (2026-12-26, algo1/): reads this site's store only. The dry scan and the check
            // write nothing; the nightly run writes its own two tables only when the switch is on. Inside the database
            // window only. It proposes; it changes no chance, pick, page or register entry.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/algo1/engine.server")]);
            const sql = await getSql();
            const noStore = { headers: { "cache-control": "no-store" } };
            // algo2: &partial=1 keeps today's rows in the drift read (by default it ends at the start of the UTC day).
            if (modeArg === "algo1-dry") return Response.json(await m.algo1Dry(sql, Date.now(), { partial: params.get("partial") === "1" }), noStore);
            if (modeArg === "algo1-run") return Response.json(await m.algo1Run(sql), noStore);
            if (modeArg === "algo1-check") return Response.json(await m.algo1Check(sql), noStore);
            return Response.json(await m.setAlgoEngine(sql, modeArg === "algo-engine-on"), noStore);
          }
          if (modeArg === "bp9-check") {
            // Beat the price round 9 (2026-12-27, bp9/): reads the store only. Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            return Response.json(await (await import("@/lib/bp9/check.server")).bp9Check(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "bp8-check") {
            // Beat the price round 8 (2026-12-27, bp8/): reads the store only (our own stored chances, never an outcome).
            // Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            return Response.json(await (await import("@/lib/bp8/check.server")).bp8Check(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "bp7-check") {
            // Beat the price round 7 (2026-12-26, bp7/): reads the store only (stored prices and our chances, never an
            // outcome). Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            return Response.json(await (await import("@/lib/bp7/check.server")).bp7Check(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "algo2-check" || modeArg === "algo2-rule-dry" || modeArg === "algo2-nightly") {
            // The learning engine, round 2 (2026-12-27, algo2/): the check and the rule's dry update read the store only
            // and write nothing; algo2-nightly runs the collector's "algo engine" step by hand (the same once-a-night
            // guard: it writes only while kv algo-engine is on, from 00:30Z, once a UTC night). Inside the window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const sql = await getSql();
            const noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "algo2-check") return Response.json(await (await import("@/lib/algo2/check.server")).algo2Check(sql), noStore);
            if (modeArg === "algo2-rule-dry") {
              const r = await (await import("@/lib/algo2/rule.server")).ruleNight(sql, Date.now());
              return Response.json({ ok: true, dry: true, wrote: false, night: r.night, groups: r.groups.map((g) => ({ group: g.state.group, done: g.done, state: g.state, blends: g.blends.length })) }, noStore);
            }
            return Response.json({ ok: true, note: await (await import("@/lib/algo2/nightly.server")).runAlgoNightly(sql) }, noStore);
          }
          if (modeArg === "sig17-scorecard") {
            // Signals round 17 (2026-12-27, sig17/): the weekly progress scorecard. This site's store and the register
            // only, writes nothing. Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/sig17/scorecard.server")]);
            return Response.json(await m.weeklyScorecard(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "src7-check" || modeArg === "src7-wx-more-dry" || modeArg === "src7-wx-more-on" || modeArg === "src7-wx-more-off") {
            // Sources round 7 (2026-12-27, src7/): the check reads the store only (counts, never an outcome value); the dry
            // read is one board read of the nine more series and writes no row and no kept copy; the switch is one kv row.
            // Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/src7/write.server")]);
            const sql = await getSql();
            const noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "src7-check") return Response.json(await m.src7Check(sql), noStore);
            if (modeArg === "src7-wx-more-dry") {
              if (params.get("dry") !== "1") return Response.json({ ok: false, note: "the read runs here only as dry=1 (it stores nothing); the collector writes once switched on" }, { status: 400 });
              return Response.json(await m.src7WxMoreDry(sql), noStore);
            }
            return Response.json(await m.setWxMoreMode(sql, modeArg === "src7-wx-more-on"), noStore);
          }
          if (modeArg === "sig23-check" || modeArg === "sig23-dry" || modeArg === "sig23-on" || modeArg === "sig23-off" || modeArg === "sig23-describe") {
            // sig23 (2026-12-29, sig23/): the coin, commodity and currency reading records. Counts only until the first year
            // end; the dry read writes nothing; the switch is one kv row. Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/sig23/record.server")]);
            const sql = await getSql();
            const noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "sig23-check") return Response.json(await m.readingsCheck(sql), noStore);
            if (modeArg === "sig23-describe") return Response.json(await m.describeReadings(sql), noStore);
            if (modeArg === "sig23-dry") {
              if (params.get("dry") !== "1") return Response.json({ ok: false, note: "the read runs here only as dry=1 (it stores nothing); the collector writes once switched on" }, { status: 400 });
              return Response.json(await m.readingsDry(sql), noStore);
            }
            return Response.json(await m.setReadingsMode(sql, modeArg === "sig23-on"), noStore);
          }
          if (modeArg === "algo3-dry" || modeArg === "algo3-check") {
            // The learning engine, round 3 (2026-12-27, algo3/): both read the store only and write nothing (the nightly
            // step writes the block). CLV is price only and never changes a shown chance. Inside the window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/algo3/engine.server")]);
            const sql = await getSql();
            const noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "algo3-dry") return Response.json(await m.algo3Dry(sql), noStore);
            return Response.json(await m.algo3Check(sql), noStore);
          }
          if (modeArg === "e2e12-check" || modeArg === "e2e12-acis-dry" || modeArg === "e2e12-acis-on" || modeArg === "e2e12-acis-off") {
            // e2e12 (2026-12-27): the climate-report store's stall. The check reads the store only. The dry read asks ACIS and
            // NOAA NCEI (never api.weather.gov) and stores nothing; on/off writes the feed's switch. Database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/e2e12/check.server")]);
            const sql = await getSql();
            const noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "e2e12-check") {
              const asOf = params.get("asOf");
              if (asOf != null && !Number.isFinite(Date.parse(asOf))) return Response.json({ ok: false, error: "asOf is an ISO time" }, { status: 400 });
              return Response.json(await m.e2e12Check(sql, { asOf: asOf == null ? null : new Date(asOf).toISOString() }), noStore);
            }
            const f = await import("@/lib/e2e12/acis-feed.server");
            if (modeArg === "e2e12-acis-dry") return Response.json(await f.acisDry(sql), noStore);
            return Response.json(await f.setFeed(sql, modeArg === "e2e12-acis-on"), noStore);
          }
          if (modeArg === "bp15-cbb-dry") {
            // bp15 (2026-12-28): the owner's dry read of CollegeBasketballData. Asks nothing without go=1. Database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { cbbDry }] = await Promise.all([import("@/lib/db"), import("@/lib/bp15/cbb.server")]);
            return Response.json(await cbbDry({ sql: await getSql() }, params.get("go") === "1"), { headers: { "Cache-Control": "no-store" } });
          }
          if (modeArg === "algo13-cbb-fit") {
            // algo13 (2026-12-28): last season's home edge and Elo scale, two calls once ever, none without go=1. Database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { cbbFit }] = await Promise.all([import("@/lib/db"), import("@/lib/bp15/cbb.server")]);
            return Response.json(await cbbFit({ sql: await getSql() }, params.get("go") === "1"), { headers: { "Cache-Control": "no-store" } });
          }
          if (modeArg === "bp13-map") {
            // bp13 (2026-12-28): read only, store only. Database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { bp13Map }] = await Promise.all([import("@/lib/db"), import("@/lib/bp13/map.server")]);
            return Response.json(await bp13Map(await getSql()), { headers: { "Cache-Control": "no-store" } });
          }
          if (modeArg === "weak48-acis-dry") {
            // weak48 (2026-12-29): counts only, store only. Database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { acisDryCounts }] = await Promise.all([import("@/lib/db"), import("@/lib/weak48/acis-dry.server")]);
            return Response.json(await acisDryCounts(await getSql()), { headers: { "Cache-Control": "no-store" } });
          }
          if (modeArg === "bp12-check") {
            // bp12 (2026-12-28): counts only, store only. Database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, { bp12Check }] = await Promise.all([import("@/lib/db"), import("@/lib/bp12/check.server")]);
            return Response.json(await bp12Check(await getSql()), { headers: { "Cache-Control": "no-store" } });
          }
          if (modeArg === "bp11-correction-dry" || modeArg === "bp11-correction-check" || modeArg === "bp11-correction-on" || modeArg === "bp11-correction-off") {
            // bp11 (2026-12-27): the second source of the station correction's readings. Never asks api.weather.gov or ACIS;
            // the dry read asks Open-Meteo's previous runs, as the board does. Database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const sql = await getSql();
            const noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "bp11-correction-on" || modeArg === "bp11-correction-off") return Response.json(await (await import("@/lib/bp11/correction.server")).setCorrection(sql, modeArg === "bp11-correction-on"), noStore);
            return Response.json(await (await import("@/lib/weather.functions")).correctionRoute(sql, modeArg === "bp11-correction-dry"), noStore);
          }
          if (modeArg === "algo4-dry" || modeArg === "algo4-check") {
            // The learning engine, round 4 (2026-12-27, algo4/): both read the store only and write nothing (the nightly
            // step writes the block). Nothing here changes a shown chance. Inside the window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/algo4/engine.server")]);
            const sql = await getSql();
            const noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "algo4-dry") return Response.json(await m.algo4Dry(sql), noStore);
            return Response.json(await m.algo4Check(sql), noStore);
          }
          if (modeArg === "algo5-dry" || modeArg === "algo5-check") {
            // The learning engine, round 5 (2026-12-28, algo5/): both read the store only and write nothing (the nightly
            // step writes the block). Nothing here changes a shown chance. Inside the window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/algo5/engine.server")]);
            const sql = await getSql();
            const noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "algo5-dry") return Response.json(await m.algo5Dry(sql), noStore);
            return Response.json(await m.algo5Check(sql), noStore);
          }
          if (modeArg === "algo6-air-dry" || modeArg === "algo6-air-on" || modeArg === "algo6-air-off") {
            // algo6 (2026-12-28): the rain and wind copy behind wx-joint-v1. The dry read asks Open-Meteo once a station and
            // stores nothing; the switch is one kv row. Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/algo6/air-read.server")]);
            const noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg !== "algo6-air-dry") return Response.json(await m.setAirMode(await getSql(), modeArg === "algo6-air-on"), noStore);
            if (params.get("dry") !== "1") return Response.json({ ok: false, note: "the read runs here only as dry=1 (it stores nothing); the warm job keeps it once switched on" }, { status: 400 });
            return Response.json(await m.airDry(await getSql()), noStore);
          }
          if (modeArg === "src21-dry" || modeArg === "src21-on" || modeArg === "src21-off") {
            // src21 (2026-12-28): the replacements for three stopped sources: feed=bea (FRED), feed=canada (BIS), feed=news
            // (Federal Register documents from GovInfo). src21-dry&dry=1 reads one and stores nothing; src21-on lets the
            // collector keep it; src21-off stops it.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/src21/feeds.server")]);
            const noStore = { headers: { "cache-control": "no-store" } };
            const feed = m.FEEDS.find((f) => f === params.get("feed"));
            if (!feed) return Response.json({ ok: false, note: `feed must be one of ${m.FEEDS.join(", ")}` }, { status: 400 });
            if (modeArg !== "src21-dry") return Response.json(await m.setSrc21(await getSql(), feed, modeArg === "src21-on"), noStore);
            if (params.get("dry") !== "1") return Response.json({ ok: false, note: "the read runs here only as dry=1 (it stores nothing); the collector keeps it once switched on" }, { status: 400 });
            return Response.json(await (feed === "bea" ? m.dryBea() : feed === "canada" ? m.dryCanada() : (await import("@/lib/govinfo.server")).dryFrNews()), noStore);
          }
          if (modeArg === "src21-compare" || modeArg === "src21-compare-on" || modeArg === "src21-compare-off") {
            // src21-d (2026-12-28): the side-by-side count of Marketstack and Yahoo closes (src21/compare.server.ts). Asks no
            // outside host; no page, grade or record reads it.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/src21/compare.server")]);
            const noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg !== "src21-compare") return Response.json(await m.setCompare(await getSql(), modeArg === "src21-compare-on"), noStore);
            return Response.json(await (params.get("dry") === "1" ? m.compareDry(await getSql()) : m.compareKept(await getSql())), noStore);
          }
          if (modeArg === "voices-dry" || modeArg === "voices-on" || modeArg === "voices-off" || modeArg === "voices-check" || modeArg === "voices-lot") {
            // sent1 (2026-12-30): public posts, public comments and central banks' speeches. No page, chance or test reads them.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/voices/store.server")]);
            const noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "voices-check") return Response.json(await m.checkVoices(await getSql()), noStore);
            const feed = m.FEEDS.find((f) => f === params.get("feed"));
            if (!feed) return Response.json({ ok: false, note: `feed must be one of ${m.FEEDS.join(", ")}` }, { status: 400 });
            if (modeArg === "voices-lot") return feed === "speeches" || feed === "writing" ? Response.json({ ok: false, note: "speeches and articles have no lot" }, { status: 400 }) : Response.json(await m.voicesLot(await getSql(), feed, (params.get("seed") ?? "").slice(0, 60) || "sent1 pairs 2026-12-30"), noStore);
            if (modeArg !== "voices-dry") return Response.json(await m.setVoices(await getSql(), feed, modeArg === "voices-on"), noStore);
            if (params.get("dry") !== "1") return Response.json({ ok: false, note: "the read runs here only as dry=1 (it stores nothing); the collector keeps it once switched on" }, { status: 400 });
            return Response.json(await m.dryVoices(feed), noStore);
          }
          if (modeArg === "src22-dry" || modeArg === "src22-on" || modeArg === "src22-off" || modeArg === "src22-check") {
            // src22 (2026-12-30): station forecasts of the German weather service and the CFTC's weekly positions. No page,
            // chance or test reads either. src22-dry&dry=1 reads one and stores nothing; src22-on lets the collector keep it.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/src22/feeds.server")]);
            const noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "src22-check") return Response.json(await m.checkSrc22(await getSql()), noStore);
            const feed = m.FEEDS.find((f) => f === params.get("feed"));
            if (!feed) return Response.json({ ok: false, note: `feed must be one of ${m.FEEDS.join(", ")}` }, { status: 400 });
            if (modeArg !== "src22-dry") return Response.json(await m.setSrc22(await getSql(), feed, modeArg === "src22-on"), noStore);
            if (params.get("dry") !== "1") return Response.json({ ok: false, note: "the read runs here only as dry=1 (it stores nothing); the collector keeps it once switched on" }, { status: 400 });
            return Response.json(await (feed === "stations" ? m.dryStations(await getSql()) : m.dryPositions(await getSql())), noStore);
          }
          if (modeArg?.startsWith("history-fills")) {
            // sig24 (2026-12-30): the sessions the stored long price history lacks, filled from closes the site already holds.
            // Store reads only. A run is named, adds rows beside the history and can be taken out again.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/sig24/history-fills.server")]);
            const noStore = { headers: { "cache-control": "no-store" } };
            const sql = await getSql();
            if (modeArg === "history-fills-screener" || modeArg === "history-fills-screener-undo") {
              // The Screener's own packs: closes copied from Marketstack at another price than the site's daily close.
              const u = await import("@/lib/sig24/universe-clean.server");
              const name = /^[a-z0-9-]{3,40}$/.exec(params.get("run") ?? "")?.[0] ?? null;
              if (modeArg.endsWith("-undo")) return name ? Response.json(await u.undoUniverse(sql, name), noStore) : Response.json({ ok: false, note: "name the run to take back" }, { status: 400 });
              if ((params.get("dry") === "1") === Boolean(name)) return Response.json({ ok: false, note: "either dry=1 (stores nothing) or run=NAME" }, { status: 400 });
              return Response.json(await u.cleanUniverse(sql, { run: name, after: params.get("after") ?? "", until: Date.now() + 120_000 }), noStore);
            }
            if (modeArg === "history-fills-check") return Response.json(await m.checkFills(sql), noStore);
            if (modeArg === "history-fills-on" || modeArg === "history-fills-off") return Response.json(await m.setFills(sql, modeArg === "history-fills-on"), noStore);
            const run = /^[a-z0-9-]{3,40}$/.exec(params.get("run") ?? "")?.[0] ?? null;
            if (modeArg === "history-fills-undo") return run ? Response.json(await m.undoFills(sql, run), noStore) : Response.json({ ok: false, note: "name the run to take out" }, { status: 400 });
            const dry = params.get("dry") === "1";
            if (modeArg !== "history-fills" || dry === Boolean(run)) return Response.json({ ok: false, note: "either dry=1 (stores nothing) or run=NAME" }, { status: 400 });
            return Response.json(await m.fillHistory(sql, { run, after: params.get("after") ?? "", all: params.get("all") === "1", until: Date.now() + 120_000 }), noStore);
          }
          if (modeArg === "algo8-runs-dry" || modeArg === "algo8-runs-on" || modeArg === "algo8-runs-off") {
            // algo8 (2026-12-28): when the Weather board's three models last ran, so each Weather row can say how old its
            // forecast was. The dry read asks three small files and stores nothing. Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/algo8/run-read.server")]);
            const noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg !== "algo8-runs-dry") return Response.json(await m.setRunsMode(await getSql(), modeArg === "algo8-runs-on"), noStore);
            if (params.get("dry") !== "1") return Response.json({ ok: false, note: "the read runs here only as dry=1 (it stores nothing); the warm job keeps it once switched on" }, { status: 400 });
            return Response.json(await m.runsDry(await getSql()), noStore);
          }
          if (modeArg === "outside-history-rest" || modeArg === "models4-props-read" || modeArg === "models4-weather-read" || modeArg === "buys-map") {
            // audit34: four readings somebody starts. Counts first; go=1 scores once, keeps the answer and refuses while an open
            // test holds the contracts. Inside the database window only. No outside request.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const sql = await getSql(), go = params.get("go") === "1";
            const out =
              modeArg === "outside-history-rest" ? await (await import("@/lib/audit34/view-rest.server")).outsideHistoryRest(sql, { go })
              : modeArg === "buys-map" ? await (await import("@/lib/audit34/buys-map.server")).buysMap(sql, { go })
              : await (await import("@/lib/audit34/models4.server")).models4Read(sql, modeArg === "models4-props-read" ? "props" : "trail", { go });
            return Response.json(out, { status: out.ok ? 200 : 409, headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "test-days" || modeArg === "props-gate-decide") {
            // audit33: what somebody has to start, and the one step that decides the props gate. Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const sql = await getSql(), noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "test-days") return Response.json(await (await import("@/lib/audit33/dated.server")).testDays(sql), noStore);
            const out = await (await import("@/lib/audit33/gate-decision.server")).decidePropsGate(sql, { go: params.get("go") === "1" });
            return Response.json(out, { status: out.ok ? 200 : 409, ...noStore });
          }
          if (modeArg === "algo10-calendar") {
            // The learning engine, round 10 (2026-12-28, algo10/): every look the register names in a year. Read only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const { getSql } = await import("@/lib/db");
            const year = /^20\d\d$/.test(params.get("year") ?? "") ? (params.get("year") as string) : "2027";
            return Response.json(await (await import("@/lib/algo10/calendar.server")).algo10Calendar(await getSql(), Date.now(), year), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "looks" || modeArg === "algo7-looks" || modeArg === "algo8-looks" || modeArg === "algo9-looks") {
            // The learning engine, round 11 (2026-12-28, algo11/): every look goes through here; the older names answer their
            // part. Counts only until a look is due, then it is read once and kept in kv. Inside the window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/algo11/looks.server")]);
            return Response.json(await m.answerLooks(await getSql(), modeArg, Date.now(), { dry: params.get("dry") === "1", only: params.get("id") ?? undefined }), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "algo26-starts") {
            // algo26: where the rows of each forward record on games stood against the start. Times and ids only (algo26/starts.server.ts).
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const sql = await (await import("@/lib/db")).getSql();
            return Response.json(await (await import("@/lib/algo26/starts.server")).countAllStarts(sql, params.get("record"), { from: params.get("from"), to: params.get("to") }), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "algo27-prices") {
            // algo27: every daily price on a Kalshi game against the game's start, walked in parts. Times and ids only (algo27/prices.server.ts).
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const sql = await (await import("@/lib/db")).getSql();
            return Response.json(await (await import("@/lib/algo27/prices.server")).countPrices(sql, params.get("what"), params.get("after")), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "algo28-starts") {
            // algo28: where the known starts come from, the exchanges' other times beside them, how old the prices behind a BUY were, and
            // the BUYs made after a known start. Times and ids only (algo28/says.server.ts).
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const sql = await (await import("@/lib/db")).getSql();
            return Response.json(await (await import("@/lib/algo28/says.server")).countStarts(sql, params.get("what"), params.get("after")), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "algo29-on" || modeArg === "algo29-off" || modeArg === "algo29-status") {
            // algo29: the switches and the counts of the BUYs that know the score (algo29/live.server.ts). Never a result.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const sql = await (await import("@/lib/db")).getSql();
            if (modeArg === "algo29-status" && params.get("what") === "late") return Response.json(await (await import("@/lib/algo29/late.server")).lateBuys(sql, params.get("after")), { headers: { "cache-control": "no-store" } });
            const { scoreStatus, setScoreSwitch } = await import("@/lib/algo29/live.server");
            return Response.json(modeArg === "algo29-status" ? await scoreStatus(sql) : await setScoreSwitch(sql, params.get("what"), modeArg === "algo29-on"), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "kpm158-on" || modeArg === "kpm158-off" || modeArg === "kpm158-status") {
            // kpm158: the switches and the counts of our own coin chance (kpm158/live.server.ts). Never a result.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const sql = await (await import("@/lib/db")).getSql();
            const { coinStatus, setCoinSwitch } = await import("@/lib/kpm158/live.server");
            return Response.json(modeArg === "kpm158-status" ? await coinStatus(sql) : await setCoinSwitch(sql, params.get("what"), modeArg === "kpm158-on"), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "kpm166-on" || modeArg === "kpm166-off" || modeArg === "kpm166-status") {
            // kpm166: the switches and the counts of the bookmakers' lines (kpm166/lines.server.ts). Never a result.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const sql = await (await import("@/lib/db")).getSql();
            const { lineStatus, setLineSwitch } = await import("@/lib/kpm166/lines.server");
            return Response.json(modeArg === "kpm166-status" ? await lineStatus(sql) : await setLineSwitch(sql, params.get("what"), modeArg === "kpm166-on"), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "algo21-on" || modeArg === "algo21-off") {
            // The learning engine, round 21: the switch of a judge built off (algo21/switch.server.ts).
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const sql = await (await import("@/lib/db")).getSql();
            return Response.json(await (await import("@/lib/algo21/switch.server")).setJudge(sql, params.get("id"), modeArg === "algo21-on"), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "algo14-check") {
            // The learning engine, round 14: what the kept bulletins hold and which kept answers exist. Read only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const sql = await (await import("@/lib/db")).getSql();
            return Response.json(await (await import("@/lib/algo14/check.server")).algo14Check(sql), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "algo17-dry") {
            // The learning engine, round 17: what the drift alarm would have said. Read only; no page reads it.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const sql = await (await import("@/lib/db")).getSql();
            return Response.json(await (await import("@/lib/algo17/drift.server")).algo17Dry(sql), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "algo8-check" || modeArg === "algo9-check") {
            // The learning engine, rounds 8 and 9: counts of what their steps stored. Read only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const sql = await (await import("@/lib/db")).getSql();
            return Response.json(modeArg === "algo9-check" ? await (await import("@/lib/algo9/engine.server")).algo9Check(sql) : await (await import("@/lib/algo8/engine.server")).algo8Check(sql), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "algo6-dry" || modeArg === "algo6-check") {
            // The learning engine, round 6 (2026-12-28, algo6/): both read the store only and write nothing (the nightly
            // step writes the block). Nothing here changes a shown chance. Inside the window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/algo6/engine.server")]);
            const sql = await getSql();
            const noStore = { headers: { "cache-control": "no-store" } };
            if (modeArg === "algo6-dry") return Response.json(await m.algo6Dry(sql), noStore);
            return Response.json(await m.algo6Check(sql), noStore);
          }
          if (modeArg === "bp-scoreboard" || modeArg === "bp2-check") {
            // Beat the price round 2 (2026-12-26): read-only routes (bp2/scoreboard.server.ts). This site's store only,
            // writes nothing. Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/bp2/scoreboard.server")]);
            const sql = await getSql();
            const out = modeArg === "bp-scoreboard" ? await m.bpScoreboard(sql, { group: params.get("group") }) : await m.bp2Check(sql);
            return Response.json(out, { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "src6-exam-injuries" || modeArg === "src6-exam-injuries-on" || modeArg === "src6-exam-injuries-off" || modeArg === "src6-exam-injuries-check") {
            // Free sources round 6 (2026-12-26): the props gate's exam weeks' injury lists read by the site itself
            // (src6/exam-injuries.server.ts). The dry read is one request and stores nothing; the switch is one kv row;
            // the check reads the store only. Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m, { EXAM_INJURIES_2026 }] = await Promise.all([import("@/lib/db"), import("@/lib/src6/exam-injuries.server"), import("@/lib/props-exam/injuries-exam-2026")]);
            const sql = await getSql();
            if (modeArg === "src6-exam-injuries") {
              if (params.get("dry") !== "1") return Response.json({ ok: false, note: "the read runs here only as dry=1 (it stores nothing); the collector's step keeps the weeks once switched on" }, { status: 400 });
              const out = await m.src6ExamInjuriesDry(sql, { committed: EXAM_INJURIES_2026 });
              return Response.json(out, { status: out.ok ? 200 : 409, headers: { "cache-control": "no-store" } });
            }
            if (modeArg === "src6-exam-injuries-check") return Response.json(await m.src6ExamInjuriesCheck(sql, { committed: EXAM_INJURIES_2026 }), { headers: { "cache-control": "no-store" } });
            return Response.json(await m.setExamInjuries(sql, modeArg === "src6-exam-injuries-on"), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "src1-probe" || modeArg === "src1-on" || modeArg === "src1-off") {
            // Free sources round 1 (2026-12-24): the dry probe reads each new host once and stores nothing; the switch
            // is one kv row. Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const m = await import("@/lib/src1.server");
            if (modeArg === "src1-probe") {
              if (params.get("dry") !== "1") return Response.json({ ok: false, note: "the probe runs only as dry=1 (it stores nothing)" }, { status: 400 });
              return Response.json(await m.probeSrc1({}, params.get("only")), { headers: { "cache-control": "no-store" } });
            }
            return Response.json(await m.setSrc1Mode(modeArg === "src1-on", {}, params.get("only")), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "src2-probe" || modeArg === "src2-on" || modeArg === "src2-off") {
            // Free sources round 2 (2026-12-25): the dry probe reads the NWS product list and one MOS bulletin and stores
            // nothing; the switch is one kv row. Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const m = await import("@/lib/src2.server");
            if (modeArg === "src2-probe") {
              if (params.get("dry") !== "1") return Response.json({ ok: false, note: "the probe runs only as dry=1 (it stores nothing)" }, { status: 400 });
              return Response.json(await m.probeSrc2(), { headers: { "cache-control": "no-store" } });
            }
            return Response.json(await m.setSrc2Mode(modeArg === "src2-on"), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "src4-gate-probe" || modeArg === "src4-gate-on" || modeArg === "src4-gate-off" || modeArg === "src4-check") {
            // Free sources round 4 (2026-12-25): the dry probe asks Kalshi's archive at most 3 times and stores nothing;
            // the switch is one kv row; the check reads counts only. Inside the database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/src4/gate-archive.server")]);
            const sql = await getSql();
            if (modeArg === "src4-gate-probe" || modeArg === "src4-check") {
              if (params.get("dry") !== "1") return Response.json({ ok: false, note: "runs only as dry=1 (it stores nothing)" }, { status: 400 });
              return Response.json(modeArg === "src4-gate-probe" ? await m.probeGateArchive(sql) : await m.src4Check(sql), { headers: { "cache-control": "no-store" } });
            }
            return Response.json(await m.setGateArchive(sql, modeArg === "src4-gate-on"), { headers: { "cache-control": "no-store" } });
          }
          if (modeArg === "marketstack-on" || modeArg === "marketstack-off") {
            const [{ getSql }, { setMarketstackMode }] = await Promise.all([import("@/lib/db"), import("@/lib/marketstack.server")]);
            const state = await setMarketstackMode(await getSql(), modeArg === "marketstack-on");
            return Response.json({ ok: true, marketstack: { on: state.on, plan: state.plan, countedPer: state.cost, steps: state.steps } });
          }
          if (modeArg === "universe-on" || modeArg === "universe-off") {
            const [{ getSql }, { setUniverseMode }] = await Promise.all([import("@/lib/db"), import("@/lib/universe-wide.server")]);
            const state = await setUniverseMode(await getSql(), modeArg === "universe-on");
            return Response.json({ ok: true, universe: { on: state.on } });
          }
          const uw = params.get("universe");
          if (uw) {
            const started = Date.now();
            const [{ getSql }, u, { TICK_MS }] = await Promise.all([import("@/lib/db"), import("@/lib/universe-wide.server"), import("@/lib/function-limits")]);
            const sql = await getSql();
            if (uw === "run") {
              const run = await u.runUniverse(sql, { until: started + Math.min(TICK_MS, 240_000) });
              await (await import("@/lib/net-meter")).flushNetMeter(sql).catch(() => 0);
              return Response.json({ ok: !/failed|stopped/.test(run.note), note: run.note, ms: Date.now() - started });
            }
            if (uw === "status") return Response.json({ ok: true, ...(await u.universeHealth(sql)) });
            return Response.json({ ok: false, error: "universe is one of run, status" }, { status: 400 });
          }
          const sc = params.get("screener");
          if (sc) {
            // screener2: every US listing with a stored close in the Screener (screener-every.server.ts). Store only.
            const started = Date.now();
            const [{ getSql }, e, { TICK_MS }] = await Promise.all([import("@/lib/db"), import("@/lib/screener-every.server"), import("@/lib/function-limits")]);
            const sql = await getSql();
            if (sc === "build") {
              try {
                const note = await e.buildScreenerRows(sql, { until: started + Math.min(TICK_MS, 150_000) });
                return Response.json({ ok: true, note, ms: Date.now() - started });
              } catch (error) {
                return Response.json({ ok: false, note: `screener every stock failed: ${error instanceof Error ? error.message.slice(0, 200) : "unknown"}`, ms: Date.now() - started });
              }
            }
            if (sc === "census") return Response.json({ ok: true, census: await e.storeCensus(sql), ms: Date.now() - started });
            if (sc === "grade") {
              // screener3: the forward record's grader, alone, inside the write window only (screener-grade.yml). Store
              // only; not a collector step, so the grade lane is untouched.
              const { tickWindowOpen } = await import("@/lib/tick-window");
              if (!tickWindowOpen(new Date())) return Response.json({ ok: false, ran: false, why: "outside the database window" }, { status: 409 });
              const { runScreenerGrade } = await import("@/lib/screener-forward.server");
              return Response.json(await runScreenerGrade(sql, { budgetMs: 40_000 }), { headers: { "cache-control": "no-store" } });
            }
            if (sc === "status") {
              const state = await e.readEveryState(sql);
              return Response.json({ ok: true, coverage: e.reconText(state.recon), coverageFirst: e.reconText(state.reconFirst), state });
            }
            return Response.json({ ok: false, error: "screener is one of build, census, status, grade" }, { status: 400 });
          }
          const outside = params.get("outside");
          if (outside) {
            // sources2 round 2 (2026-12-19): the outside as-of store (outside_asof) for models, newest vintage per day.
            if (outside !== "asof") return Response.json({ ok: false, error: "outside is asof" }, { status: 400 });
            const [{ getSql }, s2] = await Promise.all([import("@/lib/db"), import("@/lib/sources2.server")]);
            const rows = await s2.readOutsideAsOf(await getSql(), { before: params.get("before") ?? new Date().toISOString(), series: params.get("series"), ids: (params.get("ids") ?? "").split(",").filter(Boolean), limit: Number(params.get("limit") ?? 5000) });
            return Response.json({ ok: true, before: params.get("before"), n: rows.length, rows, rule: "only rows known at or before `before` (known_at) and timed at or before it (as_of); the newest such vintage of each day" });
          }
          const ms = params.get("marketstack");
          if (ms) {
            const started = Date.now();
            const [{ getSql }, m, { TICK_MS }] = await Promise.all([import("@/lib/db"), import("@/lib/marketstack.server"), import("@/lib/function-limits")]);
            const sql = await getSql();
            const flush = async () => void (await (await import("@/lib/net-meter")).flushNetMeter(sql).catch(() => 0));
            const name = params.get("name") ?? "";
            const set = (state: { plan: string; cost: string; display: string; steps: Record<string, boolean> } | null, error: string) => (state ? Response.json({ ok: true, plan: state.plan, countedPer: state.cost, display: state.display, steps: state.steps }) : Response.json({ ok: false, error }, { status: 400 }));
            if (ms === "probe") {
              const probe = await m.probeMarketstack(sql);
              await flush();
              return Response.json({ ok: probe.steps.some((x) => x.ok), probe, ms: Date.now() - started });
            }
            if (ms === "probe-live") {
              const live = await m.probeMarketstackLive(sql);
              await flush();
              return Response.json({ ok: live.steps.some((x) => x.ok), live, ms: Date.now() - started });
            }
            if (ms === "run") {
              const run = await m.runMarketstack(sql, { until: started + Math.min(TICK_MS, m.ROUTE_MS), source: "jobs route", maxRequests: m.ROUTE_REQUESTS, maxHistory: m.ROUTE_HISTORIES });
              await flush();
              return Response.json({ ok: !/ failed|stopped/.test(run.note), note: run.note, requests: run.requests, ms: Date.now() - started });
            }
            if (ms === "status") return Response.json({ ok: true, ...(await m.marketstackHealth(sql)) });
            if (ms === "asof") {
              const rows = await m.readMarketstackAsOf(sql, { before: params.get("before") ?? new Date().toISOString(), series: params.get("series"), ids: (params.get("ids") ?? "").split(",").filter(Boolean), limit: Number(params.get("limit") ?? 5000) });
              return Response.json({ ok: true, before: params.get("before"), n: rows.length, rows, rule: "only rows known at or before `before` (known_at) and timed at or before it (as_of)" });
            }
            if (ms === "plan") return set(await m.setMarketstackPlan(sql, name), "name is one of free, basic, professional, business");
            if (ms === "cost") return set(await m.setMarketstackCost(sql, name), "name is symbol or request");
            if (ms === "display") return set(await m.setMarketstackDisplay(sql, name), "name is on or research");
            if (ms === "step") return set(await m.setMarketstackStep(sql, name, params.get("on") !== "0"), "name is one of directory, eod, history, misc, accuracy, fill, realtime");
            if (ms === "clear") return set(await m.clearMarketstackRefusals(sql), "");
            if (ms === "accuracy-again") return set(await m.restartAccuracy(sql), "");
            if (ms === "history-again") {
              const r = await m.resetMarketstackHistory(sql);
              return Response.json({ ok: !!r.state, reset: r.reset, toRead: r.state?.queue.histTodo ?? null, steps: r.state?.steps ?? null, text: r.state ? `${r.reset} tickers called empty or failed are back in the history queue, in today's spelling; the reasons kept so far are cleared` : "never switched on" });
            }
            return Response.json({ ok: false, error: "marketstack is one of probe, probe-live, run, status, asof, plan, cost, step, display, clear, accuracy-again, history-again" }, { status: 400 });
          }
          if (params.get("runs") === "graders") {
            // weak5 (W5): the Kalshi graders' causes over the last 48 hours of stored runs (reads only).
            const [{ getSql }, gc] = await Promise.all([import("@/lib/db"), import("@/lib/weak5/grader-causes")]);
            const rows = (await (await getSql()).query(gc.GRADER_RUNS_SQL)) as unknown as Array<{ at: string; note: string | null }>;
            return Response.json({ ok: true, ...gc.graderCauses(rows) }, { headers: { "cache-control": "no-store" } });
          }
          if (params.get("runs") === "failures") {
            // weak3 (W5): the last 48 hours of collector runs that failed for a new reason, step and note each (reads only).
            const [{ getSql }, rf] = await Promise.all([import("@/lib/db"), import("@/lib/weak3/run-failures")]);
            const rows = (await (await getSql()).query(rf.RUN_FAILURES_SQL)) as unknown as Array<{ at: string; ok: boolean | null; note: string | null }>;
            return Response.json({ ok: true, ...rf.freshFailures(rows) }, { headers: { "cache-control": "no-store" } });
          }
          const backup = params.get("backup");
          if (backup) {
            // infra-b (2026-12-14): the weekly encrypted export reads the irreplaceable tables page by page (backup.ts).
            const [{ getSql }, b] = await Promise.all([import("@/lib/db"), import("@/lib/backup.server")]);
            const sql = await getSql();
            const noStore = { headers: { "cache-control": "no-store" } };
            if (backup === "list") return Response.json({ ok: true, tables: await b.backupList(sql) }, noStore);
            if (backup !== "page") return Response.json({ ok: false, error: "backup is one of list, page" }, { status: 400 });
            let after: string[] | null = null;
            try {
              const raw = params.get("after");
              after = raw ? (JSON.parse(raw) as unknown[]).map(String) : null;
            } catch {
              return Response.json({ ok: false, error: "after is the JSON array the last page returned as next" }, { status: 400 });
            }
            const page = await b.backupPage(sql, params.get("table") ?? "", after, Number(params.get("limit") ?? 2000)).catch((e: unknown) => ({ error: e instanceof Error ? e.message.slice(0, 200) : "the page could not be read" }));
            if (!page) return Response.json({ ok: false, error: "table is one of the listed backup tables (backup=list)" }, { status: 400 });
            if ("error" in page) return Response.json({ ok: false, error: page.error }, { status: 500 });
            return Response.json({ ok: true, ...page }, noStore);
          }
          const o1 = params.get("outside1");
          if (o1) {
            // outside1: read only, database window only. inventory: every open event by family, its outside view before
            // (the stored one alone) and after (the ladder), and why there is none; rates: the base-rate table worked out
            // now and not kept; forward: the ladder's forward record and, from its judge date, its grade (printed only).
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            const [{ getSql }, L] = await Promise.all([import("@/lib/db"), import("@/lib/outside1/ladder.server")]);
            const sql = await getSql();
            const noStore = { headers: { "cache-control": "no-store" } };
            if (o1 === "inventory") return Response.json(await L.readInventory(sql), noStore);
            if (o1 === "rates") return Response.json(await L.readRatesDry(sql), noStore);
            if (o1 === "forward") return Response.json(await L.readForward(sql), noStore);
            return Response.json({ ok: false, error: "outside1 is one of inventory, rates, forward" }, { status: 400 });
          }
          const o2 = params.get("outside2");
          if (o2) {
            // outside2 (register 2026-12-22-outside2-matcher-corpus): read only, database window only. corpus: the
            // hash-drawn candidate pairs of the cross-venue matchers with both wordings and the matchers' verdicts, and the
            // blind labelling list; from the stored board and the stored crowd markets, no outside request, no write.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            if (o2 !== "corpus") return Response.json({ ok: false, error: "outside2 is corpus" }, { status: 400 });
            const [{ getSql }, C] = await Promise.all([import("@/lib/db"), import("@/lib/outside2/corpus.server")]);
            return Response.json(await C.readCorpus(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          const o3 = params.get("outside3");
          if (o3) {
            // outside3 (registers 2026-12-22-outside3-live-record-display and -disagreement): read only, database window
            // only. record: the outside views' forward record per view and kind of question, the disagreement test's
            // units so far and, from its judge date, its grade (printed only; no write).
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, why: "outside the database window" }, { status: 409 });
            if (o3 !== "record") return Response.json({ ok: false, error: "outside3 is record" }, { status: 400 });
            const [{ getSql }, R] = await Promise.all([import("@/lib/db"), import("@/lib/outside3/record.server")]);
            return Response.json(await R.readRecord(await getSql()), { headers: { "cache-control": "no-store" } });
          }
          const infra = params.get("infra");
          if (infra) {
            // infra-a (2026-12-14): whether Yahoo has any daily history for the currencies with none stored (7 requests).
            if (infra !== "fx-check") return Response.json({ ok: false, error: "infra is fx-check" }, { status: 400 });
            const [{ getSql }, x] = await Promise.all([import("@/lib/db"), import("@/lib/tab-extras.server")]);
            const sql = await getSql();
            const out = await x.checkFxSources(sql as never);
            const none = Object.values(out.checks).filter((c) => c.none).map((c) => c.feed);
            return Response.json({ ok: !out.stopped, ...out, text: `${Object.keys(out.checks).length} asked; no daily history at the source: ${none.join(", ") || "none"}${out.stopped ? `; ${out.stopped}` : ""}` }, { headers: { "cache-control": "no-store" } });
          }
          const tg = params.get("tiingo");
          if (tg) {
            const started = Date.now();
            const [{ getSql }, t, { progressText }, { TICK_MS }] = await Promise.all([import("@/lib/db"), import("@/lib/tiingo-research.server"), import("@/lib/tiingo-research"), import("@/lib/function-limits")]);
            const sql = await getSql();
            const flush = async () => void (await (await import("@/lib/net-meter")).flushNetMeter(sql).catch(() => 0));
            if (tg === "probe") {
              const probe = await t.probeTiingo(sql);
              await flush();
              return Response.json({ ok: probe.steps.some((x) => x.ok), probe, ms: Date.now() - started });
            }
            if (tg === "run") {
              const run = await t.runTiingoHistory(sql, { until: started + TICK_MS, source: "jobs route", maxTickers: 30 });
              await flush();
              return Response.json({ ok: !/ failed|stopped/.test(run.note), note: run.note, text: progressText(run.state), ms: Date.now() - started });
            }
            if (tg === "status") return Response.json({ ok: true, ...(await t.tiingoHealth(sql)) });
            if (tg === "plan") {
              const state = await t.setTiingoPlan(sql, params.get("name") ?? "");
              return state ? Response.json({ ok: true, plan: state.plan, quota: await t.quotaNow(sql, state.plan) }) : Response.json({ ok: false, error: "name is one of starter, power, commercial" }, { status: 400 });
            }
            if (tg === "retry-empty") return Response.json({ ok: true, note: await t.retryEmpty(sql) });
            return Response.json({ ok: false, error: "tiingo is one of probe, run, status, plan, retry-empty" }, { status: 400 });
          }
          const rg = params.get("revgrowth");
          if (rg) {
            const started = Date.now();
            const [{ getSql }, h, { progressText }, { TICK_MS }] = await Promise.all([import("@/lib/db"), import("@/lib/revgrowth-history.server"), import("@/lib/revgrowth-history"), import("@/lib/function-limits")]);
            const sql = await getSql();
            if (rg === "run") {
              const run = await h.runRevgrowthHistory(sql, { until: started + TICK_MS, source: "jobs route" });
              await (await import("@/lib/net-meter")).flushNetMeter(sql).catch(() => 0);
              return Response.json({ ok: !/ failed|stopped/.test(run.note), stage: run.stage, note: run.note, text: progressText(run.state), ms: Date.now() - started });
            }
            if (rg === "status") {
              const state = await h.readHistoryState(sql);
              return Response.json({ ok: true, stage: state?.stage ?? "off", text: progressText(state), state });
            }
            if (rg === "results") {
              const kept = await h.readHistoryResults(sql);
              if (!kept) return Response.json({ ok: false, error: "not scored yet" }, { status: 404 });
              return new Response(kept.text, { headers: { "content-type": "text/plain; charset=utf-8" } });
            }
            if (rg === "rows") {
              const part = Number(params.get("part"));
              const body = Number.isInteger(part) && part >= 0 ? await h.storedRows(sql, part) : null;
              if (!body) return Response.json({ ok: false, error: "no stored rows for that group" }, { status: 404 });
              return new Response(new Uint8Array(body), { headers: { "content-type": "application/gzip" } });
            }
            if (rg === "purge") return Response.json({ ok: true, note: await h.purgeRevgrowthStore(sql) });
            return Response.json({ ok: false, error: "revgrowth is one of run, status, results, rows, purge" }, { status: 400 });
          }
          const clock = params.get("clock");
          if (clock) {
            // earn3: the stored SEC times put right from the SEC's own text (filings/clock.server.ts). Database window only.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, c] = await Promise.all([import("@/lib/db"), import("@/lib/filings/clock.server")]);
            const sql = await getSql(), noStore = { headers: { "cache-control": "no-store" } };
            if (clock === "dry") return Response.json({ ok: true, dry: true, ...(await c.clockDry(sql)) }, noStore);
            if (clock === "moves") return Response.json({ ok: true, dry: true, ...(await c.clockMoves(sql)) }, noStore);
            if (clock === "status") return Response.json({ ok: true, state: await c.clockState(sql) }, noStore);
            if (clock === "closes") return Response.json(await (await import("@/lib/audit32/clocks.server")).closesAgainstStored(sql), noStore);
            if (clock === "mend" || clock === "undo") return Response.json({ ok: true, ...(await c.runClock(sql, clock, Date.now() + 150_000, { open: () => tickWindowOpen(new Date()), again: params.get("again") === "1" })) }, noStore);
            return Response.json({ ok: false, error: "clock is one of dry, moves, closes, mend, undo, status" }, { status: 400 });
          }
          const rise = params.get("rise");
          if (rise) {
            // rise1: the checked reader of the stored 15-year price history (rise/bars.server.ts), for the project's own
            // studies. Store reads only, inside the database window; its rows never go to the repository or an artifact.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/rise/bars.server")]);
            const sql = await getSql();
            if (rise === "status") return Response.json({ ok: true, ...(await m.barsStatus(sql)) }, { headers: { "cache-control": "no-store" } });
            if (rise === "papers") {
              const part = Number(params.get("part")), body = Number.isInteger(part) && part >= 0 ? await (await import("@/lib/rise/papers.server")).papersPart(sql, part) : null;
              if (!body) return Response.json({ ok: false, error: "no such part" }, { status: 404 });
              return new Response(new Uint8Array(body), { headers: { "content-type": "application/gzip", "cache-control": "no-store" } });
            }
            if (rise === "movers") {
              // rise8: which 20 stocks move most like each stock, from the stored closes. Dry unless go=1; one small row kept.
              const r = await (await import("@/lib/rise/movers.server")).buildMovers(sql, { go: params.get("go") === "1", to: /^\d{4}-\d{2}-\d{2}$/.test(params.get("to") ?? "") ? params.get("to") : null, until: Date.now() + 150_000 });
              return Response.json({ ok: r.stored === true || r.dry === true, ...r }, { headers: { "cache-control": "no-store" } });
            }
            if (rise === "years") return Response.json({ ok: true, stores: await (await import("@/lib/rise/held.server")).yearsHeld(sql) }, { headers: { "cache-control": "no-store" } });
            if (rise === "gone") return Response.json({ ok: true, years: await (await import("@/lib/rise/held.server")).goneByYear(sql) }, { headers: { "cache-control": "no-store" } });
            if (rise === "early") return Response.json({ ok: true, dry: true, ...(await (await import("@/lib/rise/early.server")).earlyStatus(sql)) }, { headers: { "cache-control": "no-store" } });
            if (rise === "early-check") return Response.json({ ok: true, ...(await (await import("@/lib/rise/early.server")).check2019(sql)) }, { headers: { "cache-control": "no-store" } });
            if (rise === "bars") {
              const symbols = (params.get("symbols") ?? "").split(",").map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z0-9][A-Z0-9.-]{0,19}$/.test(s));
              const body = await m.barsPage(sql, (params.get("after") ?? "").slice(0, 20), { ...(symbols.length ? { symbols } : {}), raw: params.get("raw") === "1" });
              return new Response(new Uint8Array(body), { headers: { "content-type": "application/gzip", "cache-control": "no-store" } });
            }
            if (rise === "gone-test") {
              // rise2-d: twenty companies that are gone, asked of Marketstack once; dry unless go=1, never past 80 requests.
              const r = await (await import("@/lib/rise/gone-test.server")).goneTest(sql, { go: params.get("go") === "1", until: Date.now() + 200_000 });
              return Response.json({ ok: true, ...r }, { headers: { "cache-control": "no-store" } });
            }
            return Response.json({ ok: false, error: "rise is one of status, years, papers, gone, gone-test, early, early-check, bars" }, { status: 400 });
          }
          const cause = params.get("cause");
          if (cause) {
            // cause1: what makes a stock jump, timed against the news (research/cause/round1.md). Inside the database window.
            // Every answer but part is counts and times; part holds headlines, for a folder outside the repository.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const sql = await (await import("@/lib/db")).getSql(), noStore = { headers: { "cache-control": "no-store" } };
            if (cause === "probe") return Response.json({ ok: true, ...(await (await import("@/lib/cause/probe.server")).runProbe(sql, { go: params.get("go") === "1", again: params.get("again") === "1", until: Date.now() + 200_000 })) }, noStore);
            if (cause === "status") return Response.json({ ok: true, ...(await (await import("@/lib/cause/reader.server")).newsStatus(sql)) }, noStore);
            if (cause === "run") {
              const { withLease } = await import("@/lib/cause/feed.server"), { runNews } = await import("@/lib/cause/reader.server");
              return Response.json({ ok: true, ...((await withLease(sql, Date.now(), () => runNews(sql, Date.now() + 170_000))) ?? { note: "past headlines: another run is reading", requests: 0, done: 0, stopped: null }) }, noStore);
            }
            if (cause === "clock") return Response.json({ ok: true, ...(await (await import("@/lib/cause/clock.server")).clockCheck(sql, Date.now() + 150_000)) }, noStore);
            if (cause === "part") return new Response(new Uint8Array(await (await import("@/lib/cause/reader.server")).newsPart(sql, (params.get("after") ?? "").slice(0, 40))), { headers: { "content-type": "application/gzip", "cache-control": "no-store" } });
            if (cause === "spread") return Response.json({ ok: true, ...(await (await import("@/lib/cause/story-clock.server")).storySpread(sql)) }, noStore);
            if (cause === "minutes-status") return Response.json({ ok: true, ...(await (await import("@/lib/cause/minutes.server")).minutesStatus(sql)) }, noStore);
            if (cause === "minutes-run") {
              // the headline reader's own turn: the two never ask at the same time
              const { withLease } = await import("@/lib/cause/feed.server"), { runMinutes } = await import("@/lib/cause/minutes.server");
              return Response.json({ ok: true, ...((await withLease(sql, Date.now(), () => runMinutes(sql, Date.now() + 170_000))) ?? { note: "minute prices: another run is reading", requests: 0, done: 0, stockDays: 0, stopped: null }) }, noStore);
            }
            if (cause === "minutes-part") return new Response(new Uint8Array(await (await import("@/lib/cause/minutes.server")).minutesPart(sql, (params.get("after") ?? "").slice(0, 40))), { headers: { "content-type": "application/gzip", "cache-control": "no-store" } });
            return Response.json({ ok: false, error: "cause is one of probe, status, run, clock, part, spread, minutes-status, minutes-run, minutes-part" }, { status: 400 });
          }
          const papers = params.get("papers");
          if (papers) {
            // cause3: the companies' own news papers (research/cause/round3.md). Every answer but part is counts.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const sql = await (await import("@/lib/db")).getSql(), p = await import("@/lib/cause/papers.server"), noStore = { headers: { "cache-control": "no-store" } };
            if (papers === "status") return Response.json({ ok: true, ...(await p.papersStatus(sql)) }, noStore);
            if (papers === "run") return Response.json(await p.runPapers(sql), noStore);
            if (papers === "enroll" && params.get("list") === "drawn") return Response.json({ ok: true, ...(await p.enroll(sql, "drawn", (await import("@/lib/cause/picks")).PICKS, params.get("go") === "1")) }, noStore);
            if (papers === "part") return new Response(new Uint8Array(await p.papersPart(sql, (params.get("after") ?? "").slice(0, 25))), { headers: { "content-type": "application/gzip", "cache-control": "no-store" } });
            return Response.json({ ok: false, error: "papers is one of status, run, enroll (list=drawn), part; the lists all and lot are sent by POST" }, { status: 400 });
          }
          const trends = params.get("trends"), reportWords = params.get("words"), numbers = params.get("numbers"), signs = params.get("signs");
          if (trends || reportWords || numbers || signs) {
            // earn6: trends in company documents (research/earn/round6.md). Store only, but words=run, which may ask the SEC.
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const sql = await (await import("@/lib/db")).getSql(), noStore = { headers: { "cache-control": "no-store" } }, after = (params.get("after") ?? "").slice(0, 25);
            const packed = async (v: unknown) => new Response(new Uint8Array((await import("node:zlib")).gzipSync(JSON.stringify(v))), { headers: { "content-type": "application/gzip", "cache-control": "no-store" } });
            if (trends) {
              const t = await import("@/lib/trends/store.server");
              if (trends === "status") return Response.json({ ok: true, ...(await t.status(sql)) }, noStore);
              if (trends === "build") return Response.json(await t.build(sql), noStore);
              if (trends === "part") return packed(await t.part(sql, after));
              return Response.json({ ok: false, error: "trends is one of status, build, part" }, { status: 400 });
            }
            if (numbers) {
              // earn8: what the numbers show (research/earn/round8.md). Store only.
              const m = await import("@/lib/trends/numbers.server");
              if (numbers === "status") return Response.json({ ok: true, ...(await m.numbersStatus(sql)) }, noStore);
              if (numbers === "build") {
                const dry = params.get("dry") === "1", built = await m.buildNumbers(sql, { dry });
                // earn11: the signs stand beside these lines, so they are worked out right after them. While their switch is off this does nothing.
                const signsBuilt = dry ? null : await (await import("@/lib/trends/signs.server")).buildSigns(sql);
                return Response.json(signsBuilt ? { ...built, note: `${built.note}; ${signsBuilt.note}` } : built, noStore);
              }
              if (numbers === "part") return packed(await m.morePart(sql, after));
              if (numbers === "industries") return Response.json({ ok: true, ...(await m.industriesHeld(sql)) }, noStore);
              if (numbers === "names" && params.get("lot") === "1") {
                // earn13: the sentences themselves, for the readers of who names whom; saved outside the repository.
                const lot = await (await import("@/lib/trends/who-names.server")).namesLot(sql, { year: Number(params.get("year") ?? new Date().getUTCFullYear()), after });
                return lot ? packed(lot) : Response.json({ ok: false, error: "year is 2019 to 2022, or 2025 and later: 2023 and 2024 are held back" }, { status: 400 });
              }
              if (numbers === "names-kept") {
                const k = await import("@/lib/trends/report-names.server");
                return params.get("lot") === "1" ? packed(await k.keptLot(sql)) : Response.json({ ok: true, ...(await k.namesKept(sql)) }, noStore);
              }
              if (numbers === "names") {
                const held = await (await import("@/lib/trends/who-names.server")).namesHeld(sql, { year: Number(params.get("year") ?? new Date().getUTCFullYear()), after });
                return held ? Response.json({ ok: true, ...held }, noStore) : Response.json({ ok: false, error: "year is 2019 to 2022, or 2025 and later: 2023 and 2024 are held back" }, { status: 400 });
              }
              return Response.json({ ok: false, error: "numbers is one of status, build (dry=1), part, industries, names (year=, lot=1), names-kept (lot=1)" }, { status: 400 });
            }
            if (signs) {
              // earn11: signs of trouble in company papers (research/earn/round11.md). Store only.
              const g = await import("@/lib/trends/signs.server"), sign = params.get("sign");
              if (signs === "status") return Response.json({ ok: true, ...(await g.signsStatus(sql)) }, noStore);
              if (signs === "build") return Response.json(await g.buildSigns(sql, { dry: params.get("dry") === "1", said: params.get("said") === "1" }), noStore);
              if (signs === "lot" && (sign === "doubt" || sign === "weak")) return packed(await g.sentenceLot(sql, sign));
              if (signs === "lot" && sign === "picked") return packed(await (await import("@/lib/trends/picked.server")).pickedLot(sql));
              return Response.json({ ok: false, error: "signs is one of status, build (dry=1, said=1), lot (sign=doubt, weak or picked)" }, { status: 400 });
            }
            const w = await import("@/lib/trends/words.server");
            if (reportWords === "status") return Response.json({ ok: true, ...(await w.wordsStatus(sql)) }, noStore);
            if (reportWords === "run") return Response.json(await w.runWords(sql), noStore);
            if (reportWords === "part") return packed(await w.passagesPart(sql, after));
            return Response.json({ ok: false, error: "words is one of status, run, part" }, { status: 400 });
          }
          const fund = params.get("fund");
          if (fund) {
            // fund1: what funds hold (research/fund/round1.md). No answer holds a stock number (CUSIP).
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
            const sql = await (await import("@/lib/db")).getSql(), f = await import("@/lib/funds/store.server"), noStore = { headers: { "cache-control": "no-store" } }, go = params.get("go") === "1", quarter = (params.get("quarter") ?? "").slice(0, 10), after = (params.get("after") ?? "").slice(0, 25);
            const packed = (b: Uint8Array, type: string) => new Response(new Uint8Array(b), { headers: { "content-type": type, "cache-control": "no-store" } });
            if (fund === "status") return Response.json({ ok: true, ...(await f.fundStatus(sql)), changes: await (await import("@/lib/funds/changes.server")).changesStatus(sql) }, noStore);
            if (fund === "changes") return Response.json(await (await import("@/lib/funds/changes.server")).due(sql), noStore);
            if (fund === "refs") return Response.json({ ok: true, rows: await (await import("@/lib/funds/changes.server")).refs(sql, quarter) }, noStore);
            if (fund === "splits") {
              // the pair whose changes are due, never dates of the caller's
              const c = await import("@/lib/funds/changes.server"), d = await c.due(sql);
              return Response.json({ ok: true, rows: d.go && d.before && d.quarter === quarter ? await c.splitsBetween(sql, d.before, d.quarter) : [] }, noStore);
            }
            if (fund === "probe") return Response.json({ ok: true, probe: await f.probe(sql, go) }, noStore);
            if (fund === "next") return Response.json(await f.next(sql), noStore);
            if (fund === "piece") {
              const p = await f.piece(sql, Number(params.get("n") ?? NaN));
              return "bytes" in p ? packed(p.bytes, "application/octet-stream") : Response.json(p, noStore);
            }
            if (fund === "part") return packed(await f.part(sql, quarter, after), "application/gzip");
            if (fund === "managers") return packed(await f.managersPart(sql, quarter, after), "application/gzip");
            if (fund === "names") return Response.json(await f.names(sql, quarter, { go, lot: params.get("lot") === "1" }), noStore);
            if (fund === "trim") return Response.json(await f.trim(sql, go), noStore);
            return Response.json({ ok: false, error: "fund is one of status, probe, next, piece, part, managers, names, trim, changes, refs, splits" }, { status: 400 });
          }
          const c5 = params.get("catalysts5");
          if (c5) {
            // The catalysts5 explosion study's input for the GitHub Actions scorer (catalysts5-study.yml). Store reads only.
            const [{ getSql }, x] = await Promise.all([import("@/lib/db"), import("@/lib/catalysts5/export.server")]);
            const sql = await getSql();
            if (c5 === "status") return Response.json({ ok: true, ...(await x.exportStatus(sql)) }, { headers: { "cache-control": "no-store" } });
            if (c5 === "part") {
              const part = Number(params.get("part"));
              const body = Number.isInteger(part) && part >= 0 ? await x.exportPart(sql, part) : null;
              if (!body) return Response.json({ ok: false, error: "no such part" }, { status: 404 });
              return new Response(new Uint8Array(body), { headers: { "content-type": "application/gzip", "cache-control": "no-store" } });
            }
            if (c5 === "days") {
              // earn3: the events alone by day, no price; late=1 gives the days as they were read before.
              const { tickWindowOpen } = await import("@/lib/tick-window");
              if (!tickWindowOpen(new Date())) return Response.json({ ok: false, note: "outside the database window" }, { status: 409 });
              const part = Number(params.get("part"));
              const body = Number.isInteger(part) && part >= 0 ? await x.daysPart(sql, part, params.get("late") === "1") : null;
              if (!body) return Response.json({ ok: false, error: "no such part" }, { status: 404 });
              return new Response(new Uint8Array(body), { headers: { "content-type": "application/gzip", "cache-control": "no-store" } });
            }
            return Response.json({ ok: false, error: "catalysts5 is one of status, part, days" }, { status: 400 });
          }
          if (modeArg) {
            const next ={ "lanes-off": { lanes: false }, "lanes-on": { lanes: true }, "grading-lanes": { grading: "lanes" as const }, "grading-collector": { grading: "collector" as const } }[modeArg];
            if (!next) return Response.json({ ok: false, error: "mode is one of lanes-off, lanes-on, grading-lanes, grading-collector" }, { status: 400 });
            const [{ getSql }, { setJobsMode }] = await Promise.all([import("@/lib/db"), import("@/lib/jobs/run-lane.server")]);
            return Response.json({ ok: true, mode: await setJobsMode(await getSql(), next, "api/jobs") });
          }
          const lane = params.get("lane");
          if (!lane || !(LANES as readonly string[]).includes(lane)) return Response.json({ ok: false, error: `lane is one of ${LANES.join(", ")}` }, { status: 400 });
          const { runLane } = await import("@/lib/jobs/run-lane.server");
          const agent = request.headers.get("user-agent") ?? "";
          const report = await runLane(lane as (typeof LANES)[number], { source: /github-actions/i.test(agent) ? "watch" : "jobs route", force: params.get("force") === "1" });
          return Response.json(report, { status: report.ran && report.ok === false ? 207 : 200 });
        } catch (error) {
          // Only an authorized caller reaches this, so the reason is safe to return.
          return Response.json({ ok: false, error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }, { status: 500 });
        }
      },
    },
  },
});
