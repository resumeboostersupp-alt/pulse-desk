# bp14: college basketball winners

**Not built.** The publisher of the ratings file does not allow automated reading of it. No register entry, model, switch
or site code was added. This note holds the terms check, one replacement source to decide on, and the count of quotes
before tip-off, which bp13 left open.

## 1. Terms: no

`barttorvik.com/robots.txt`, read once on 2026-12-28, disallows `/*.json` for every reader, along with the results and
matchup pages, and asks for 10 seconds between requests. The ratings file is `<season>_super_sked.json`, so it is
covered. A web search found no terms page of the site's own that says otherwise. Nothing else on that host was opened.

**This also applies to the live site, today.** Two places ask for that file:

- `src/lib/outside/college-hoops.ts`, the "T-Rank" context line on college game questions (at most once an hour per server).
- `src/lib/connections.ts`, id `barttorvik`, the connection check.

The repo held no note of a terms check on this source. It was not changed here, because stopping a live reader was not in
the brief. The usual way to stop it is one row in `src/lib/ingest/refused-hosts.ts`:
`{ host: "barttorvik.com", scope: "everywhere", gate: true, since: "2026-12-28", why: "its robots.txt disallows /*.json, the file this site read" }`.
The effect would be that college game questions lose the T-Rank line. That row has not been tested.

## 2. Proposed instead: CollegeBasketballData.com

| Question | Answer | Where it comes from |
|---|---|---|
| May a program read it? | Yes: a documented API, scheduled reads are named as acceptable, robots.txt allows everything | its terms (effective 2026-08-12), robots.txt |
| Commercial use, own models? | Both allowed; storing answers privately is allowed; republishing the raw data is not | its terms |
| Cost | Free: 1,000 calls a month, **one pool shared with CollegeFootballData** | its tiers page |
| Key | Same operator as CollegeFootballData, and its tiers page says every key covers both sports. The site already holds a football key | its tiers page; not tried |
| Tip-off time, neutral floor, home side, final score | Yes, `/games`, up to 3,000 games a call, no paid tier stated | its API reference |
| Rating with no price in it | Elo (`/ratings/elo`) and SRS (`/ratings/srs`), no paid tier stated | its API reference |
| Opponent-adjusted efficiency (closest to T-Rank) | $1 a month tier | its tiers page |
| Rating as it stood on a past date | Daily snapshots need the $5 tier. `/games` also lists each team's Elo at the start of the game | its API reference |

Expected use: about 4 calls a day (one ratings read, two of the schedule, one of results), so about 120 a month beside the
football readers' roughly 180. Both sit far under 1,000. The API also serves betting lines; they must never be an input.

**What must be checked before any register entry**, each with a single call from the deployed server:

1. The saved key is accepted by `api.collegebasketballdata.com`.
2. `/ratings/elo` for this season answers on the free tier, and how often it moves.
3. The Elo at the start of a game is filled in for games not yet played, and is not rewritten later. Until that is shown,
   score nothing on past games.

The terms are clear; whether Elo is a good enough rating is not known. Elo uses results only, so it is probably weaker than
T-Rank. The fair test stays the one in the brief: our chance against the price after fees, and against the plain
rating's own chance.

## 3. Do games carry a quote before tip-off? Yes

Counted from stored rows at 10:03Z on 12-28 (`research/bp14/quotes_before_tip.mjs`, the read-only export, 3 pages a run,
counts and spreads only). It reads whether a game has a result, never who won. No forecast was compared with anything, so
no register entry was made. Usable is the frozen flag rule's own test: a real bid and ask, 10 cents apart or less.

| Settled men's games on Kalshi, played 11-30 to 12-23 | Games | Share |
|---|---|---|
| All | 837 | 100% |
| Daily quote stored on the game's own UTC day, usable (time of day not stored) | 803 | 96% |
| Quote certainly stored before tip-off, usable | 570 | 68% |
| Same, evening games only (tip-off after midnight UTC) | 447 of 463 | 97% |

- The usual gap between bid and ask is 1 cent; 9 in 10 are 2 cents or less.
- Every stored daily quote was usable. The daily record only takes markets that traded that day and have both sides, so
  this says nothing about the games it left out.
- Tip-off is inferred as Kalshi's listed close less 48 hours. That lands on the day in the game's own code for 874 of 874
  games. The hour was not checked against a schedule.
- **Not shown:** a quote within 30 minutes of a fixed checkpoint. Timed reads are kept 30 hours and no game fell inside
  them (holiday pause). Of 45 games still to come, 30 had a timed read and 26 of those were usable.

**Judged games by April.** 549 games played from 12-07 to 12-23 settled, 32 a day. From 01-05 to 04-04 that is about 2,900:

| If a usable quote is caught for | Judged games | A GOOD chance passes against the price | A GOOD chance passes after fees |
|---|---|---|---|
| 96% | about 2,750 | 72% | 57% |
| 68% | about 1,950 | 57% | 44% |

GOOD and the bar (2 standard errors) are bp13's. The after-fees column assumes every game is bet; if the rule flags 40%
of games, about 1,100 bets remain and it passes 27% of the time. These are ceilings: games of one day are treated as
independent, which was not measured. bp13's pace of 698 since 12-07 counted by the day a result was stored, not the day
played, so it ran a little high.

## Not done, and why

- **Names (item 2):** needs the rating publisher's own team list, so it waits for the source. The 837 held games are enough
  for the 300-game check.
- **The chance and its writer (items 3 and 4):** no permitted rating to build on.

## After-deploy checks

None: only this note and a counting script were added. If the refused-host row is taken, college game questions should show no
T-Rank line and the connection check should list the source as not asked.

## Not verified

- Everything in section 2 comes from the publisher's own pages. No call was made to its API and no key was used.
- That nothing outside the robots file permits the T-Rank read, for example an agreement we hold no note of.

## Next rounds

1. The three one-call checks above; then names, register, and a shadow with its switch off. Each week costs about 220 games.
2. Rerun the count once games resume, for the timed quotes.

## Owner questions

1. Stop reading T-Rank now? Recommended: its robots file disallows it.
2. Use CollegeBasketballData.com on the free tier with the key already held?

## Changelog lines

None for this round: nothing on the site changed. Only if the T-Rank reader is stopped:

- data: College basketball questions no longer show T-Rank's win chance, because its publisher asks programs not to read that file.
