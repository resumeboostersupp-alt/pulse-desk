# Props role-news timing: how far our chance lags official news against the price (bp7 item 2, owner lever 3)

Script: `research/bp7/news_timing.py` (offline; definitions fixed in its docstring before the first run). Input: the
12-26 22:30Z export of the estimates table (100,536 rows, read inside a window by algo1; no new database read for
this note). The script reads write times, stored prices and our stored chances only: no graded_at, hit or outcome, so
no forward test's outcome is joined to anything.

## What was measured, and what it says

| Reading | Figure | What it means |
|---|---|---|
| Props rows the scores use (first crowd row per contract) | median 70.8 h before kickoff, 10th percentile 26.6 h; 4 of 858 written after inactives | The scored Props comparison is made about three days before the game. Game-day news (inactives at kickoff minus 90 minutes) cannot be what loses it. |
| Day-to-day: consecutive daily crowd rows of the same contract | 6,045 pairs; the price moved 5c or more on 263; ours moved 2c or more the same way on 1 | When news moves the price between two daily writes, our own chance does not follow: it reads only the season record, not the report. The lag is not hours, it is "never". |
| The kept sportsbook pairs (props-book, 27,527 reads of 842 rungs, every 30 min until 2 h before kickoff) | 24,760 steps of 45 min or less: 0 moved 8c, 13 moved 4c; 6-hour drift of 8c or more in 13 of 17,438 windows | On a paired near-even rung, Kalshi barely moves within a day. News shows up as the line moving to another rung (the pair ends), so this series cannot time a news move; that is why a forward record at news time is needed (below). |
| Book alone moved 4c (Kalshi under 4c) on the same read | 30 times; Kalshi did not follow at the next read 23 of 23 | No sign that Kalshi lags the sportsbook on these rungs. |
| Age of the stored injury report copy at each Props write | median 5.0 h, 90th percentile 5.0 h, max 6.5 h; read at about 19Z (346 rows), 01Z, 08Z, 14Z | The core loader re-reads every ~6 hours; nflverse rewrites the file once a day near 07:00Z, so a club report posted Wednesday to Friday afternoon (about 20:00-23:00Z) reaches the stored copy 9 to 18 hours later. |
| Our rows written after inactives and before kickoff | crowd 203 (new contracts or a new UTC day; none are scored first rows); props-inj-late2 0 of 142 (all at 90-125 min before the first kickoff, before inactives) | Before this round no stored row of ours existed right after inactives. |

## The 12-26 case: Chase Brown and Samaje Perine (CIN at IND, kickoff 21:30Z)

- The stored report (pre-kickoff read 19:25:20Z, two hours before kickoff) had Chase Brown **Questionable** (ankle);
  inactives were posted about 20:00Z. Kalshi listed no Chase Brown contract for this game at any read: the price
  treated him as out from its first listing.
- Perine's prices against ours (ours unchanged by any news):
  - 25+ rushing yards: 0.45 (12-25 07:08), 0.475 (12-25 22:38), 0.495 (12-26 00:38), 0.515 (12-26 05:38 to 13:38),
    0.51 at the last paired read (14:08); ours 0.344 on both daily rows; the sportsbook 0.489, then 0.50.
  - Rows first written after inactives (12-26 20:08-20:38): 50+ rushing 0.44 against ours 0.162; 60+ rushing 0.49
    against 0.144; 4+ receptions 0.46 against 0.152.
- props-role-v1 (bp2) on those rows: share handed from listed-out teammates 0 (it counts only Out or Doubtful), and
  "recent below season share" moved Perine DOWN (0.152 / 0.102 / 0.059). The NFL injury desk's own case (inj-v1)
  named Perine the gainer (carry share 0.27 to 0.54, "depth chart only") at 19:38Z, but no chance reads it.

So the weakness is two-fold and both parts are new readings:
1. **Questionable is treated as playing.** The price prices the chance a Questionable starter sits; every version of
   ours (ours, inj v1/v2, role v1) treats Questionable as fully active.
2. **Inactives are never read.** The site has no inactives source on an allowed host (ESPN refuses the site;
   nflverse has no game-day inactives; Sleeper's players file is asked at most once a day).

## What this round built (store only; no shown chance changed)

- Every Props crowd row now says which official post it may predate (`newsAt`, `newsKind`, `oursNewsStale`,
  `reportNewsStale`, `newsWhy`, version props-news-v1): ours is flagged after inactives (it never knows them), the
  report-reading versions also when their copy predates the newest injuries-file rewrite.
- A store-only kind `props-news` keeps the same Props row once right after inactives (the first crowd run 85 to 10
  minutes before kickoff) and once a UTC day after a newer report copy for games within 48 hours, with ours, the
  injury and role versions and the price at that write. It is a record (call-scorecard RECORD_ONLY_KINDS), never
  graded: it gives the first forward reading of how far the price moves across inactives while ours stays put
  (`/api/jobs?mode=bp7-check`, field `across`), which the stored series above cannot give.
- The Props page marks each projection shown after inactives ("inactives not read", with the reason on hover).

## What was not done, and why

- No chance-changing version was registered. A Questionable-aware role version needs the rate at which Questionable
  players sit, measured on stored history (nflverse injuries against the season record's who-played) on held-out
  weeks before any forward entry: that is the first item of the next round. And every Props forward entry is judged
  only after the props gate decides (after the Super Bowl), so registering it next round costs no judged time.
- No new host: an inactives source on an allowed host does not exist; a new one (for example the league's own
  game-day inactives page) would need the source rules (docs, terms, robots once, pacer, dry route) and is an owner
  question.
