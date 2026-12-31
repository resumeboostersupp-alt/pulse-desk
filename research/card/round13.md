# card13: weather practice cards from a new version of our own chance

31 December 2026. Three register entries: one read on past days, two that run forward. All switches are off. Nobody read how a contract of a running weather test ended.
No outside host was asked for anything: the past days were already held.

## 1. How long a test takes, worked out first on made-up bets

Share of made-up runs that pass (t at least 2.5 by day, both halves above zero), by the true gain a share after the fee.

| Cards, prices | A day | By 8 January 2028: 2c, 4c, 6c | By end of 2028: 2c, 4c, 6c |
|---|---|---|---|
| 21 to 80 cents | 1 | 3, 17, 45% | 8, 40, 83% |
| 21 to 80 cents | 3 | 13, 56, 91% | 28, 91, 100% |
| 21 to 80 cents | 6 | 26, 88, 100% | 54, 100, 100% |
| Long shots, up to 20 cents | 1.4 | 9, 59 (at 4.6c), 86% | 23, 95 (at 4.6c), 100% |

- Highs only. For lows no past prices are held, so no money test is possible now. Rain by day or month cannot answer before the end of 2028.
- Weather contracts are held back by an older rule until 31 December 2027, so the first honest day for an answer is **8 January 2028**.

## 2. The chance, on 238 days kept aside, read once

Seven cities, 1,666 city days, 9,912 ranges, 1 April to 24 November 2025. Mean miss of the high: 1.61 degrees; 1.70 with the plain 21-day mend; 2.42 with none.
The chance is honest by the bar set before (worst tenth 3.7 points), though the high tenths hold few rows and are too sure.

| Cards | Number | A share after the fee | t (bar 2.25) | First half, second half | Verdict |
|---|---|---|---|---|---|
| Above 20 cents | 840 | +0.5c | 0.30 | -3.5c, +3.9c | did not pass: this kind does not open |
| 2 to 20 cents | 337 on 181 days | +4.6c | 2.37 | +0.4c, +10.0c | passed, just |

**Why the pass is weak.**
- It is just over its bar, and all of it is in the second half. It does not survive the correction over the whole register.
- Our own number was twice too high for these picks: it said 34 in 100, 16 came true. The gain is not proof that our number is right.
- Two inputs were chosen on later days. No order book is held for those days, so a price may not have been there for the size.
- The expectation written before was a loss. Both parts came out better than that.
- Looked at afterwards, in no bar: up to 10 cents 187 cards made +1.5c; 10 to 20 cents 150 cards made +8.6c. Austin, Chicago, Miami and Philadelphia were ahead; Denver and Los Angeles behind.

## 3. What was built

- `src/lib/card13`: the chance (`wx.ts`), the live reading of kept inputs (`live.server.ts`), the cards, their words, the judges. Migration 0411 adds one table, `weather_chances`.
- **Is a new version honest?** It has its own id, its own table and its own record from its own first day. It reads the inputs the running tests keep and writes none of them. Their rows, words and judges are unchanged; a test compares them before and after a run.
- **Forward record** `2026-12-31-card13-weather-high-forward`: one row a city, written once between 01:00 and 05:00 UTC the evening before. Judged once, 8 January 2028. Expected: passes, 50%.
- **Cards** `2026-12-31-card13-weather-cards-forward`: a city's best pick, and only if it costs 20 cents or less; at most one a city and day, ten rows a day; pay at most one cent above the price seen; none beside a BUY. Judged once, 8 January 2028, from 100 cards on 60 days. Expected: **does not pass, 75%**; too few, 15%; passes, 10%.
- No card when the station, day or degrees in the exchange's stored rule are not sure, when a forecast is over 3 hours old, or misses are over 12 hours old.
- Real money $0. At most $1 of the made-up $100 a card.
- The strategy map now shows "passed after costs on past data" for our own forecast in Weather, with the doubts beside it; the strategy table calls it fragile.

## 4. Words

Two readers, then two others (AI readers, not people; words only, no code, no key; ten questions, `research/card13/questions.txt`).

| Before | Now | Why |
|---|---|---|
| more than 4 degrees off, leave this one | under 40 or over 49, skip this bet | off from what? Both measured from the forecast, not from the pick |
| They cost 11¢ each and paid back 16¢ | 16 in 100 came true. Those few paid a little more than all of them cost | "a winner and a loser at once" |
| For most of them: | The most common reason for no card: | it was not true |

With the first two, question 4 was wrong. With the other two all ten were right. After that two half-sentences changed once more ("which is fine", "Those few paid"); **no new reader has read those.**
Still named, and shared with all cards: "Pick YES on Kalshi" beside "buy nothing"; the size of the fee; how many shares the made-up amount is; the year 2028 with no year beside today's date.

## 5. In what order to turn it on

1. Run migration 0411.
2. `mode=weather-card-make&dry=1` (writes nothing). Look at each city's `why`, and at `ruleSays` where a rule names a place we do not know.
3. `mode=weather-card-status`: counts only.
4. `mode=weather-card-on&what=record`. A day later the health row `own-weather-chance` must be green.
5. `mode=weather-card-on&what=cards`; it also needs the main switch of the cards. Off: `mode=weather-card-off&what=record` or `cards`.

## 6. Not verified

- The exact place names in the exchange's live rules for Austin, Denver, Los Angeles, Miami and Philadelphia. A name we do not know gives no chance and shows in step 2.
- That the kept inputs for New York, Denver and Philadelphia are fresh; they need the switch for more stations.
- Live inputs differ a little from the past ones: newest run up to 3 hours old, misses up to 12 hours old, the station's whole day. Written in the entry.
- How many long shots a live evening gives, and whether the price seen can be had.
- Nobody has seen the live site with these cards; the pictures are of made-up rows.

## 7. Changelog lines

- model: We tried a new weather forecast of our own on 238 past days in seven cities. Picks above 20 cents made nothing. Cheap picks made a little, but it may have been luck. We will know more on January 8, 2028.
- feature: Weather can now have practice cards, for the evening before only. Real money stays at $0. (Only once the cards are on.)
- data: Our new weather chance is written down each evening for up to seven cities, before the day. (Only once the record is on.)
