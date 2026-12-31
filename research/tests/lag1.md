# lag1: the live likely-laggard lists hold companies only (2026-12-31)

Register: 2026-12-31-lag1-laggard-lists-companies-only, entered alone before the code. No list had been written.

## What was wrong, checked in the code
`listOf` (src/lib/learn/laggard.server.ts) left out SPY and listings on foreign exchanges, nothing else. closes_daily is filled for every US listing we ask Marketstack about, funds included (marketstack.server.ts, `scope = 'us'`), and nothing later in the job looks at the kind. So funds could be on the list, among its placebo names and in the 300. Nowhere else keeps them out.

## The rule
A listing is in when all of these hold:
1. The daily list of US securities (tables securities and security_ids) held it on the list day as a common stock or a depositary share.
2. It is not one of the kinds below that stay out.
3. The SEC's industry code for the company is kept and is not a fund code. Where its filing list was not read yet, revenue in its own kept SEC figures is enough.

Everything else is left out and counted. The filter comes before the ranks, so the ranks, industry averages, the tenth, the placebo names and the 300 all come from companies.

| Kind | In or out |
| --- | --- |
| Common stock, each class | in |
| Depositary shares of a foreign company (ADR) | in |
| Property companies (REITs), operating partnerships | in |
| Funds, exchange-traded notes | out |
| Closed-end funds | out: by mark, by name, or no SEC industry code |
| Lenders set up as such funds (BDCs) | out: the same three ways |
| Blank-check companies | out: by name or SEC code 6770 |
| Royalty and commodity trusts | out |
| Preferred shares, warrants, units, rights | out |
| Paper backed by another company's debt | out |
| Kind not known | out, counted |

No list that day, nothing stored, another try at the next run, with the reason in the job's note, when: the list of securities is more than 5 days older than the list day or cannot be read; it holds under 3,000 stocks for that day; the code or revenue is known for under half of the stocks; or fewer than 300 companies are left where 300 or more names stood before.

## The two judges
Unchanged. They read the stored lists, and every list is written under this rule. Each stored list carries the entry's id and the counts by kind in `detail.pool`.

## The model's own data
Funds could be in the fit and in the published past figure. scripts/learn2-wl.mjs `assemble` takes the saved charts of the site's stock lists and adds every stored series with enough history; it leaves out foreign listings only. The site's stock lists themselves hold 91 names that our listing copy of 2026-12-20 marks as funds, mostly closed-end ones. How many of the 1,144 added series were funds is not kept, so the share cannot be given. Nothing was fitted or scored again.

## Who reads the list, and what changes on a page
On the day of the deploy: nothing. No list is in force yet, so there is none to read.

| Reader | From the first list on |
| --- | --- |
| Mark and warning on a stock (laggard-mark, laggard-warning) | shown on companies only; more companies carry it |
| The stricter BUY (buys1/strict, buys6/shown) | leaves out a stock on the list, as registered; meets more companies |
| Opportunities and Best buys (screener-opps, screener-best) | counts against a listed stock, as registered |
| Best-buy formula (learn5-formula) | leaves out a listed stock, as registered |
| Map of BUYs on the list (buys4/surface-map) | the worked-out list follows the rule; with no sound source it says why |
| Report card, rating evidence, ratings6 short record | read stored lists and their results; no change in code |
| asof-check, records counts | read dates only |

This change hides, moves and renames no BUY by itself. But the older rules use the list. Funds held most of its places; now companies hold them. So when the first list comes into force, more stocks can lose a BUY under those older rules than would have with funds on it. The counts route shows which BUYs of the older rule that would be.

## Counts, read only
`/api/jobs?mode=lag1-pool` (inside the database window, minutes 0 to 9 of a half hour). It writes nothing and reads no later price. It gives the pool and the listed tenth before and after, the kinds left out with examples, the companies that join, and the older rule's BUYs on the list before and after. Expected: `sound: true`; 70% to 98% of the listed tenth leaves; the pool falls by a third to two thirds; `storedLists.lists: 0` before the first list and `withoutThisRule: 0` always.

## Not verified
- No live count was read. How many stocks have an SEC code or revenue kept is not known here. If it is under half, no list is written and the note says so: read the counts before the first list is due.
- A few real companies are left out by mistake, for example Blackstone Mortgage Trust, which our daily list marks as a fund. They are counted under their kind.
- A company that keeps "Acquisition" in its name after its merger is left out.
- A lender of the BDC kind whose filing list was not read, and whose name does not say so, can still get in on its revenue.

## Changelog lines
- fix: The monthly list of likely laggards will hold companies only. Funds could have been on it, and many funds trail the market almost by nature. No list had been written yet.
