# earn2: new filings the same day (2026-12-30)

Rounds 2 and 7 of the earnings program. sec.gov was not asked for this round: every test uses made-up answers. The new
reader is built and **off**. No price or return was read, no registered test was run, no verdict or bar changed.

## In short

- With the switch on, a new 8-K, 10-Q, 10-K, 6-K or 20-F should be listed on the site within about an hour of reaching
  the SEC. This is the design, not a measurement: nothing has run against the SEC yet.
- A new yearly or quarterly report is read next to last year's paper, so "what changed" is there from the start.
- The health page measures the delay and names missing papers, and opens an issue when either goes wrong.
- **Found on the way: every filing time the site keeps is four to five hours late.** The pages now show the right time.
  The stored column is unchanged, because tests written down earlier read it. That needs a decision (section 1).

## 1. The clock

The SEC's per-company list gives times such as `2026-12-29T21:05:12.000Z`. The site reads those digits as New York time.
They are UTC. In our own export of about 165,000 papers from 2018 on, the stored hours run from 10:00 to 02:59 in summer
and 11:00 to 02:59 in winter, with none from 04:00 to 09:59. The SEC takes papers in from 06:00 to 22:00 New York time, so
the stored times are 4 hours late in summer and 5 in winter. Public bug reports by other users of the same list say the same.

- **A stored time is never early**, so no test saw a paper before it was public.
- It can be a session late: a paper from before the open or late morning may be given the next day's open, and a results
  reaction may be measured on the wrong day.
- Read from the stored column: `sec_filings.accepted_at`, `filing_queue`, `filing_features.known_at` and `entry_session`,
  `filing_events`, `filing_reactions` (J1: its rows were made; corrected in round 4, this line said the test had been run, and no record shows that), `small_deals`, and the studies and screens that use them.
- Changed here: only what is shown (search, stock page) and the new measure of lateness, through
  `src/lib/filings/clock.ts`. An alarm counts papers whose time falls when the SEC is closed, in case its clock changes.
- Not changed: the column and every test that reads it. Correcting it means deciding, test by test, whether a frozen
  record keeps its old reading. That is a round of its own.

## 2. How a new filing is noticed

| Step | What is asked | When | Requests |
|---|---|---|---|
| The SEC's feed of the newest tagged papers | one file | once a half hour, weekdays 06:00 to 22:30 New York | about 33 a weekday |
| The day's full index | the folder, then the day's file | after 22:00 New York | 2 to 6 a weekday |
| The list of each company that filed | one a company | as soon as a paper is noticed | one a company a day, more if it files again later |
| A results release | its index page and the release | at once | 2 |
| A 10-K or 10-Q | the paper and last year's | at once | 2 |
| Its figures | one a company | after the new papers | 1 a report |

The feed can overflow on a busy afternoon, and most 6-Ks carry no tagged data, so those come with the evening's index.
That index names every paper, so it is also the check for gaps. The SEC's "latest filings" page is not used: it sits under
a folder that its robots file is reported to bar.

A missing file on that server answers 403, which our helper treats as a refusal and stops all SEC reading for a day. So a
day's index is asked for only when its folder names it, and a new quarter's folder only when the folder above names it. If
the feed's own address is refused, it is not asked again until the switch is set again; the evening index carries on.

**Order.** The job asks for new papers first, until none waits. Figures follow, then the back years. Everything is still
one request at a time, 500 ms apart, under one lease, in the same two ten-minute windows an hour. The refusal pause is
as it was.

**A company whose back years are unread** has its new reports and releases read ahead of turn. No "new since the last
paper" warning is made then, because that needs the papers in order: the paper is read once more in its turn.

## 3. Requests a day

| | Before | After |
|---|---|---|
| Weekly round of company lists | about 785 | about 785 or fewer: a list just read is not due for a week |
| Feed and index | 0 | about 35 to 40 on a weekday |
| Lists of companies that filed | 0 | my guess is 350 to 450 on an ordinary weekday; the dry route counts it |
| New papers (2025: 15,203 reports, 9,075 releases) | about 135 a weekday, up to a week late | about 195: last year's paper adds one a report |
| Figures of companies with a new report | about 60 | about 60 |
| Back years | what is left of the pace, up to about 17,000 | the same, after the new papers, until the room is short |

- **The busiest day so far** (2026-11-05: 586 reports, 360 releases) needs about 1,900 requests for papers and up to
  about 1,500 for lists. At roughly 450 to 700 a window that is five to eight windows, or three to four hours.
- The one-time read of filings from before 2019 (about 6,000 requests, about a day) and the small-deals reader keep their
  own pace. The readers together stay under the SEC's limit of 10 a second: at most 2, 4 and 4 a second.
- The back years still wait for about 90,000 papers, about 130,000 requests.

## 4. Lateness and gaps

- **Measured:** hours from the SEC taking a paper in to its row here, and to its text being read. Median and slowest, over
  the last seven days or since the switch went on. Papers of companies that joined the site later are left out.
- **Red, which opens an issue:** a paper the SEC named over a day ago is missing; the median passes 12 hours (from 20
  papers on); the reader has not run for 6 hours; the index has not been read for 3 weekdays; 50 papers wait over a day
  to be read; the room is full; the clock is read wrong.
- **Amber:** the median passes 3 hours, the slowest 80 hours, a few papers wait, or the feed is refused or unreadable.
- **The search** gives the measured hours from 20 papers on. Until then it keeps the old "about once a week".

## 5. Room

Measured at 12:31 UTC on 2026-12-30: the reader's tables hold about 323 MB of 400. The limit is unchanged.

- **The last 60 MB are now for new papers only.** Before, only the years before 2018 kept out of it. Now all back years
  stop at 340 MB. This holds with the new switch off as well.
- **Where the back years stop.** 635 papers took 1.5 MB in the half hour or so I could compare, about 2.3 kB each. The 17 MB left hold about 7,800
  more, under a day of reading. About 86,000 papers from 2018 on wait, so **2018 on cannot finish under 400 MB.** It could
  not before either: with no reserve it would have stopped about 35,000 papers in.
- **How long 60 MB last.** A year brings about 25,000 papers. At 2.3 kB each that is a year. New reports keep more changed
  sentences than back ones, up to 8 kB each by my estimate, which would make it 5 months. So: 5 to 12 months.
  `/api/jobs?filings=new-dry` works it out from the live store.
- So the registered tests that need all of 2018 on wait for the owner's answer on the limit.

## 6. What a visitor sees

- **Search filings:** today's papers first under "Today", with their New York time, then "Earlier".
- **A stock's filings panel:** its four newest papers of the last 90 days, with time and link, and whether each is read yet.
- Nothing is called good news and nothing is a BUY.

## 7. sig-10

Still void by its own rule, and still not written in the ledger. Its state is repeated in 17 files, among them the
strategy maps of sig21, sig24 and src22, algo20's state and buytest's list of open tests. A builder is changing the
strategy work now, so this is not a small patch. It should go in when that round is merged.

## 8. Left out on purpose

- The SEC's "latest filings" page: reported to be barred to robots.
- Looking at the feed more than once a half hour: the database is awake only then.
- Changed sentences for older reports that were read without last year's paper: two requests each and room we do not have.
- Dropping the weekly round of lists: it is the safety net if both the feed and the index fail.

## 9. Not verified

- The feed's shape and address, and the folder listings above a quarter's: from public descriptions, not a live answer.
  A feed that cannot be read turns amber, and the evening index still brings every paper.
- The real delay, the requests of an ordinary day and the size of a new report: known after the first days switched on.
- The new queries on the live store's size.

## Changelog lines

- fix: Filing times on the site were four to five hours late, because we read the SEC's clock as New York time. The filings search and each stock's filings panel now show the right time.
- feature: The filings search now puts today's papers first, under their own heading with the New York time. Each stock's filings panel opens with its newest papers and links to them.
- data: The Data health page can now measure how many hours a new filing takes to reach the site, and name any the SEC listed that we miss. Until the faster reader is switched on and measured, the search still says about a week.

## For the owner

When a company files its results or a report, the site should soon have it within about an hour instead of up to a week,
with what changed since last year already picked out. It is built but switched off, because it asks the SEC for more. We
also found that filing times on the site were four to five hours late. The pages now show the right time, but some older
tests used the late one and we need to decide how to correct them. Storage is the limit now: the older papers stop in
about a day unless it is raised. Nothing here is a reason to buy.
