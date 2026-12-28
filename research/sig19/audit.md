# sig19: revenue read right for every company

**Answer.** A kept revenue figure that cannot be the company's whole revenue now reads "not known" everywhere, from the first collector passes after the deploy and without asking the SEC. The better way to choose the revenue tag is written down, built and switched off. It is not proven: no filing was read by it, because the site stores no filing's other revenue tags and SEC reads are paused until 2026-12-29 05:08Z. The test on 300 or more held-out companies runs on the site as copies are read again.

Registered first, in one commit before any code: `2026-12-28-sig19-revenue-not-known-when-wrong`, `2026-12-28-sig19-total-revenue-tag-rule`, `2026-12-28-sig19-records-on-wrong-revenue-note`.

## 1. The shown harm

A copy's revenue is set aside when cash from operations is above it in every quarter kept (four or more), when profit is above it in every year kept (two or more), or when it is more than 20% away from Nasdaq's stored figure for the same quarter. The filed figure stays in the copy with the reason, so nothing is lost and the step can be undone.

| Surface | Before | Now, for a company set aside |
|---|---|---|
| Stock page, key figures | Price to sales, sales growth and margin from the part figure | "not known"; twelve months' sales from Nasdaq's company page, by name, when four quarters are stored |
| Stock page, company figures | Part figure in every table and in the twelve-month sentence | One line says why; revenue, margins and gross profit worked out from revenue show a dash |
| Undervalued | Ranked on sales against value, F-score and Altman Z | Outside Finance: not ranked, with the reason. Finance: stays, because no Finance yield uses revenue; F-score not known |
| Growth card | Growth from the part figure | No card, with the reason; no evidence lines |
| Explosive, screens, daily tabs, Breakout growth | Growth from the part figure | No growth figure. Nasdaq's own stored read is still used where the page already picked it |
| Revenue against price | Ranked | Left out of the comparison |

**Counts.** Not known yet: the live copies can only be counted on the site. Already published: 32 of 2,069 companies with sales on the Undervalued list of 2026-12-24 had profit or cash above sales, 15 of them landlords, 3 of the 32 BUYs (audit29). That test is close to the first two reasons here; the third will add more. My expected answer, registered: 5% to 15% of the copies that can be compared, and 60 to 200 companies off the Undervalued list.

## 2. The tag rule (built, off)

One measure per company, used for every period shown; a period it lacks stays empty.

1. A total the company states (`Revenues`, revenue net of interest expense, utility operating revenue, real estate revenue, the old sales tag), if it covers the newest quarter and is never under 99% of one of its own parts.
2. Else a total added up: lenders, interest income plus other income; insurers, premiums plus investment income plus contracts; landlords, rent plus contracts, when rent is at least a tenth of contracts.
3. Else contract revenue.

It is judged against Nasdaq's stored figures, half the companies held out by a hash of the symbol. It passes only if held-out agreement rises, at most one company gets worse for every five that get better, and no sector of 20 or more loses over 2 points. Until then the held-out half shows only its size.

**Known limits.** Nasdaq's figures stopped on 2026-12-08 and may state a lender's sales net of interest. A copy holding, say, 85% of the sales passes the check.

## 3. Refresh

- 5,442 kept copies (last count, 2026-12-25). Each is read again every 7 days already: 777 a day. A pass reads 25, so 1,200 a day; 40 in a backlog.
- The value figures' version goes from 1 to 2, so the slots a pass leaves unused go to copies without the tag figures, set-aside companies first. **No pace, limit or pause changed, and no request is added to a pass.**
- From 2026-12-29 05:08Z: at 1,200 a day all copies hold the tag figures after 4.5 days, and the 80% the test needs after about 3.6 days (2027-01-01 or 02). The weekly re-read alone finishes by 2027-01-05.
- The 2009 history load is a separate job of 40 companies each half hour: about 4,064 were left, so 102 half hours, 51 hours. Both run in the same days, together about 65 requests a half hour (80 in a backlog). Neither slows the other. A refusal stops both.
- Storage: about 1 KB a copy, 5 MB.

## 4. The 2009 history has the same fault, and is not changed here

`src/lib/filings/xbrl.ts` takes the same tags in the same order, so `filing_history` holds part-only sales (buys10 counted at least 42 of the first 255 companies). The brief asks for the rows to be fixed before the quality and value test scores. **The register says otherwise and was kept:** buys10's two addenda of 2026-12-28 state that the fault stays in the judged cells and the inputs do not change. A corrected reading may only be described.

What would save 4,319 more reads later: keep each filing's twelve-month sum per revenue tag as an optional fifth value in the row while the load is still running. The 255 companies already loaded would be read once more (6.4 half hours). Those files belong to buys10, so this is a proposal, not a change.

## 5. Records already written

No row is rewritten or scored again. `step=records` counts, for each monthly Undervalued record, ten-fastest list and revenue-growth estimate, how many of its names are set aside today; the count goes beside the verdict. The ten-fastest test and the blank-check corpus still read the figures as filed, because their registered inputs are fixed.

## 6. After the deploy

All owner-only, `GET /api/collect?only=audit1&family=sig19&step=...`, in the database window. The `corpus` answer names companies: do not print it in a public log.

1. The figures step's line says "kept copies checked for part-only revenue", then "all checked" after 4 passes (1,500 a pass).
2. `step=held`: `sweep.done` true; the counts by reason and sector. After the next Undervalued build `undervalued.heldStillOn` holds Finance names only and `leftFor` counts those that left.
3. `family=audit29&step=revenue-part`: the same counts before and after the sweep, because it reads the figures as filed.
4. One landlord named in `value_rows` before the deploy: its page says "Revenue not known" and shows no price to sales.
5. `step=records`: the note's counts.
6. `step=corpus` from 2027-01-02: when `ready` is true, read `heldOut.verdict` once. If it passed, set `RULE_ON` and raise `SWEEP_VERSION`; the kept copies are worked through from the store.

## 7. Not verified

- No live count, and no page seen with real data.
- The rule against a real filing: the tag names come from the SEC's published taxonomy and the tests use hand-made files.
- That 300 held-out companies can be compared.

## 8. Next rounds, by value

1. Judge the rule and switch it on (check 6). Turning it on changes the ten-fastest test's input, so that needs its own register entry first.
2. The fifth value in the history rows, before the load ends.
3. A second source that is still updated: Nasdaq's figures age, so the third reason weakens each quarter.

Skipped as low value: the eight-company list of revenue jumps (large technology and drug companies) keeps its own read; the Breakout cell for a set-aside company says "no year-ago", not the fuller reason.

## Changelog lines

- fix: Some landlords, lenders and insurers were shown with only a small part of their sales. Where the figure cannot be right, the stock page now says "not known" and shows the sales on Nasdaq's company page, by name, when we have them.
- fix: Outside the finance sector, a company whose sales are not known is no longer ranked on the Undervalued list, and its page says why. The wrong figure is no longer used on the Explosive, growth and Breakout lists either.
- data: Each company's filing now also gives us the other headings its sales can be under. A better way to add them up will be used only if it proves more accurate on companies it has not seen.
