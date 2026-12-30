# Kalshi and Polymarket tabs, round 3: turned away less, and what a bet really costs

## Part a: Kalshi's refusals (kpm3-a, 2026-12-30)

**What the kept counts say.** About 7,500 to 8,300 requests a day go to Kalshi, and 2 to 7 are refused. Each refusal stops
every Kalshi read for 15 minutes. In the 24 hours to 09:30Z on 2026-12-30 there were 7.

| Minute (UTC) of the known ones | What was asking |
|---|---|
| 12-28 12:59:21, 12-29 11:03:22, 12-29 18:03:16, 12-30 04:35:29 | not kept |
| 12-30 08:33:28 | the grading of closed bets, its first request; a second process was reading Kalshi at the time |

By address, the 7: grading's market list 3, other market lists 2, the weather board's series list 2. Four of the five known
minutes are 3 to 6 minutes after a half hour starts, when grading, the live checks and page visits begin together.

**What they could not say.** The status code, and what the whole site had sent in the ten seconds before. Each server
process kept its own queue and its own count, so nobody could see two of them asking at once.

**What is not known.** Whether our pace is the cause. The busiest ten minutes average 0.4 requests a second, far under the
20 a second in Kalshi's published basic limit as the site holds it. The servers share their outgoing addresses with other
customers of the host, so a refusal can be about someone else's requests. The new record decides this.

**What changed.**

1. One line for the whole site. A request to Kalshi takes its turn from one database row: at least 0.4 seconds after the
   one before, whichever process asks. The half-hourly pair reads take their turn in it like the rest and give way as before.
2. A refusal met by one process stops the others at their next turn. Before, they found out only when a step loaded it.
3. A 403, 418, 451 or a bot challenge is recorded as a block, not as a matter of pace, and shows on the health page as a
   finding of its own. Nothing is retried around it.
4. Every refusal is kept with its time, status, address shape, caller, any words and wait time Kalshi gave, and the whole
   site's requests in the ten seconds before. It is on `/api/health?detail=1` under `refusals`.
5. Asking less. Grading asks about 100 closed markets a request, not 60: a full run of 300 takes 3 requests, not 5. The fee
   of a series nobody traded in the last day is read every four weeks, not every week.

The page never waits on a sleeping database for a turn: a process that has not used the database in the last minute keeps
its own pace, as before, and those requests are counted as `alone`.

**What a turn costs the database** (kpm3-a2). One statement and one row rewritten a request: about 7,500 rewrites a day at
today's requests. In an in-memory copy of the database each wrote about 1 KB of log, so 7 to 8 MB a day, and the row held
under 1 KB at its fullest. The row's changing columns are in no index. How long the statement takes on the live database
was not measured.

**Nobody waits long at a page** (kpm3-a2). A request made for an open page waits at most 2 seconds for its turn, plus at
most half a second for the row to answer. Before this, a page could wait 3 to 8 seconds. Past the limit the request is not
sent and the page shows what is stored. The cost: when one page asks for more than six things at once, the seventh and
later are not sent. The health page counts them as `skippedDay`, which was 0 on 2026-12-30.

**The half-hourly runs still fit** (kpm3-a2). The busiest ten minutes of the day averaged 0.403 requests a second, 242 in
all. At 0.4 seconds apart those take 97 of the 600 seconds. Worked out with all of them starting at one moment, and 0.3
seconds assumed for each answer: 29.5 seconds for the grading, against 50 for each of its three calls, and 97 for the
lists. This is arithmetic, not a timed run.

**One day of the new record will show** the status of each refusal and how many requests the whole site had sent in the ten
seconds before. If refusals keep coming with 12 or fewer in those ten seconds, our pace is not the cause and slowing down
more would not help. What would then be left is a choice for the owner: signed requests with the site's own Kalshi key.

| | Day before | Expected after |
|---|---|---|
| Refusals | 7 (2 to 7 on the stored days) | 0 to 3 if processes asking together is the cause; about the same if it is the shared address |
| Grading requests | 768 | about 460 to 500 |
| Fee reads | 503 | fewer once each idle series has been read; the size is not known |
| Requests added | | none |

Register: 2026-12-30-kpm3-one-line-at-kalshi, committed alone before the code.

Left as it is: the politics page walks six pages of Kalshi's event list by itself, about 470 requests a day that the main
list also makes. Reading it from the stored list would save them, but changes how fresh that page is.

## Part b: three more wordings that cover everyone else (kpm3-b, 2026-12-30)

A set of one Yes on every outcome must pay only when one outcome covers everyone not named. At 09:01Z on 2026-12-30, 5
stored Kalshi outcomes had such a label, 4 had stored rules, and the test refused all 4. Three do cover everyone else.

| Wording | Accepted when |
|---|---|
| any team outside the A, B and C wins | A, B and C are each in the set |
| an Independent or a team from any conference other than A, B, C and D wins | the same; without "an Independent" it is refused, since a team of no conference would win nothing |
| none of the officials named in this event is ... | every other outcome Kalshi lists for the question is in the set |

In all three, each of those outcomes must also be settled by the very same words: the same title, act and date, with
nothing added after. Otherwise a winner could fall between two outcomes, and every leg would lose. "If a model by Other is
the first" stays refused: that is a name.

- The real rules of the named outcomes were not read, so the tests use made-up ones. If Kalshi words them differently
  from the catch-all, the set stays refused, which is the safe side. `/api/jobs?mode=catch-all-rules` now judges each
  catch-all beside its stored neighbours and will show how many pass after the deploy.
- A question whose title is a race to a date is still never shown as a set, even with "none of the officials named".

Requests to an exchange added: none. The live check reads the list it already read. The diagnostic makes one query more.

## Part c: what a bet really costs (kpm3-c, 2026-12-30)

One function, `src/lib/real-cost.ts`: the price of a share with the exchange's own fee on it, for 100 shares or for as
many as stand at the best price when that is fewer. The words are the same everywhere: "47.8¢ with the fee, for the 12 on
offer". Where no size was read it says "size not known".

| Where | Before | Now |
|---|---|---|
| A board line | The cost above the middle price, and two break-even chances, for ONE share | The real cost of Yes and of No |
| An opened market | Fees for a few order sizes; the note gave 7¢ as the rate even on series that charge half | The real cost, the other exchange's too, and the series' own rate |
| Event card | The fee on 100 shares, whatever was on offer | The fee for what is on offer |
| Questions | No cost | The shown side's real cost, from the live quote where there is one |
| An opened question | Your own amount only | The same figure, then your own amount |
| Best bets, a single row | The fee on 100 shares | The fee for what is on offer; the row says so when that changes the figure |
| Best bets, a pair | Each leg on 100 shares | Both legs in the same number: the smaller of the two on offer |

**The fees, as the site holds them.** Kalshi: 7% (or the series' own rate, stored) of price × (1 − price), rounded up to
the cent once an order. That rounding is from Kalshi's schedule as noted in the code; it was not read again today.
Polymarket: the rate its listing gives, or 5%, the highest it lists, when it gives none (its fee page, read 2026-12-14).

**Depth.** The site stores the shares at the best price for Kalshi and none for Polymarket's list. No order book is stored
past the best price, so there is no average through depth on the lists. The function can walk a book, and does so in the
test, but no page uses that part yet. An opened market still shows what $25 and $100 pay through the book it just read.

Ten made-up bets, worked by hand and held by the test:

| # | Exchange | Price | On offer | Rate | Fee on the order | Cost of a share |
|---|---|---|---|---|---|---|
| 1 | Kalshi | 46¢ | 500 | 7% | 0.07 × 100 × 0.46 × 0.54 = $1.7388, up to $1.74 | 47.74¢ |
| 2 | Kalshi | 46¢ | 12 | 7% | $0.208656, up to $0.21 | 47.75¢ |
| 3 | Kalshi | 46¢ | 1 | 7% | $0.0174, up to $0.02 | 48.00¢ |
| 4 | Kalshi, an index series | 50¢ | 100 | 3.5% | $0.875, up to $0.88 | 50.88¢ |
| 5 | Kalshi, a series with no fee | 30¢ | 250 | 0 | 0 | 30.00¢ |
| 6 | Kalshi | 5¢ | not known | 7% | $0.3325, up to $0.34 | 5.34¢ |
| 7 | Kalshi | 5¢ | 3 | 7% | $0.009975, up to $0.01 | 5.33¢ |
| 8 | Polymarket | 40¢ | not known | 4% | $0.96 | 40.96¢ |
| 9 | Polymarket | 72¢ | not known | 0 | 0 | 72.00¢ |
| 10 | Polymarket | 20¢ | 40 | none given: 5% | $0.32 | 20.80¢ |

`src/lib/real-cost.test.ts` draws the board line and the Questions row, works out the card's and Best bets' figures from
the same quote, and fails when one differs.

Left as it is:

- Best bets is still ordered, and its daily record still written, on the fee for 100 shares. The test compares the
  record's rows before and after.
- "Gap after fees" between the exchanges, the verdicts and "Spread after fees" keep their registered sizes.
- The favourites list keeps its own two columns, for 100 shares and for one.

Requests to an exchange added: none. Queries added: none; one existing query returns three columns more.

## Part d: cheap Yes in Best bets (kpm3-d, 2026-12-30)

**What puts them there.** All 10 of the 37 single bets counted at 08:30Z on 2026-12-30 were "Outside view differs": 5 on
Kalshi, 5 on Polymarket (research/algo23/audit.md). The rule lists an outcome when outside sources that price the same
question differ from its price by more than their own spread, the cost to act and what the price's age can move. It does
not look at how cheap the side is.

**Is that rule's test open?** Yes: 2026-12-12-bestbets-outside-forward, judged once on 2027-06-30. No result was read.

**May the page's order put them last?** No, not by a builder. The entries say so in three places:

1. The record is "the top 20 rows of the 'Best bets right now' list exactly as shown", with each row's rank. Another order
   on the page would make the record describe a list nobody saw.
2. Even after a reason fails its test, "demoting or removing the rows is then the owner's decision, recorded as an
   amendment". Before it is judged there is less ground, not more.
3. "A changed rule is a NEW entry with a new start date."

The cheap-Yes test also asked something else: every actively traded bet at 2 to 20 cents, with no outside view behind it. It
lost clearly, and is a good reason to doubt these rows, but it did not test them. Each such row already carries that result.

**What the owner could decide.** An amendment from a named date: rows that lean to a Yes at 2 to 20 cents go after the
others of the same reason, on the page and in the record alike, with rows before and after that date reported apart.

No code changed for this part.

## Changelog lines

- fix: Kalshi turns the site away a few times a day, and each time its prices stop for 15 minutes. All parts of the site now ask Kalshi one at a time in one line, and a refusal to one part stops the others at once.
- data: Each time an exchange turns the site away, the health record now keeps the reason it gave and how much the site had asked just before, so the cause can be told.
- fix: The check for "buy every outcome for under a dollar" now knows three more ways Kalshi says an outcome covers everyone not named. It accepts one only when every group it names is in the set and settles on the same words.
- feature: Bets on Kalshi and Polymarket now show what a share really costs: the price with the exchange's fee, for the number of shares on offer. The board, event cards, Questions and Best bets all use the same figure, and say when the size is not known.
- fix: An opened Kalshi market now names that series' own fee rate. The note said 7¢ even where the series charges half of that.
