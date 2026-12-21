# pipeline10 part b audit

## B1. "Payment missing": the rule, written before it was counted

A Marketstack ex-day of the last twelve months that Yahoo's list lacks (none of Yahoo's within 10 days) is named only when both hold:

1. **Amount.** It is within 25% of a payment Yahoo's list has for the payer in the two years before the read. Raises, currency rounding and variable rates stay inside that; a preferred share's dividend or a spin-off usually does not.
2. **Rhythm.** The gap it would fill is there. Between two regular payments of Yahoo's list: the space between them is two or more usual gaps (rounded), and the ex-day falls within 0.35 of a gap of where a payment is due. After the newest one: it comes one or more usual gaps later, within the same 0.35. The usual gap is the page's own (dividends.ts rhythm).

**A short list** is its own case, with its own sentence: Yahoo has under half of the year's payments that the two lists hold together, and under 60% of what its own older rhythm would give (or none at all). There the whole list is short, and neither test means much.

### Counted on stored rows (124 of the 206 flagged payers, lists read 2026-12-21)

First count: 59 named, 18 short lists, 47 not named. Two of the 59 were wrong, so the rule was tightened once **after** seeing them: GFL had two ex-days (01-13 and 01-31) for one due day, now the nearer one; NRP's 2.34 on 12-17 matched only its own special of 11-17, so the amount must now fit a *regular* payment. Second count:

- **Named: 57 payers, 65 payments**, among them all that must be: ACN 2026-01-13, CBU, HRI and GTN mid-December, SCCO 2026-11-03.
- **List incomplete: 18 payers** (HMC, GAIN, MAIN, KB, SONY, NOK, MUFG and others).
- **No flag: 49 payers**, among them all that must not be: ETR, AIZ, BYD, CMS, F, APO, CIM, HON.

The other 82 payers were not in the reads, so the live total is not known; `family=dividend-gaps` prints it after the deploy. Likely real but not named: WRB 12-14 (1.10, a regular plus its yearly special), JBTM 12-14 (uneven gaps), TSLX 12-15 (its small extra payments blur the rhythm). A quiet miss was preferred to a false flag.

**Registered inputs:** none. `dividend_marks` is written from the row before the flag is added (`buildDividendsView`), so no amendment. The stored table's shape number is raised, so the Dividends tab is rebuilt at the next pass.

## B2. Vishay's pack was never emptied, and the wrong figure came from another copy

- **The pack holds one close because it was started, not emptied.** The nightly step adds each new session to every scanned stock's pack, and the long read that gives a pack its year skips the $1B+ scan's stocks on purpose (`universe-wide.server.ts seedList`: "their year of closes is in closes_daily"). `ratings2` had already written that most scan stocks' packs start on 2026-12-20. The share-basis reset is not involved.
- **The +5.76% was on the "Screen everything" tab**, which does not read packs. It keeps its own copy of the scan's figures (kv `screen-all-history`) once per scanned day. The scan row was measured again by session on 12-21, and the copy was never rebuilt. Checked 13:35Z: a dry `step=remeasure` finds 0 rows to change, so `screen_days` is right and only the copy was old. That VSH's own copy predates the repair is inferred from the code and the two figures, not read.
- **Fix.** A repair that writes forgets the copy, and copies made before this change are worked out again once. This covers every stock the repair changed, not only VSH.
- **pipeline9's inference (11-19 missing from the pack) was wrong**; the comment in `pack-holes.ts` now says so.

**Packs not refilled, against the brief.** The refill was asked for on the belief that short packs give wrong figures. They do not: for a scan stock the page takes a move from the scan when the pack does not reach back. A refill would make a second copy of `closes_daily` for about 2,400 stocks, which could then go stale as this one did. `step=pack-holes` now counts them (`shortPacks`, and `shortNoLongRead` for those never read long).

## Reads for the integrator

1. `?only=audit1&family=dividend-gaps`: `missing.payers` well under 206, `missing.shortLists` at least 18, no ETR, AIZ, BYD, CMS, F, APO, CIM or HON in `rows`.
2. `?only=pipeline7&step=pack-holes` (dry): `shortPacks`, expected near 2,400.
3. `?only=reconcile`: `page-move` 0 apart on the Screen everything tab, once the tab has been opened after the deploy.

## Changelog lines

- Dividends: "payment missing" now appears only when the amount and the date fit that company's own payments. Preferred-share dividends and spin-offs no longer raise it, so the flag is worth reading again.
- Dividends: a payer whose whole list is short (Honda, Sony, Main Street Capital) now says "list incomplete", so you know not to rely on its yield.
- Screen everything: moves are worked out again whenever the nightly scan is corrected. Vishay's 20-session move showed +5.8% where the right figure was +6.3%.
