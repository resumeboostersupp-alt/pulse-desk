# "What to buy and bet on": design (picks round, 2026-12-08)

Owner, 2026-12-08: "Think about providing the biggest advantage possible with our data. The goal should be on telling
them what to buy and bet on." Owner decision the same night: **"Rank all, label honestly"**: untested picks are shown
and ranked with an untested badge and their live record; firm buy/bet wording only after a registered test has passed;
no order placement and no position sizing anywhere.

Written before any pick row exists and before any outcome of a pick is known. The four tests in section 5 were
appended to `research/register.json` in the same patch (`picks-register.patch`) before the code that writes a pick.
Nothing here was fitted: every constant below is fixed by this note and the register entries.

Sources read for this note: `research/edge-ledger-2026-12-08.md`, `research/models4-design.md`,
`research/explosive4-design.md`, the advantage map (`~/.config/pulse-desk/research/advantage-map-2026-12-08.md`), the
betsmodel register entries (`2026-12-08-bm-flags-*-forward`) and the results files behind `src/lib/test-ledger.ts`.
No outside request was made and no database was read.

## 1. Where an advantage is realistic, and what the page does about it

The site's tests say the same thing in every market: size and risk can be forecast, direction cannot (0 of 25 audited
claims show an edge after costs). So the page ranks by where an edge is plausible, and says what kind of claim each
list makes.

| # | Section | Model it consumes (never rebuilt here) | What our tests say today | What the row claims |
|---|---|---|---|---|
| 1 | Bets | betsmodel references (`src/lib/bet-models/`): Deribit options for coin levels, Fed funds futures, the Cleveland Fed nowcast, corrected weather forecasts, bookmakers' lines with the margin removed | The weather correction beat the plain forecast (t 7.68 / 7.54) but not the market's favourite; no family's mismatch flags have been judged (2027-06-30) | "Our lean: Yes/No (untested)", with the reference chance, the cost with the fee, and what is left after fees at the reference's near end |
| 2 | Best price | arithmetic on stored quotes, fees and settlement text (`src/lib/bet-value.ts`) | not a forecast; nothing to test | the cheapest venue for each side after fees, and whether the two venues settle on the same source |
| 3 | Big movers | explosive4 stock model (`src/lib/explosive4*.ts`) | PASSED on history for size (113,145 held-out stock-dates); direction failed every time | "likely to move 25% within 10 sessions, either way": a size call, never a direction |
| 4 | Stocks to own (monthly) | the stored picks engine (`src/lib/picks.server.ts`, register 2026-12-02-picks-engine) | did not beat the average stock on history (-0.03% a month) | "Our lean: own for the month (untested)", with that record beside it |
| 5 | Coins | explosive4 coin model | did not pass on history, and did not beat Deribit's implied volatility | a big-move ranking shown with "did not pass on history" |
| - | Swing-up, revenue growth, dilution, upward catalysts, screener signals, "what changed" | swing2, revgrowth, dilution, catalysts3, screener3, intel-1 | not on main when this was written (swing2 and revgrowth landed during the build: their slots link to the Swing setups and Under $10 tabs and are not ranked here) | a "coming" slot in the page; nothing is built for them here |

Short-horizon direction (swing2, volspike) is included only as those builders' own output and record when they land.

## 2. One score per row

- **Bets.** For each reference with a usable two-sided quote the row takes the side with the larger edge at the
  reference's near end after the fee: `nearEdge = (range end nearest the price, for that side) - (price + fee)`,
  with the fee from `feePerShare` (Kalshi's 100-contract taker fee per contract; Polymarket's listed rate, 5% where
  none is stored). `centreEdge = reference chance - cost`. `ev = centreEdge / cost` is the expected value per $1 if
  the reference is right: a price comparison, not a stake.
- **Shrinkage.** `score = reliability x nearEdge`, reliability 1.0 for a family whose registered test passed, 0.25
  for an untested family, and no ranking at all for a family judged "no edge". The 0.25 is a prior, not a fit: with
  no passed test, three quarters of a stated edge is assumed to be the model's own error. Until a family passes, every
  row carries the same 0.25, so the order is the order of the near-end edge (brief: "rank on the edge at the range's
  near end"). At equal score a passed family goes above an untested one, then the higher `ev`, then the bet's id.
- **Two bands.** Band A: `nearEdge > 0` (the gap clears the fee and the reference's whole range). Band B:
  `centreEdge > 0` but `nearEdge <= 0` (the reference leans that way, inside its own range). A goes above B always.
  Only band A rows are picks and only they are recorded. A row with a stale quote (over 30 minutes), a one-sided
  quote or a spread over 10 cents is listed last as "not ranked" with the reason.
- **Big movers and coins.** The score is the model's calibrated chance of the big move, as explosive4 wrote it.
  No shrinkage is applied to the number shown (it is a chance, calibrated on history); the badge carries the
  reliability instead.
- **Stocks to own.** The picks engine's own score and place; the top 10 of its BUY list by score.

## 3. Wording

| Section state | Bets | Big movers / coins | Stocks to own |
|---|---|---|---|
| passed its registered test | "Bet Yes at 41¢ or better" | "Likely to move 25%+ within 10 sessions, either way" | "Buy and hold for the month" |
| untested (collecting) | "Our lean: Yes (untested)" | "Our lean: a big move, either way (untested)" | "Our lean: own for the month (untested)" |
| did not pass / too few | "Not a pick: the test did not pass" (rows leave the ranking) | the same | the same |

Firm wording follows the SECTION's own registered test below (and, for a bet row, the family's own
`bm-flags` test as well: both must have passed). The model's history verdict is stated beside the badge and never
turns wording firm on its own. No row carries a stake, a number of shares or an order. This replaces the older
"no Up/Down claim unless a test passed" display rule for this page only (owner decision above); on every other page
the bm-flags entries' own display rule still holds.

## 4. Every pick is written before its outcome and graded automatically

One store: `estimates`, kind `pick`, unique on (kind, subject, slot), inserted `on conflict do nothing` and never
edited except to record the outcome. No new table and no migration.

| Section | subject | slot | written when | graded from (stored data only) |
|---|---|---|---|---|
| bets | `bets:<venue>:<id>` | UTC day | the first bets run at or after 14:00 UTC whose kept reference picture is under 60 minutes old: the top 10 of band A, at most 2 per question group | `bet_results` (the exchanges' settled result the bets step already stores): result = 1 or 0 less the cost with the fee |
| movers | `movers:<symbol>` | session day | once explosive4's own record for the session exists (`explosive4-day`, stocks): its top 10 by chance | that record's outcome (moved 25% either way within 10 sessions) |
| coins | `coins:<id>` | bar day | once explosive4's coin record for the day exists: its top 5 by chance | that record's outcome (2-sigma move within 10 bars) |
| stocks | `stocks:<symbol>` | month | once the picks engine has written the month's BUY rows: its top 10 by score | the engine's graded `picks-buy` rows: the month's return less 0.30% against the average stock |

Each row keeps the price at pick time (`quoted`), the model id and version, the rank, the score, the reference chance
and range (bets), the test id, and whether it is the subject's FIRST pick (the unit of the bets test). The step
asks no outside host anything: it reads kv rows and tables other steps wrote.

Track record per section (a fold on the page, and the per-list record section): picks written, graded, hit rate
with a Wilson 95% interval against the base rate (bets: the average cost paid is the break-even; movers and coins:
the rate of the rest of the scored list on the same days; stocks: the share of all graded BUY rows that beat the
average), the average edge promised against the result realised, P&L per $1 at a flat stake after fees, and a
calibration table (stated chance against how often it happened).

## 5. Registered forward tests (one per section; Benjamini-Hochberg q = 0.10 across the four)

| id | Unit | Pass bar |
|---|---|---|
| 2026-12-08-picks-bets-forward | each bet's first pick row | mean result per share after fees above zero by 2 standard errors clustered by close date, overall and in each half; at least 40 close dates per half and 200 graded picks; judged 2027-06-30 |
| 2026-12-08-picks-movers-forward | a session's top 10 against the rest of that session's scored list | mean of (top-10 rate - rest rate) above zero with Newey-West t >= 2 (lag 9), positive in each half, at least 60 counted sessions; judged at 120 sessions or 2027-12-31 |
| 2026-12-08-picks-coins-forward | a day's top 5 coins against the rest | the same form; at least 60 counted days; judged at 120 or 2027-12-31 |
| 2026-12-08-picks-stocks-monthly-forward | a month's top 10 after 0.30% against the average stock | mean monthly gap above zero with t >= 2, positive in each half; judged at 24 graded months or 2029-12-31 |

A section's badge turns "passed" only through its own entry and the family step. Expected outcomes, said in advance:
bets is the only section with a real chance; movers may pass because the underlying model passed on history; coins
and stocks to own are expected to fail, and are shown because the owner asked to rank everything and label it.

## 6. The page

`?tab=buy`, "What to buy and bet on", first group of the menu beside Today, and a card on Today. Sections in order:
Bets; Best price across venues; Big movers to watch; Stocks to own (monthly); Coins; Coming next; Each list's record.

Every pick row: what (side and price, or ticker); our chance against the price (or the chance of the move, or the
score); expected value after fees; up to three reasons in plain words (the model's own inputs); "sources agreeing"
(section 7); the badge with the live record; as-of time; expiry; and the risk strip (section 8).

**Best price table.** For every question listed on both exchanges (one Kalshi and one Polymarket bet sharing a
`match_key`): each venue's bid and ask, the cost of each side after that venue's fee, the cheaper venue per side and
by how much, the shares resting at the quote where stored, each venue's settlement source as its listing names it
side by side, whether a gap between them was sighted before (`arb_sightings`), and, for a game with bookmakers' lines
stored (`outside_marks`), the books' chance with the margin removed (a reference, not a price that can be bought here).
If buying Yes on one venue and No on the other costs under $1 after both fees, the row says so, and says "not a
lock-in" when the two listings name different settlement sources, one names none, or they close more than a day
apart. Arithmetic only: no badge; every figure carries the time its quote was stored.

## 7. "Sources agreeing"

A count of independent sources that point the same way as the row, never counting one source twice. Arms that come
from the same provider are one source (Deribit's three arms; Open-Meteo's corrected forecast and its ensemble share;
football-data's two lines). For a bet: each provider whose chance for the picked side is above the cost, plus the
other exchange when its middle price for the same side is above this venue's cost, plus another crowd (Manifold,
PredictIt and the like) on the same side. For a big-move row: the model, the options chain (implied chance at or
above the history base rate) and a news-coverage spike; the earnings date is NOT counted, because it is already one
of the model's inputs. Shown as
"2 of 3" with the names on hover. It is a description: no test says more agreeing sources means a better pick, and
the column says so.

## 8. "Before you buy or bet": one risk strip

One pure function (`src/lib/risk-strip.ts`) and one component (`src/components/risk-strip.tsx`), fed only from
what is stored today. Each item has a level (warning, note, clear or not read), one plain line, its source and
as-of time on hover.

- Stocks: cash runway in quarters and the year's share-count change (SEC company facts via the Under $10 context);
  offering papers filed in the last 365 days; an earnings date inside the holding window (stored catalysts); a Fed
  decision inside the window (the site's meeting table); a trading halt today (the halts store); the Reg SHO
  threshold list (stored Nasdaq and NYSE lists); thin trading (20-session dollar volume from the Explosive board).
  Not stored today, and said so rather than guessed: the bid-ask spread for stocks (feeds4's price consensus may
  supply it), "one-drug company", and the dilution forecast (the dilution builder).
- Bets: quote width in cents, shares resting at the quote, hours to close, a Fed decision before the close, whether
  the listing names a settlement source, and whether the two venues' sources differ.
- "This score finds falls as often as rises" on every big-move row.

## 9. What this round does not do

No new outside request, no new table. It does not wire the power de-vig, change any model, or touch swing2's or
revgrowth's files. When explosive4's stock list is empty (it was, live, while the Explosive board had no listing source; the movers
round restored one during this build), the Big movers section shows the empty state with the reason and no rows.
