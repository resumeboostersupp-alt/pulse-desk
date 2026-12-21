# pipeline7: the stored data end to end (2026-12-21)

Owner: "Please upgrade all data from end to end ... debug everything in our data and formulas". The per-source table is
`lineage.md`. Counts are audit1's checks read again on the live site at 08:00Z, before any of this is deployed.
**Nothing below has run on the live database yet.** The repairs write nothing until the first run by hand.

## Fixed in code, by figures affected

| # | Fault | Figures | Fix | Test |
|---|---|---:|---|---|
| 1 | Screener rows measured from an earlier read of the session's close than the newest stored (ORPEF 11.42 beside 14.22) | 538 of 25,985 rows | The newest read is used, on the row and on the market page's card. A history on another share basis shows the day move only. Amendment `2026-12-21-pipeline7-screener-newest-read` | fails on the old code |
| 2 | Moves counted over a missing session (AADX 2026-12-17 +2.81%; the day was +1.39%) | 115 day, 91 five-day, 44 twenty-day moves of 46,958 and 24,676 | Counted by NYSE session; a day whose previous session is missing gets no row and is kept in quarantine with the reason. Amendment `2026-12-21-pipeline7-scan-store-by-session` | the old rule's figure is asserted beside the new |
| 3 | One or two sessions missing from the two-year closes (AHCO 2026-12-07) | 232 of 2,470 stocks | Filled from Marketstack's stored bars, only where at least two nearby sessions agree within 0.5% and none disagrees | yes |
| 4 | Splits Marketstack lists that the site had not recorded; EMBJ's 4-for-1 read as a 76% fall | up to 122 splits | Recorded only when Yahoo's stored list holds the same split and the stored rows are still on the old basis; never applied twice | yes |
| 5 | Closes read before the official one were kept (BRK-A 867,565.10; official 860,800) | 68 (74 flagged; 6 are SITM's split) | The official close replaces them | the old behaviour is noted, not run |
| 6 | Screen everything (3-month, this year, 1-year high, RSI), breadth and the swing drawer read raw scan rows, which hold a few weeks and jump at a split (formulas1 L3) | about 2,400 stocks had no 3-month or year figure to read | They read the two-year closes on today's share basis | fails on the old code |
| 7 | Asia-Pacific closes dated a day early (formulas1 L4); a price from an open Asian session could be stored as a close | not counted | Dated on the exchange's own day; an open session gives no close | yes. That Yahoo stamps these bars at the open is taken from its US bars; `step=foreign-days` counts it on the server |

## The nightly end-to-end check

Inside the existing 06:33Z reconcile call, after the repairs. Up to 25 rows a tab, a different part of each list each day,
taken from the tab's own loader or kept copy and worked out again from the stored rows. Five kinds on Data status, and one GitHub issue
per kind newly apart:

| Tab | Worked out again |
|---|---|
| Screener, Screen everything | close, day move, 20-session move |
| Undervalued | close; P/E as market value over the kept SEC net income |
| Dividends | close; twelve months of payments; trailing yield |
| Today's signals | close |
| Short interest | days to cover |
| Live now | stocks up and down |
| Best bets | cost from each side's price and fee |

A move a stock tab shows empty although both stored closes are there is named in the notes.

It does not cover the weather, politics, sports, macro, crypto, currency or futures tabs. It samples: a clean night is not proof that every row is right.

## Checked and not changed

- **Undervalued's dividend yields (38 of 1,080 apart; 5 at 25% or more).** Not a new fault. The deployed rule gives no yield at all for a payment marked extreme, so TASK's 36.6% can only have been written before that deploy (06:38Z). The list rebuilds once it is six hours old, so by about 12:40Z. No route shows its build time; `?only=pipeline7&read=1` now does. If any remain after a later build, it is a fault.
- **Best bets' fee (3 of 53 at zero on Kalshi).** The site uses zero only when the series' stored rate is zero. Not confirmed with Kalshi.
- **63-session highs and lows, dividend yields and returns, best bets' costs:** 0 apart.

## Left, and why

- **Dividends apart from Marketstack (18 of 2,000).** The tab shows Yahoo's amount; Marketstack's is shown nowhere. UBS and NOAH correct on their next history read; six foreign payers look like net or other-currency amounts; DAC (6 times) and nine others (BAP, AU, ELPC, CBSH, GRFS, EMBJ, RCI, HMC, SCCO) have no confirmed cause and no third stored source to settle them.
- **Ten wrong Marketstack closes** (AMX, RCI, WEX and others): shown nowhere, and the gap fill refuses a bar that jumps. SITM is a real split, not a wrong listing.
- **Move since call:** each estimate kind stores a different outcome shape; no recompute was built.
- **CBSH's 5% stock dividend (2026-12-01):** only one list holds it, so it is not recorded.
- **TON-USD:** one bad stored price on 2026-12-02 (0.0015 beside 0.93).
- **Sources not answering:** EIA (two sources, five feeds) and Pyth Pro refuse; OECD has not answered since 12-07; the ECB was down at 08:00Z. A refusal is not worked around.
- **Hong Kong, Taipei and Mumbai holidays** run out on 2026-12-31.

## Changelog lines

- Stock moves are counted by trading session. When a session is missing, the day shows no move instead of a two-day one.
- Screen everything now has 3-month, year-to-date and 1-year-high figures from two years of closes, adjusted for splits.
- The Screener uses the newest stored close of each session.
- Closes in Tokyo, Seoul, Sydney and other Asia-Pacific markets carry their own trading day.
- Each night, sampled figures on eight tabs are worked out again from the stored data, and Data status shows any that disagree.
