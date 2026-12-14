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
