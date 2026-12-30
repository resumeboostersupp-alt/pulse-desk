# strat4: energy prices by contract (a brief, amended by what strat3 taught)

Nothing here is registered. It is a plan, and a data round: no strategy is asked in it.

## Before anything: may the record be read?

- The public daily record of the first few contracts that we know of belongs to the US Energy Information Administration (EIA). **The owner has paused the EIA** (research/src22/ranked.md). Nobody asks it, from any machine, until the owner lifts the pause.
- We have not opened the record. The builder of strat3 believes, from memory only, that the EIA stopped adding to it in 2024. Check this first; old years are enough for a history test.
- The prices were the exchange's. Read what the page says about keeping and showing them, and the robots file, before the first file. Stop at the first refusal.
- If the pause stays: skip to strat5 (gold and silver through funds that hold the metal), which needs nothing new. The site can meanwhile keep each contract's own close from now on; that helps in a year, not today.

## What strat3 taught

1. **Ask first which moment a price belongs to.** Yahoo's daily "close" of a currency pair has mostly been the price at the START of its day since about 2010: the same as its own open in 60 to 89 of 100 days, and in step with the Fed's noon rate of the day before. No earlier round had noticed. For every new price record: compare it, day by day, with a second one, on the same day, one earlier and one later, and by period, because this changed in 2010.
2. **Compare with the thing itself, not only with its price.** The currency line followed its fund at 0.99 by month and still missed by 0.6 points a year on the part that mattered. For energy that part is the change of contract. So check it alone: a fund's yearly gain less the gain of the nearest price, against what the contracts say the changes cost.
3. **A failed bar ends the round.** Set the bars wide enough for faults you can name beforehand (hours apart, fees not known), and write that reckoning beside each bar. strat3 set the yen's bar without working out what a seven-hour difference does to it.
4. **"Known seven days later" is not always safe.** The weekly positions came out weeks late in the shutdowns of 2013, 2018 to 2019 and 2025, and after an outage in early 2023. `knownFrom` in src/lib/src22/positions.ts now holds this. Weekly oil and gas stock figures may have such weeks too: look up each release, do not assume the weekday.
5. The second program, written by another writer from the rules page alone, agreed on every day at the first try. Keep doing it, and settle the open readings on the page.

## What to build, if the record may be read

1. Store the first four contracts of oil, heating oil, gasoline and gas, as far back as they go. Count rows, holes and repeated days before any gain.
2. One line per product: hold the first contract, change to the second on one fixed day of the month, costs 0.1% for each change on top of the bench's 0.1%. The bench already takes contracts (`front`, `contracts`).
3. Check it by month and by year against the funds that did the same: UNG throughout, USO to the spring of 2020. Bars set beforehand, and the part of the changes alone (point 2 above).
4. Two programs. Then stop. The questions belong to a round of their own.

## Questions that could follow, at most three

- Own a product only in months where later delivery is cheaper, against holding it always and cash.
- The trend over a year, on real contracts, only on years no trend entry here has used.
- Winter gas or summer gasoline: about 30 to 40 seasons, so probably too few. Count the power first; drop it if it cannot see 4 points a year.

Already used: the older entries on oil, gas and metals from joined charts and funds (research/strat1/map.md, "Energy").
