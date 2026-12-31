# wx1: Kalshi's weather bets name The Weather Company

31 December 2026. One register entry, `2026-12-31-wx1-weather-high-source-forward`, alone in its commit before the code. No outside host and no live page was asked for anything. No judge was run.

## 1. What is true

**The words.** In the stored listings of 30 December 2026 (105 daily high and low questions of 56 series, all three stored copies alike) every Kalshi question on a day's high or low says:

> If the maximum temperature recorded at New York City (CLINYC) for Dec 30, 2026, is between 42-43° fahrenheit according to The Weather Company, then the market resolves to Yes.

- US places carry the code of the National Weather Service's own daily climate report: CLIAUS, CLIMDW, CLIDEN, CLILAX, CLIMIA, CLINYC, CLIPHL for our seven. Foreign places carry an airport code and Celsius.
- Kalshi's rain and snow questions name no source in the stored sentence, only the place ("total precipitation at CLILAX in Los Angeles").
- The only Polymarket temperature questions in the stored copies are on Hong Kong and name the Hong Kong Observatory. So there are no words both exchanges use, and nothing of card13 reads Polymarket.

**Since when.** The oldest stored copy that names The Weather Company is of 13 December 2026. No rule text of a day between November 2025 and that day is kept here. The day of the change is not known.

**Tests whose answer comes from the Weather Service's report and not from Kalshi**

| Test | Judge day | What it means |
|---|---|---|
| `2026-12-02-weather-forward-nbm` | at 300 days counted, by 2027-03-31 | Its marks come from the climate report. It is protected: a day on which Kalshi settled another range is left out, and over 3% of such days voids it. Not protected: a day with no settlement in our store, or whose settled range was not in the list; that day counts by the report alone. |
| `2026-12-24-models2-weather-voices-station-shift-forward` | 2027-03-31 | Same rows, but its own words have **no** such protection. It compares two versions of one forecast against a reading, so it is right about the report and assumes the rest. |
| `2026-12-08-sig-01-weather-prob-vs-price`, `2026-12-08-sig-13-weather-intraday-observed`, `2026-12-08-s4-weather-observed-in-reference` | 2027-06-30 | Their labels are the climate report. No judge was ever written, and nothing marks them today. If one is written, sig-01 and sig-13 (set against Kalshi's price) would be marked by the wrong source. |

Proposed mend, for a round that owns those files; no older entry changes: a new entry, before 2027-03-31, that says for the first two tests how many of their counted days have a Kalshi settlement beside the report and on how many the two differ, and that a pass is told as "against the Weather Service's report" where that count is thin. For the three without a judge: their judge, if ever written, is a new entry that marks by the exchange's settlement.

**Harmless for the marks: graded by how Kalshi settled**

`bm-flags`, `picks-bets`, `weather-correction-cli`, `weak3 sharpened`, `weak4 observed today`, both rain-month tests, `models1 blend`, `models3 voices`, `bp4 settlement day`, `bp5 bulletin centre`, `src7 more stations`, `algo3`, `algo4 coverage`, `algo5` (two), `algo6 joint`, `algo9` (two), `bp13 after fees`, and card13's two. They all use past readings of the report as an input. If the two sources differed, their chances would be a little worse and their marks still right.
`2026-12-31-card13-weather-high-forward` will most likely hold no row and read "too few to tell" on 2028-01-08.

`2026-12-25-models4-weather-obs-trail-read` (read on 2027-01-20; in audit34's hands): it speaks of "the settled reading". The rows graded from Kalshi keep Kalshi's own number, so that is the number to use, and its note should say so. Nothing of it was touched here.

**Pages and texts that need a word (not changed in this round)**

| Where | Says | Could say |
|---|---|---|
| `components/weather-live-sources.tsx` (title text; copy in `site-map.ts`) | the daily climate report "(the settling document)" | "Kalshi's rules now name The Weather Company; we show the Weather Service's report and take the two to be the same" |
| the same file, under the list | "the climate report is what counts" | "the climate report is the official figure" |
| `outside/nws.ts` (a question's panel) | "This report is the document temperature questions are usually settled from." | "Kalshi's rules now name The Weather Company, which should give the same number." |
| `sources.ts` (two lines) | "the numbers contracts settle on" | "the official numbers" |
| `climate-days.ts` (a line under a card) | "the report (what contracts settle on) is used" | "the report is used" |

Harmless: `weather-today.tsx` and `weather-forward-record.tsx` call the report the official figure and say who decides that log; `weather-normals.tsx` names no source; comments in code.

## 2. The same reading or not?

**Not shown. It is assumed, and every new text says so.**

- For it: the place code in the rule is the report's own. And in five cities, on 2,493 of 2,494 city days from 19 May 2025 to 30 September 2026, the official reading fitted how Kalshi settled (`research/weather-cli-equivalence.json`). But that file does not hold the rules of those days, so it does not say which source they named.
- It cannot be checked now: all weather questions since December are held by open tests, and of October and November 2026 nothing is stored.
- First day for a check by anybody else: **1 January 2028**. Our own new record answers it on 8 January 2028.
- Allowed today: the Weather page already shows one share, because the entry of 2 December says so: "Days where the exchange paid out a different range from the Weather Service's report". It was not opened for this round. Near zero would speak for the same reading; over 3% voids that test.

## 3. What was built

- **The reader** (`src/lib/card13/wx.ts`) takes the new sentence only whole and letter for letter, with the right place and code, day and degrees, and only if label and ticker say the same. Anything else gives no chance. Each of the seven cities has its own test with its real stored rules, and refuses the rules of the other six, of lows, of Celsius and of places we do not follow.
- **The chance** is the frozen `wx-card-v1`; a test compares it figure by figure with the one under the older words.
- **The rows** go under the new entry as `wx-card-v1-twc`, in the same table. Older words would still go to the older entry. A city's day has one row, in one of the two. If one city's questions name both sources, it gets no chance.
- **The judge**: once, 8 January 2028, same bars as the older one, marked by how Kalshi settled. Besides, the official reading must fit the settled ranges on at least 97 of 100 city days, from at least 100 days; else no pass, and the verdict says that the two sources differ.
- **Cards** stay off. Their text now says who decides, by the rule of that bet.
- **The status** says for each city how many questions were read and refused, by the source named and by reason (`questions`). It now counts them also when a city has no chance for another reason.
- No migration, no new request, no new switch: the record's switch covers both.

## 4. Not verified

- The rule of a day in January. The stored ones say "Dec 30, 2026"; the reader expects "Jan 1, 2027". "Jan 01, 2027" would be refused, with the reason "the rule names another day".
- Real rules with "less than" were seen for Chicago, Los Angeles and Miami, with "greater than" for Denver. The other cities are expected to use the same words.
- A day under zero ("between -3--2°") was never seen; it is read if written so.
- That each question's rule is stored by 01:00 UTC. A rule is kept only for a bet traded in the last day.
- Whether the day of The Weather Company also runs on winter time in summer.
- Nobody but its writer has read the two new card sentences.

## Changelog lines

- fix: Kalshi's bets on a day's highest temperature now name The Weather Company as the one who decides. Our weather record can read those rules now. Before, it would have skipped every one of them.
- data: We take The Weather Company's number to be the same as the National Weather Service's. We have not proved that. We will check it on January 8, 2028.
