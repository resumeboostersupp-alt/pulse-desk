# e2e15: the faults the 2026-12-28 checks turned up

Answer: a day with no stock BUY now says why, on every page that can list one, with the date and SPY's two figures. No BUY changes: on the stored closes of 2026-12-24 the old and new code give the same answer for all 2,199 stocks, and all 41 BUYs stay. Four other faults were fixed on the way. No register entry was needed: the stricter rule, its records and its gates are untouched.

## Changelog lines

- fix: On a day when SPY is below its 200-day average, every page that lists stock BUYs says no stock is a BUY that day, with the date, SPY's close and its average, so an empty list no longer looks broken. While there are BUYs, the pages say how far SPY is above that line.
- fix: An empty list of stock BUYs now says which of three things is true: SPY is below its average, that day's close has not been checked yet, or it was checked and no stock met the rule.
- fix: When a stock's 52-week high cannot be read, the page gives the true reason: too few closes, no close stored for the day, a recent share split, or a faulty stored price. No BUY changed.
- fix: While the site is leaving the SEC alone after a refused request, the pages that show company filings say so, with the time it stopped and the time it starts again.

## Findings

| # | Finding | Severity | Fixed |
|---|---|---|---|
| 1 | With SPY under its average, most pages said only that SPY is "not above" it, with no figures; Under $10, the explosive board and the Stocks list said no stock met the rule, or showed nothing | High: SPY was 0.43% above the line | Yes |
| 2 | A page still on the session before the newest one could say "no stock met the rule" when the cause was SPY | Medium | Yes |
| 3 | Undervalued's and Under $10's "Buys only" could say no stock met the rule while there were BUYs elsewhere, or before the readings had loaded | Medium | Yes |
| 4 | "Under a year of clean closes" was also said for a missing close, a split and a faulty close | Medium | Yes |
| 5 | The stricter BUY was still called a shadow rule in the surface map, two collector lines, one data row and two rows of the test ledger | Low | Yes |
| 6 | The Signal column's help on Under $10 and the explosive board promised "strong before weak"; stocks have had one kind of BUY since the stricter rule | Low | Yes |
| 7 | Top picks announced the Screener's list of buy signals as "Coming"; it is live | Low | Yes, with a link |
| 8 | Sources said EIA was "not yet tried live"; it is paused by the owner after refusals. Three keyed sources said the same after answering (site health, 2026-12-21) | Low | Yes |
| 9 | Station normals were kept 90 days, so a parser fix could take three months to reach the Weather page | Medium | Yes |
| 10 | Eight places showed SEC figures or filings without saying the SEC was not being read; the growth card promised a read "twice an hour" | Medium | Yes |

## 1. A day with no stock BUY

One function (`stockState` in `src/lib/buys6/shown.ts`) picks the sentence; every page draws it.

| State | Sentence |
|---|---|
| SPY at or below the line | "No stock is a BUY at the 2027-02-02 close, because SPY closed at 540.00, 15.56% below its 200-day average of 639.50." |
| Not checked yet | "The 2027-02-02 close has not been checked against the stricter rule yet, so no stock is called a BUY on it." |
| Checked, none met it | "No stock met the stricter rule at the 2027-02-02 close." |
| There are BUYs | "SPY closed at 660.00 on 2027-02-02, 17.75% above its 200-day average of 560.50; at or below it no stock is a BUY." |

(Figures from the made-up test store.)

- **Tested through each server answer, in all four states:** Every stock, Best buys, Opportunities, Undervalued, the Signal card, Today.
- **Tested through the shared view and the page's source:** Swing, Under $10, Picks, the explosive board, the Stocks list. They read the same view in the browser, and no test here can draw a component.
- **SPY's average** is of the stored closes, split-adjusted and without dividends. That is the frozen rule's own basis.

## 2. The reason a 52-week high cannot be read

| Test on stored closes | Old and new differ | BUYs of 2026-12-24 kept |
|---|---|---|
| 2,199 stocks, read as nightly-scan stocks | 0 | 41 of 41 |
| The same, read from a stock's own pack | 0 | 41 of 41 |

- The one stock the site gave this reason on that session was listed in February 2026, so "too few closes" was right for it.
- The closes are the ones each stock's page served in audit29. They are not a copy of the database.

## 3. Old words

Every string in the source was searched for "shadow", "not yet tried", "coming", "will replace" and "strong before weak".

- Left: the header comment of `buys1/strict.ts` says nothing there is shown on a page. That is no longer true, but the file is frozen.
- Left: twelve or so keyed sources still say "not yet tried live". No saved evidence shows whether they have answered.
- Left: the "what is missing" notes of the driver cards and the squeeze card say sec.gov refuses this site. The collector does read SEC filings, so the words should say these figures are not read yet; next round.
- Left: Top picks still lists "Likely to sell shares", "Upward catalysts ahead" and "What changed, and why it moved" as coming. The first is not being built; an owner's choice whether to drop them.

## 4. Collector stores

The whole list, with a reason for each, is `COLLECTOR_STORES` in `src/lib/parser-stores.ts`.

| Case | Stores |
|---|---|
| Versioned now | Weather normals (90 days), the weather blend (an hour), world stock indexes (a session), House members and committees (a day) |
| Versioned already by e2e14 | Weather boards, weather outlooks |
| Replaced within hours, no version needed | Central-bank rates for Currencies, economy odds, props book lines, the stock scan snapshot, big options trades |
| A daily record; one version would discard or mix days | Day sentiment, options activity, day listing, stock packs, revenue history |
| Source refused, never read again | Attention, analyst and insider lists, company growth |
| Can keep an old reading, not versioned yet | Symbol directory, crypto developers, revenue against price, growth figures under $10 |

The symbol directory looks easy and is not. Each read is compared with the last to record delistings, so a changed parser would record false ones.

**Requests this deploy adds: none.** All four new versions are 1, which is what a stored copy without a version counts as.

## 5. Pages that use a paused source

| Page | Before | Now |
|---|---|---|
| Company figures, insider filings | Read date and the pause | Unchanged |
| Key figures on a stock page, revenue against price | Read date | Unchanged |
| Small deals | The pause, with its end | Unchanged |
| Undervalued | Read dates only | Also the pause |
| Under $10, Every stock's insider column, Dividends, the growth card, What the filings say, Catalysts "Just happened", the small-stock context notes | No word of the pause | The pause, with both times |
| Squeeze watch | The date of the share count | Unchanged |
| EIA, Nasdaq and Alpaca blocks | Read date, or the refusal and its date | Unchanged |

The sentence reads the hold every SEC reader already keeps. It never sets, shortens or lifts it, and asks the SEC nothing.

## Checks after the deploy

1. `mode=buys6-check`: for 2026-12-24, strict 41, disagree 0, and the missed counts as before (weak uptrend 421, under $20M 71, more than 5% below high 38, under $5 34, usual trading not known 26, other share class 1, too few closes 1). If a newer session is in, disagree must still be 0.
2. After the next Screener call, the stored answer `buys6-strict-days` carries `spy` with a close and an average. Until then the pages say nothing about the gap.
3. `mode=buys4-map`: the row reads "The stricter BUY's forward record".
4. Until 2026-12-29 05:08 UTC, Under $10 and Undervalued show "SEC reads are paused", with 2026-12-28 05:08 and 2026-12-29 05:08. After it, the sentence is gone.
5. First session after the deploy: if SPY closes under its average, Today, Every stock and Under $10 all show the same sentence with the same two figures.

## Not verified

- No page was opened. The browser-only places are held by their source and by the functions they call.
- The live pause time is from the caller's brief, not read by this round.
- "Has answered the site's reads" for TMDB, CollegeFootballData and Tomorrow.io rests on one saved health read: requests with no refusals or failures.

## Skipped as low value

- A SEC note on the price chart's filing marks: each mark carries its own filing date.
- A version for each half-day part of the crypto developer store: most of it is replaced within two days.

## Next rounds

1. The symbol directory: a read that skips the comparison, so a parser fix can reach it safely.
2. Versions for the two SEC stores left out, once the revenue-tag work is in.
3. Clear the "not yet tried live" notes from the site's own record of answers instead of by hand, so they cannot go stale.
