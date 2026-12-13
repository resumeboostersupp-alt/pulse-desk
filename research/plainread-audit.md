# Plain reading audit: can a first-week trader read each insight? (2026-12-12)

Owner, 2026-12-12: "Let's also try to make all of our insights as easy to read as possible and better display what
the insights mean so a novice stock trade can understand it".

Phase 1 of `~/.config/pulse-desk/briefs/plainread-brief.md`. Read-only: no source file was changed, and no typecheck,
build or test was run. Base commit 865c1cb (origin/main).

## How far to trust this file

- **What was read.** 17 pages of the live site (https://pulse-desk-kappa-two.vercel.app), each opened once in a
  headless browser at 1440 x 900 on 2026-12-12 about 22:30 UTC (a Saturday: US markets closed, so "live" cards show
  Friday's figures). The text of `<main>` and the header row of every visible table were saved and counted by script.
  Pages: Today, What to buy and bet on, a stock page (AAPL), Swing, Under $10, Explosive, Options, Stock prices
  (Catalysts sub-tab), Kalshi, Polymarket, Track record, Buying windows, Volume spikes, Politicians' trades, What
  passed a test, Screener, Crypto prices. Where a page has sub-tabs the "Everything" view was read, except Kalshi,
  Polymarket, Track record, Politicians, Screener, Crypto and What passed a test, which were read on their default
  sub-tab only.
- **Not read:** the other 27 tabs; any drawer, hover card or fold that needs a click (closed folds are not in the
  counts); the phone layout; anything behind "Show all". The built-in browser pane was full (two tabs, both in use by
  other builders), so nothing was looked at by eye: this is a reading of the page text, not of the layout. No
  screenshots were taken.
- **Counts are by pattern**, and are rough. "Sentence over 25 words" splits on full stops inside lines of 8+ words;
  a list line with semicolons counts as one sentence. Jargon counts are word matches: "put/call" also matches "our
  calls", and "N-session" counts every use of "session". The AAPL page's text includes its hidden ticker picker
  (about 119,000 of its 128,500 characters are other companies' names and prices). The picker was not removed from
  any count, so the stock page's sentence and term counts carry a little noise from it; outside the picker the page
  is about 1,750 words.
- **Traffic is not measured.** The site keeps no page-view figures that I could read, so "traffic" below is a
  stand-in: the order of the sidebar's "Start here" group and the brief's own priority list.
- `research/insights-2026-12-12.md` exists only in `~/.config/pulse-desk/research/` (not in the repo);
  `research/data-audit-2026-12-12.md` and `src/lib/display-text.ts` are not on origin/main yet (the dataaudit builder
  has not landed). Stage A will rebase and use its formatters once it has.

## 1. The answer in seven lines

1. **The site already writes in plainer words than most trading sites**, and it is consistently honest. The problem
   is not the tone; it is **volume, repetition and unexplained terms of art**. A novice is asked to read 2,000 to
   65,000 words a page.
2. **No page says what a term means.** There is no glossary and no definition on hover for a term of art. Across the
   17 pages the counted terms appear about 6,400 times; the most common are "session" (1,818), "put"/"call" (894,
   overstated), "¢" prices (565), "squeeze" (503), "days to cover" (277) and "Reg SHO" (165).
3. **One idea has many names.** "This did not pass its test" is written five ways (did not pass 481, no edge 185,
   failed its test 202, No edge on history 31, Tested, no edge), "not tested" three ways (Untested 398, not tested 59,
   context, not a call 40), and "passed" four ways (passed its test 111, passed in part 81, passed on history 32,
   passed a registered test 6). A novice cannot know these are the same three states.
4. **"Passed" is the label a novice will most misread.** On Explosive, "79 in 100 · passed on history" sits beside a
   stock's name. It means "the size of the move, either way, was forecast well on past data". A beginner reads
   "79% chance, tested: buy". The label needs its subject in the same breath: *what* passed.
5. **Numbers arrive without a yardstick.** "Days to cover: 11.4 days", "Vol / OI 163.9", "Rank score 66.2",
   "Checklist 65", "Miss score 0.1840", "t −0.5 / −2.9 by half", "relative strength 85 of 100": none says whether
   that is high, low or ordinary. Only a few cards do this well already (Volume spikes: "11.4× usual volume"; Sold
   short on the stock page; Track record's "Said 37%; it happened 38%").
6. **Tables are too wide to read.** 44 of the 338 visible tables have more than 7 columns (most are the same few
   tables repeated per row drawer); the widest are Swing's ranking (12), Swing's record tables (10, 11, 14), Under
   $10 (13), Options' unusual prints (12) and the squeeze watch (12).
7. **Dates are written six ways** (2026-12-11 appears 3,211 times; also "Dec 12, 5:04 PM ET", "Dec 12, 2026",
   "December 9, 2026", "22 h ago", "22 hours ago", "22:04 UTC"). The ISO form is the dominant one and the least
   friendly.

## 2. Counts per page

Rank is the stand-in traffic order (see above). "Terms" = how many of the 63 counted terms of art appear / how many
times in total. "Long" = sentences over 25 words. "Wide" = visible tables with more than 7 columns.

| # | Page | Words | Terms (kinds / uses) | Sentences | Long | Tables | Wide | Widest | Confusion, in one line |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Today | 2,785 | 17 / 70 | 161 | 4 | 1 | 0 | 7 | Good shape. "63-session high", "price flags", "evidence families", "Rule: in/out" unexplained. |
| 2 | What to buy and bet on | 8,384 | 14 / 609 | 493 | 5 | 2 | 0 | 6 | 532 cent prices; "clears its reference's range", "lock-in", "nowcast", "leans inside the range". |
| 3 | Stock page (AAPL) | 19,511 (about 1,750 outside the picker) | 31 / 338 | 238 | 16 | 1 | 0 | 4 | Best prose on the site (Sold short). Evidence block: "families", "active", three badge spellings. 20-row breakout checklist of named patterns (Weinstein, Minervini, Donchian). |
| 4 | Explosive | 54,749 | 32 / 2,190 | 2,579 | 170 | 90 | 17 | 12 | The highest term load. "passed on history · live check pending" on every row; days to cover, Reg SHO, squeeze, carry. |
| 5 | Under $10 | 64,635 | 26 / 1,202 | 2,912 | 306 | 176 | 10 | 13 | 306 long sentences (one growth sentence of 70+ words per row); dilution, S-3, 8-K. |
| 6 | Swing | 10,512 | 29 / 266 | 780 | 38 | 7 | 5 | 14 | The hardest page. ATR, CMF, on-balance volume, P(+5%), "t (halves)", "Random p", "Avg net R", HAR. |
| 7 | Options flow | 20,372 | 23 / 1,026 | 1,133 | 13 | 43 | 9 | 12 | Vol / OI, OTM / ITM, "Bought (hint)", "prints", premium, IV / rank, Delta: none defined. |
| 8 | Buying windows | 10,358 | 9 / 294 | 463 | 79 | 5 | 0 | 5 | Few terms but 79 long sentences; "20-session stretches", "getting stretched", "under the zone". |
| 9 | Kalshi | 816 | 5 / 24 | 54 | 3 | 0 | 0 | – | Short and clear. "locks in $1,003 on $704" and "+2.7¢ a pair" need one line each. |
| 10 | Polymarket | 879 | 5 / 28 | 63 | 2 | 0 | 0 | – | Same as Kalshi. |
| 11 | Track record | 1,470 | 8 / 18 | 101 | 1 | 8 | 2 | 9 | "Said / Happened" is excellent. "Miss score 0.1840 … (0.2353)" has no meaning attached; collector table uses internal names (props-book-tally). |
| 12 | Catalysts (Stock prices) | 647 | 5 / 11 | 42 | 6 | 1 | 0 | 5 | "Published EPS estimate 38.29", "FOMC", "beat or miss" undefined. |
| 13 | Volume spikes | 2,619 | 4 / 48 | 140 | 15 | 2 | 0 | 7 | The model card for the site: figure, yardstick, what history says, in one row. |
| 14 | Politicians' trades | 5,225 | 4 / 15 | 320 | 15 | 0 | 0 | – | Clear verdict list. "(t −2.31)", "committee overlap", "pts" in rows. |
| 15 | What passed a test | 2,211 | 24 / 92 | 125 | 26 | 1 | 1 | 10 | Research prose on a page novices are sent to: "Newey-West t 5.064", "Benjamini-Hochberg", "log loss". |
| 16 | Screener | 848 | 12 / 52 | 28 | 2 | 0 | 0 | – | Filter names are terms of art (RSI, relative volume) with no definitions. |
| 17 | Crypto prices | 2,661 | 4 / 121 | 134 | 1 | 1 | 0 | 5 | "funding" 59 times, "liquidity" 60, "prints" 73. |

Totals over the 17 pages: about 6,400 term uses; 702 long sentences; 338 tables, 44 of them over 7 columns.

### Ranked by traffic and confusion together

Most urgent first (high stand-in traffic and a high load): **Explosive, Swing, Options flow, the stock page's
evidence block and breakout checklist, What to buy and bet on, Under $10, Today, Buying windows, Track record,
Kalshi/Polymarket.** These are the ten for stage A.

## 3. What a novice cannot parse, by kind

### 3.1 Terms of art with no definition (63 counted; these are the glossary's first entries)

| Term on screen | Uses | Worst page | Plain replacement or definition (20 words or fewer) |
| --- | --- | --- | --- |
| session, 20-session, 63-session | 1,818 | Explosive 865 | A trading day. 63 sessions is about three months. |
| put, call | under 894 | Options | A call gains if the stock rises; a put gains if it falls. |
| 42¢ (a bet's price) | 565 | What to buy | Cost of a share that pays $1 if right; 42¢ is roughly a 42% chance. |
| squeeze | 503 | Explosive 253 | A fast rise forced by people who bet against a stock rushing to buy it back. |
| days to cover | 277 | Explosive 232 | Days of normal trading it would take to buy back every share sold short. |
| edge / no edge | 244 | Explosive | An advantage that lasted in testing. "No edge" means it did no better than chance. |
| Reg SHO | 165 | Explosive 151 | An exchange list of stocks with many failed deliveries of shares sold short. |
| premium | 141 | Options | What the option buyer paid, in dollars. |
| carry | 122 | Explosive | What it costs or pays to hold a position over time. |
| breakout | 106 | Explosive, stock page | A price moving above a level it has stalled under. |
| open interest, OI, Vol / OI | 75 | Options | Contracts still open. Volume far above it suggests new bets today. |
| forward record / forward test | 73 | Buying windows | Calls written down before the outcome, then checked. Harder to fool than a look back. |
| funding | 69 | Crypto | A fee futures traders pay each other; high means many are betting on a rise. |
| median | 63 | Buying windows | The middle value: half were higher, half lower. |
| dilution | 57 | Under $10 | A company issuing new shares, which shrinks each existing share's slice. |
| after costs | 50 | Swing | With trading fees and the buy/sell price gap taken off. |
| registered | 47 | What passed a test | The test's rules were written down before it was run. |
| percentile, place in year's range | 36 | Options | Where today sits among past readings, from 0 (lowest) to 100 (highest). |
| IV, implied volatility | 27 | Options | How big a move option prices are bracing for. |
| OTM / ITM | 49 | Options | Out of the money: the stock must still move for the option to pay. |
| ATR | 14 | Swing | The stock's usual daily range, in dollars or percent. |
| short interest, sold short | 24 | stock page | Shares borrowed and sold by people betting the price falls. |
| dark pool | 23 | Stock prices | Trades done away from the public exchanges and reported after. |
| base rate | 16 | Swing | How often it happens for any stock, with no signal at all. |
| t, "t (halves)", Random p, Newey-West, Benjamini-Hochberg | 38 | What passed a test, Swing | Simple view: hide. Detailed view: "how sure the test is this is not luck". |
| Miss score (Brier) | 2 | Track record | How far off the chances were, 0 best. 0.25 is what a coin-flip guess scores. |
| CMF, on-balance volume, HAR, RSI, VIX, 200-day average, EPS, FOMC, 8-K / S-3, delta, skew, nowcast, lock in, stop / target line, R, hit rate, calibrated, in-sample, engine, family, print, hint, graded, written down, stored | 1 to 211 each | various | Each gets an entry; "stored", "written down", "graded", "family", "engine" are the site's own words and need one too. |

Not found on these 17 pages on the day (still to be listed, since the brief names them and other tabs may use
them): "de-vig" (1 use, as "bookmaker's cut"), "z-score" (2), "basis points" (7), "Sharpe", "drawdown", "contango".

### 3.2 Numbers with no meaning attached (examples, all read on the live page)

| Where | On screen | What is missing |
| --- | --- | --- |
| Explosive row | "Days to cover: 11.4 days, shorts up 4%" | Is 11.4 high? (No usual level is shown on the row.) |
| Options, unusual | "Vol / OI 163.9", "Rank score 66.2", "OTM 0%", "Days 0" | Units, direction and scale for all four. |
| Swing ranking | "Checklist 65", "27% · 27% on history", "P(+5%) 39% · P(−5%) 22%" | 65 of what; and that 27% equals the average for any stock. |
| Swing header | "t −0.5 / −2.9 by half; last 12 months −1.06%" | What t is; why two numbers. |
| Track record | "Miss score 0.1840, better than always saying the overall rate (0.2353)" | Scale: 0 is perfect, lower is better. |
| Stock page | "relative strength 85 of 100", "volume 1.0x its 50-session average" | Second one is good; first has no "higher than 85 in 100 stocks". |
| Catalysts | "Published EPS estimate 38.29" | Dollars a share; whose estimate. |
| What to buy | "+3.2¢ · not a lock-in: rules not comparable" | What a +3.2¢ pair is. |

### 3.3 Sentences over about 25 words: 702

Under $10 holds 306 (one generated growth sentence per row runs 70 to 80 words, with a bracketed aside about
rounding inside it), Explosive 170, Buying windows 79, Swing 38, What passed a test 26. The longest single sentence
is Swing's "Per-asset chances" line: 150+ words, fourteen clauses. These are built by functions, so one change to a
builder fixes hundreds of rows.

### 3.4 Tables over 7 columns: 44 of 338

Swing ranking 12; Swing "How the ranking has done" 11; Swing families 10 and 10; a 14-column Swing table with empty
headers; Options unusual prints 12; Options activity 10; contracts 9; squeeze watch 12; Explosive board 9; Under
$10 list 13; What passed a test 10; Track record collector 9. Several headers are empty cells, so a screen reader
and a novice get no column names at all (Explosive: 8 tables whose header row is blank).

### 3.5 Missing "so what"

Cards that give a reading and stop: the breakout checklist (20 named patterns, each "not now · No edge on
history": the reader is never told the list as a whole has nothing to say today), Options unusual prints (a table
with no first line saying what the day's prints add up to), Explosive's "Why:" chips (three reasons, no line on
what a 79-in-100 big-move chance does and does not tell you), Track record's collector table.
Cards that already do it well and should be the pattern: Volume spikes' lead ("17 heavy-volume days: 3 up, 14 down
… none of these says where the price goes next"), the stock page's Sold short paragraph, Today's "What the tested
rule says now", Kalshi's "Nothing clears its reference's range after fees right now. That is the usual state".

### 3.6 Honesty labels a novice would misread

| Label on screen | Likely misreading | Clearer, not softer |
| --- | --- | --- |
| "79 in 100 · passed on history · live check pending" (Explosive) | "79% chance it goes up, and that's proven." | "Tested and passed on past data: for the size of the move, not the direction. Live check still running." |
| "passed a registered test" beside "No clear up or down: bigger swings" (Today, windows) | "A buy signal that passed." | "Tested and passed: bigger swings ahead, either way. It does not say up." |
| "test: passed in part" (evidence block) | "Mostly passed." | "Tested, passed in part" plus which part did and which did not, in one line. |
| "No edge on history" | Unclear: "no edge" reads as a neutral fact. | "Tested, did not pass: treat as a description only." |
| "failed its test" vs "did not pass" vs "Tested, no edge" | Three different severities. | One phrase everywhere. |
| "Untested" vs "context, not a call" vs "not tested here" | Different things. | "Not tested yet." |
| "Untested: 1 graded, 100% hit" (What to buy) | "100% hit rate!" | "Too little data: 1 result so far." The percentage should not lead when n is 1. |
| "27% · 27% on history" (Swing) | "27% win chance." | "27 in 100, the same as any stock picked at random on past data." |
| "Rule: in / Rule: out" (Today) | "In" = buy now. | Keep, with the existing "not advice" fold opened to one line: "what the monthly rule holds, not a call for you". |

No label was found that overstates a result in its own words; the risk is in what sits next to it.

### 3.7 Inconsistent words for one idea

- **Verdict:** see line 3 of section 1 (twelve spellings for three states).
- **A trading day:** "session" (1,818) against "trading days" (7), "days" and "daily closes".
- **A chance:** "79 in 100" (1,049), "79%" with "chance" or "likely" (524), "P(+5%)", "Model's chance", "Our lean",
  "model leans", and for bets "42¢".
- **Change in percent:** "points", "pts", "%" used for the same thing on Politicians and Explosive.
- **Time:** six date forms and three age forms (section 1, line 7).
- **Model parts:** "engines", "families", "setups", "strategy families", "evidence families", "lists".
- **A recorded figure:** "stored", "kept", "on record", "on file", "read".

## 4. The kit proposed (stage A), matched to what is already there

Already in the repo and to be reused, not replaced: `Fold`, `InfoPop` (tap/hover/focus card), `Tooltip`,
`UntestedChip`, `Pill`, `Delta` (arrow plus sign plus colour), `AnswerLine`, `format.ts` (`fmtPct`, `agoShort`),
`verdictState()` in `src/lib/test-ledger.ts` (7 states), `verdict-words.ts`. About 256 test files read source text,
7 of them read component files; any reworded string will be found in those first and the guard updated with it.

1. **`src/lib/plain/` (pure, tested).**
   - `trust.ts`: `trustOf(verdict)` maps the ledger's verdict to one fixed phrase, one line and a link to the record.
     It never upgrades: an unknown word maps to "Not tested yet".
   - `scale.ts`: `scaleWord(value, { low, high, usual })` gives one of five fixed phrases ("much lower than usual",
     "lower than usual", "about usual", "higher than usual", "much higher than usual") and a 0-to-1 position for the
     bar. It returns nothing when the card holds no yardstick; it never invents one.
   - `say.ts`: `plainLine({ says, means, trust })` builds the three-part line; per-insight builders
     (`plainDaysToCover`, `plainBigMoveChance`, `plainSwingRank`, `plainOptionPrint`, `plainBetGap`,
     `plainEvidenceFamily`, `plainCalibration`, `plainWindow`, `plainRuleRow`, `plainGrowth`) take the row object
     the card already has.
   - `dates.ts`: `dayShort` ("Fri Dec 11"), `agoWords` ("2 hours ago"), wrapping `agoShort`; `roundRead(n)` with
     the exact figure kept for the title.
   - `glossary.ts`: the terms in 3.1, each with `term`, `aliases`, `plain` (20 words or fewer, tested), `example`.
   - `readability.ts`: sentence length and a reading-grade estimate (for stage C's guard).
2. **Components** (`src/components/plain/`): `<Plain>` (the three-part line), `<Term>` (dotted underline, definition
   on hover, tap and focus, built on `InfoPop`'s positioning), `<ScaleBar>` (theme colours; a marker with a text
   label, never colour alone), `<Trust>` (the fixed-phrase chip, linking to the record), `<HowToRead>` (the
   three-sentence fold), `<ReadingMode>` switch in the header and a `useReadingMode()` hook (`pulse-desk-reading`,
   default Simple), `<Detail>` to wrap what only Detailed shows. A Glossary page: a new sidebar item under "Tests &
   sources" and in Ctrl K.
3. **Guard test:** reads each converted card's source and fails when a listed term appears in visible text outside
   `<Term>` or a glossary alias.

### The trust set: one change to the brief's four phrases is needed

The brief fixes four phrases. The ledger has states they do not cover, and folding those into the four would
change an honesty label, which the rules forbid. Proposed mapping (owner decision 1):

| Ledger verdict | Phrase shown |
| --- | --- |
| passed | **Tested and passed** (+ what passed: "the size of the move, not the direction") |
| passed, forward record still open ("passed on history · live check pending") | **Tested and passed on past data; live check still running** |
| passed in part | **Tested, passed in part** (+ which part did, which did not) |
| did not pass / NO EDGE / failed its test | **Tested, did not pass: treat as a description only** |
| running, not yet run, descriptive record | **Not tested yet** |
| too few to tell | **Too little data** |
| void, withdrawn | **Test could not be judged** (shown in full in Detailed) |

## 5. Five before and after examples (real cards, read live 2026-12-12)

Every number in an "after" is the one on the card now. Nothing is added that the card does not already hold;
where a yardstick is missing the line says so.

### 1. Explosive, row 1 (CD)

Before:
> CD Chaince Digital Holdings Inc. $3.92 · 79 in 100 · passed on history · live check pending · either way · ±25%
> Why: Swinging a lot day to day; Has jumped 10% in a day often lately; Heavy trading today
> Days to cover: 11.4 days, shorts up 4%

After (Simple):
> **What it says.** The model puts the chance that CD moves 25% or more, up or down, in the next 10 trading days at
> 79 in 100.
> **What it means.** A big move is likely; which way is not known. [scale bar: 79 on a 0 to 100 line] It swings a lot
> day to day, has jumped 10% in a day often lately, and traded heavily today.
> **How much to trust it.** Tested and passed on past data, for the size of the move only, not the direction. Live
> check still running: nothing graded yet. → the record

Detailed adds today's lines unchanged, with *days to cover* and *shorts* as glossary terms.

### 2. Swing, ranking header and row 1 (MKTX)

Before:
> The chance is the model's estimate that the 3-ATR reference target is reached before the 2-ATR stop within 20
> sessions. · No edge on history · On 146 past dates its list made −0.47% a trade after costs against +0.20% for the
> average stock (difference −0.67%, t −0.5 / −2.9 by half; last 12 months −1.06%).
> 1 · MKTX 165.87 · 27% · 27% on history · 65 · … · P(+5%) 39% · P(−5%) 22% · ±1.0% · 165.22 / 166.85 narrow range

After (Simple):
> **What it says.** The model ranks MKTX first today and gives it 27 in 100 to reach its upper reference line
> ($166.85) before its lower one ($165.22) within 20 trading days.
> **What it means.** 27 in 100 is the same as the average for any stock on past data, so first place here is not a
> strong reading. This stock trades in a very narrow range, so the upper line is close. [scale bar: 27 against the
> usual 27]
> **How much to trust it.** Tested, did not pass: treat as a description only. On 146 past dates this list made
> −0.47% a trade after costs; the average stock made +0.20%. → the record

Simple shows 5 columns (rank, ticker and price, model's chance, strongest reason, trust); the other 7, and the t
figures, are in Detailed.

### 3. Track record, "Said versus happened"

Before:
> 4,442 graded. Said 37% on average; it happened 38% of the time. The widest band gap is 5 points. Miss score
> 0.1840, better than always saying the overall rate (0.2353).

After:
> **What it says.** Across 4,442 settled questions the exchange's prices said 37% on average, and the thing happened
> 38% of the time.
> **What it means.** Very close: where these prices said about 50%, it happened 53 times in 100. The furthest any price
> band was off is 5 points. [scale bar: miss score 0.184, where 0 is perfect and 0.235 is what you get by always
> guessing the average]
> **How much to trust it.** This is a count of what happened, not a forecast. 4,442 results is a large record.

### 4. Options flow, first unusual print

Before (12 columns):
> Dec 8, 11:10 AM ET–Dec 8, 2:02 PM ET · QQQ · $642.32 ($648.69 at read) · $648 put Dec 8 · 157,257 · $8.73M · 163.9
> · 0 · 0% · Bought (hint) · 66.2 · Opening likely

After (Simple):
> **What it says.** On Tue Dec 8, about $8.73 million was paid for QQQ puts that expired the same day at $648 (QQQ
> was $648.69 then). A put gains if the price falls.
> **What it means.** Much heavier than usual: 164 times as many contracts traded as were already open, which
> suggests new bets rather than old ones being closed. Our read is that they were bought, and that is a guess from
> the price, not a fact. A big put trade can be insurance on shares someone owns; it is not a forecast of a fall.
> **How much to trust it.** Not tested yet: shown as context, not used in any score. This list is stale: last read
> 4 days ago.

The stale notice moves into the trust line of every row instead of sitting once in the header.

### 5. Stock page, evidence block, "Options and short positioning" (AAPL)

Before:
> Options and short positioning · nothing unusual · test: passed in part
> Option volume balanced (46% of contracts were calls).
> Record: Heaviest call buying passed in part: ahead of the average stock over the next 20 sessions on history,
> before costs, and not over 5; heavy put buying showed no edge. The rebuilt squeeze score passed: its likely group
> reached +25% in 10 sessions more often than all stocks, and fell 25% more often too.

After:
> **What it says.** Option trading in AAPL was balanced: 46% of contracts were bets on a rise (calls), 54% on a fall
> (puts).
> **What it means.** About usual. Nothing here leans either way today. [scale bar: 46 on a 0 to 100 line, middle
> marked]
> **How much to trust it.** Tested, passed in part. What passed: the short-squeeze score flags big moves, both up
> and down. What did not: heavy call buying only helped before costs; heavy put buying did not help. → the record

### 6. (extra) Kalshi, "The same question cheaper on one exchange"

Before: "+2.7¢ a pair after fees at the stored quotes; the two exchanges' rules may differ"
After: "**What it says.** Buying Yes on one exchange and No on the other cost 97.3¢ in all after fees, and one of
the two pays $1. **What it means.** That would leave 2.7¢ a pair, but only if both exchanges settle the question
the same way, and their rules may differ. **How much to trust it.** Arithmetic on prices saved earlier today, not a
tested edge; prices move."

## 6. Stages

- **A** (`plainread-a.patch`): the kit in section 4, its tests, and the ten cards ranked in section 2. Glossary
  page. Reading switch. "How to read this page" on those ten tabs.
- **B** (`plainread-b.patch`): the remaining tabs and the blocks other builders are landing (bet outside view, What
  people are saying, Best bets reasons, catalyst chips, dividends), by wrapping their components after a late
  rebase.
- **C** (`plainread-c.patch`): readability guard (sentence length, undefined terms, reading grade ceiling about 8),
  "New here? Start with these five things" on Today, and 10 pages looked at 375 px and 1440 px.

## 7. Owner decisions

1. **The trust phrases.** Accept seven phrases (section 4) instead of the brief's four? The four cannot hold "passed
   in part", "passed on past data, live check running" or "void" without changing a label. Until answered, stage A
   uses the seven.
2. **Default reading mode.** Simple (the brief's default) or Detailed? Simple hides columns behind one click for a
   returning owner. Stage A ships Simple as default with the switch in the header.
3. **Scale words need a yardstick.** Where a card holds no "usual" figure (days to cover, option rank score), the
   proposal is to show the figure with "no usual level stored" and no scale word, never a guessed threshold. Adding
   a stored yardstick is a data change and outside this round.
4. **One word for a trading day.** Replace "session" with "trading day" in visible text (1,818 uses; test names and
   ids unchanged)?
5. **Dates.** "Fri Dec 11" everywhere in Simple, the ISO date kept in Detailed and on hover?
6. **Research prose on What passed a test** (Newey-West, Benjamini-Hochberg): keep in Detailed only, with a plain
   one-line reading in Simple?
