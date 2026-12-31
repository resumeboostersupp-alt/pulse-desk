# lag2: a second proof that a listing is a company (2026-12-31)

Register: 2026-12-31-lag2-laggard-lists-second-proof-of-a-company, entered alone before the code. No list had been written.

## A correction to lag1
We said the live likely-laggard list would fill with funds. That was true of saved prices kept elsewhere, not of the live store. The live count for the session of 2026-12-29 found one fund (IBIT) among 465 names, and no fund on the list of 46. The lag1 entry expected 70% to 98% of the list to leave; 3 names left. What its rule removed instead were 33 names it knew nothing of, mostly real companies.

## Why so many were unknown
From the code; the live store was not read here.
- The SEC's industry code is kept only where the site has read a company's filing list. Once the store of filing lists is full, that reader asks only for companies priced from $9.50 to $12.50.
- The other proof was revenue in kept SEC figures. Many foreign companies file figures the site cannot read, and a young drug company has no revenue at all.
- APA is a US company with revenue, so its case is different, and the cause could not be settled here. One fault found in the code fits it: the old read looked at twelve-month and yearly revenue, not at single quarters. All three are read now, and also revenue set aside as uncertain. The route shows what is kept of each name.
- No fault was found in the matching of share classes or SEC company numbers.

MKTX: the list of securities is read during the day, and the exchanges' files already show the next session. A stock on its last day can be gone from it before that day's close. The old rule then said it was never on the list. A listing dropped on the list day itself now counts as held. Whether that is what happened to MKTX could not be checked here. If the route still names it, `held` gives the dates.

## The rule now, in order
1. Mark, symbol, name and SEC code can keep a listing out, as in lag1.
2. An SEC code that is not a fund code lets it in.
3. A filing list that was read and holds no code keeps it out, as in lag1.
4. An industry label that says trust, fund or blank check keeps it out. Real estate investment trusts are companies.
5. Revenue lets it in.
6. The industry label of the site's own stock lists lets it in, unless it is a mixed label or a unit is listed under the same name.
7. All else stays out as nothing known, and is counted.

Mixed labels are those our stock lists also give to closed-end funds and lenders set up as funds: Finance: Consumer Services; Finance Companies; Finance/Investors Services; Diversified Financial Services; Investment Managers; Investment Bankers/Brokers/Service; Textiles; Other Consumer Services.

No company is named in the rule. The model, its scores, the dates, bars and judges are unchanged.

## The route
`/api/jobs?mode=lag1-pool`, minutes 0 to 9 of a half hour, read only. New:
- `cameInBy`: companies by SEC code, revenue and industry label.
- `byKind.*.symbols`: every symbol left out.
- `details.nothingKnown`: for each, whether an SEC company number and a copy of its figures are kept, its label, and whether a unit has the same name.
- `details.byIndustryOnly`: the same for those let in by the label alone. Read this for APA.
- `details.notOnTheList`: when our list of securities held the symbol.

Expected: 26 to 33 of the 33 come back, most likely about 30; a list of 45 or 46 names, at most 4 of them different from the 46 before any rule; MKTX back with a chance of about one half; IBIT still out.

## What changes on a page
Nothing today: no list is in force. No BUY is hidden, renamed or moved by this change. The older rules will read the list from the first one on, as before.

## Doubts
- A real company under a mixed label, with no SEC code and no revenue kept, stays out. The route names it.
- A lender set up as a fund can still get in on revenue, or on a label of another kind that the source gave it by mistake.
- MKTX's own label is a mixed one, so it comes back only if its SEC code or revenue is kept.
- A label now counts towards the check that the kind is known for at least half of the stocks. If every SEC code and figure were lost at once, a list could still be made from labels alone. The list's own counts (`detail.pool.by`) would show it.
- The labels are a fixed file. A company listed since has none.

## Changelog lines
- fix: The monthly list of likely laggards no longer leaves out real companies such as Alibaba and BP because we keep no SEC industry code for them. We also said that funds would fill this list. On the live site that was wrong: we found one fund, and it was not on the list. No list has been written yet.
