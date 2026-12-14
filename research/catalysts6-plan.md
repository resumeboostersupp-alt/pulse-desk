# catalysts6: Catalysts tab upgrade (plan, 2026-12-14)

Owner 2026-12-14: "Let's upgrade our catalysts tabs and stock and asset tabs and all over our bets and commodities tabs".
Builds on catalysts5 (on builder/integrator). The catalysts5 one-shot study stays owner-timed (after about Jan 2): not run.

## Evidence at start
- Accuracy check 49275545153 (catalysts page, stored view built 2026-12-14 10:01Z): 551 company dates = 434 earnings
  (all "estimated": one vendor), 100 trials (name match), 15 splits, 2 ex-dividend, 0 lock-ups, 0 IPOs. Earnings run only
  through 2027-01-27 although the view promises 90 days: the Alpha Vantage store is cut at 45 days when written.
- Live check 49296639324: catalysts@phone is 24,226 px tall before any fold (budget 12,000): the 100-row Upcoming list.
- dataaudit8: dividends and IPO/lock-ups missing. api.nasdaq.com (and all of nasdaq.com) refused, reader retired by rule:
  never contacted by anything here.

## Migrations claimed: 0150-0154 (0150 used: ipo_filings, ipo_companies)

## Stage A: calendar completeness and freshness
1. Earnings: keep Alpha Vantage's whole 3-month horizon (one request, already made) instead of 45 days.
2. Ex-dividend from three stores, no Nasdaq: (a) Marketstack declared ex-days (marketstack_dividends rows dated ahead,
   shown only when Marketstack's dividend comparison has passed; otherwise counted and held back), (b) a weekly
   Marketstack "dividends ahead" read for at most 100 payers whose next ex-day is due within 45 days (misc lane, counted
   before asking, under the 97,000 stop), (c) the Dividends tab's rhythm estimate (labelled an estimate from past dates).
3. IPOs and lock-ups from the SEC (server only, after the SEC pause lifts 2026-12-15 02:31Z, through secRequest and the
   SEC refusal record): the EDGAR daily form index (one file a day; 424B4, EFFECT, S-1, F-1) back 190 days, then each
   new 424B4 filer's own filing list (data.sec.gov submissions, one request a company) to tell an IPO (S-1/F-1 on file,
   no earlier 424B4 or 10-K) from a follow-on. Lock-up end = pricing day + 180 (estimated; the prospectus states the
   real term). Registration declared effective with no 424B4 yet = "IPO may price" row.
4. Data status lines say read / nothing in window / not read yet / retired by rule / held behind a gate.

## Stage B: per-event move history and links
- Each upcoming earnings row: this stock's own past results days (8-K item 2.02 in the stored SEC filing list) with the
  two-session move SIZE around each (close before to close after, from stored closes): n, median, largest. Size only.
- Links: the last results 8-K, the latest 10-Q/10-K, the company's EDGAR filing list; Just happened rows link their
  filing.

## Stage C: this week, empty states
- "This week" sub-tab first: the next 5 sessions day by day, company dates (watch list first) and market dates, compact;
  every empty day says why (nothing stored vs a source not read that far). Fixes the phone height budget.

Not built: news readers (media5), company newsroom readers (owneryes: reuse when they land), no direction words, no
register entries needed (descriptive size records only; nothing judged).

## Delivered (stages A-C, one patch series)
- Migration 0150_ipo_calendar.sql (ipo_filings, ipo_companies). 0151-0154 unused.
- New collector step "catalysts6 ipos" (stocks lane; www.sec.gov + data.sec.gov through secRequest; stops on the shared
  SEC pause; about 19 requests a pass while back-filling 190 index days at 6 a pass, then about 1-3 a day).
- Marketstack misc lane: "dividends ahead", one request a week for at most 100 symbols (about 430 units a month at the
  per-symbol count), from the misc lane's 3% share, counted before asking; a 404/422 retires it.
- Alpha Vantage earnings store keeps 92 days (no extra request); list pages unchanged (liteOf, calendarThrough: 45).
- Catalysts tab: This week (default), per-row past report move sizes and filing links, Just happened and timeline link
  each filing, Data status states, IPO kind, honest empty texts.

## Integrator, after deploy
1. Apply 0150. 2. Let the collector run; after 2026-12-15 02:31Z the SEC pause lifts and "catalysts6 ipos" back-fills
   (about 21 passes for 190 days). 3. Check /api/health step notes for "catalysts6 ipos" and the Marketstack note for
   "dividends-ahead". 4. Live check: catalysts@phone height should fall (This week is compact).

## Not verified here
- No live SEC or Marketstack answer was seen (sec.gov refuses this machine; Marketstack is server-only): parsers follow
  the documented shapes and smalldeals' tested daily-index reader. Whether Marketstack returns declared FUTURE ex-days
  for a date range is unknown until the first weekly read; if it returns none, the rows stay "estimated".
- The forward record (2026-12-14-catalysts5-calendar-forward) logs every Upcoming event of its five kinds; with this
  round more lock-up and ex-dividend rows (most ex-dividend rows "estimated") enter it. Its rows store the confidence, so
  the judge can split them; "ipo" rows are not logged (not one of its kinds).
