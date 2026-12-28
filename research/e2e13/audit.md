# e2e13: data end to end, round 13 of 50 (2026-12-27/28). Focus G4.

Built on refs/remotes/origin/main dd787fdc. Not advice: no orders, no sizing. No registration this round.

## New since e2e12

- The coin basis fix (1f0d6b98) went live about 22:10Z 12-27 and the board still read 18 of 18 "since 00:00 UTC" at 23:31Z.
- buys2 went live 23:17Z: company filing lists are read again weekly for the first time.
- Nothing new to read yet for the 12-28 session (item 2).

## Item 1: why the Kraken coins still said "since 00:00 UTC"

**Cause: the answer is worked out before the merge that would correct it, and most answers come from a server that has
just started.** The 12-27 fix corrected the copy kept and stored *after* the answer. The fast lane's own answer went out
first, from a memory with no price a day back, and the edge then shared it. That note said so ("the first answer of a server
that has just started can still say since 00:00 UTC"); what it missed is that this is the usual case, not the rare one.

| UTC | Read | Result |
|---|---|---|
| 12-27 23:35:33 | `step=coin-basis` | stored board copy read 23:34:54: 18 of 18 over 24 hours, 18 agree; samples stored 23:34:00 |
| 23:35:33 | board=crypto, edge MISS | 18 over 24 hours |
| 23:37:34, 23:38:51 | board=crypto, MISS, same window, same build | 18 since 00:00 UTC, twice |
| 23:40:08, 23:41:25 | board=crypto, MISS, outside the window | 18 since 00:00 UTC, twice |
| 12-28 00:00:06 / 00:00:11 | crypto, then all | since 00:00 / over 24 hours |
| 00:01:37 / 00:01:42 | crypto, then all | over 24 hours / since 00:00 |
| 00:03:01 / 00:03:07 | crypto, then all | over 24 hours / since 00:00 |
| 00:04 | `step=coin-basis` | the stored copy of `all` read **00:03:11**, seconds after that last answer: 18 over 24 hours, 18 agree |

The last two rows are the proof: an answer went out "since 00:00 UTC" and the stored copy written seconds later was right.

The brief's candidates:

| Candidate | Verdict |
|---|---|
| The sample from 24 h before is not in kv, or under other ids | No: 18 of 18 agree, same ids |
| settle() does not run when boardKvWriteDue says no | True but not the cause: the merge is started by quoteWide either way. It did leave the server's kept copy uncorrected for up to a minute; fixed |
| The edge or kv serves an older answer | No: every wrong answer was a MISS with the current minute's time. The edge does share a wrong answer for up to 60 s |
| A new server starts with empty memory | **Yes**, and outside the window it never merged at all |

Which server gave which answer cannot be seen from outside; that wrong answers came from new servers is read from the code and
from two addresses disagreeing within five seconds, not observed inside a server. Two faults that would look the same were found
in the code and fixed, neither seen live: a failed merge was not tried again for ten minutes, and a merge frozen with its server
blocked every later one on that server.

### Fix

1. The board asks for the day-back prices when its outside reads **begin**, not after they end, and uses them if they are in.
   Live answers took 1.4 to 3.3 s end to end, against one small stored row. It never waits: with both sources slow the test's
   answer still leaves at once, marked "since 00:00 UTC".
2. Outside the window the database stays asleep. `/api/quotes?coinbases=1` gives the samples and the edge keeps them for
   12 hours; a new server reads that copy. Samples are facts (a time and a price) and one copy holds 26 hours of them, so a
   12-hour-old copy still reaches a day back. Only an answer that reaches a day back is kept; otherwise 503, not kept.
3. The collector's nudge (/api/tick) asks that address once in each window, so a deploy, which starts with an empty edge, has
   it filled by the next window's nudge.
4. A board copy kept in memory is corrected when it is served, once the samples arrive.

Tests: `src/lib/e2e13/coin-first-answer.test.ts`, the whole path as the route calls it. On main's code 5 of its first 7 fail,
the first being "a new server's FIRST answer is over 24 hours".

### After-deploy read

Inside a window: `/api/quotes?coinbases=1` is 200, and asked again `x-vercel-cache: HIT`. Then `/api/quotes?board=crypto` and
`?board=all`, five seconds apart, three times 70 s apart: expect 18 of 18 rolling-24h in at least 5 of 6. The same six reads
**outside** the window, after one window has passed: the same. If coinbases is 200 but never HIT, the edge is not keeping it.
If it HITs and the board is still utc-day, the server cannot read its own address.

## Item 2: reads that are due later (nothing read today)

| When | Read | Expect |
|---|---|---|
| 12-29 after about 05:00Z, in a window | `/api/collect?only=audit1&family=sig12&step=trust-band&day=2026-12-28&keep=400` | verdict BUYs marked 10 to 40; each record `slot` 2026-12-28, `writtenUnderRule` true, `holdsMarked` []; `unnamedFlatKept` 3 to 20 |
| same | `/api/collect?only=audit1&family=e2e6&step=write-counts&day=2026-12-28` | `addsUp` true for both; `otherSession` 0; `trustBand` 1 to 6 (Opportunities), 10 to 40 (Best buys) |
| 12-29, then 2027-01-04 | `/api/jobs?filings=status` | the weekly re-read: periodic documents (done + due + skip) above the 120,653 of 12-27 23:30Z, `facts_ok` at or above 4,319. Lists were first read about 12-21, so re-reads start about 12-28. If the total has not moved by 01-04, the re-read is not working |

If `slot` is still 12-24, the session is not written yet: read again later, nothing is missed.

## Item 3: every kept copy that can outlive its fix

`node --experimental-strip-types scripts/kept-copies.mjs` (`--kv`, `--all`) lists them from the source. After this round:

| Place | Sites | Build stamp | Rule stamp | Can it outlive a fix? |
|---|---|---|---|---|
| Server memory | 175 | 0 | 2 | No: a deploy starts new servers. It can hold an old kv copy it was filled from |
| Edge | 3 answers, all /api/quotes | 0 | 0 | No, by the host's documented rule that a deployment has its own cache (not tested here) |
| Browser | 49 | 0 | 0 | Mostly the reader's own settings; answers with max-age go in minutes |
| kv | 322 | 2 | 9 | **Yes**, until its writer next runs |

It reads lines, so a stamp put into the value far from the write is missed and "none" is an upper bound. Many kv writes are
records, tallies, locks or switches, which must not be rewritten on a deploy. Derived rows in other tables are not covered.

Copies served to a page, by how long an old one could stay after a deploy (before this round):

| Copy | Stamp | How long |
|---|---|---|
| `feed:*` (feed-cache.server.ts) | none | up to the feed's refresh time, 24 h for the slowest. **The longest class, not changed:** a build stamp would ask every outside source again on every deploy |
| `setups` (the Patterns list) | none | until the next close or 00:00 UTC, up to 24 h; its server memory too. **Fixed** |
| `page:*` (17 stored page answers) | none | 2.5 to 60 min before a refresh started. **Fixed** |
| `board-quotes:v1:*` | none | 60 s |

Fix: both now carry the build. A copy from another build is still shown at once, and one refresh starts straight after that
answer. An older build's Patterns reading is no longer put in server memory. Cost: one extra read of each per deploy.
After-deploy read, in a window: `/api/collect?only=audit1&family=e2e9&step=kept-builds`: `unstamped` falls to 0 as each key is
next asked for or warmed, `thisBuild` rises to all; `setups` changes only after someone opens Patterns twice.

## Upgrades

1. The 18 Kraken coins' day change is on the same 24 hours as the other 190 rows on nearly every answer, not only some.
2. A fix to a page's figures or to a pattern shows after the first view following a deploy.
3. One command lists where an old figure could still be held.

Fewer than ten: the brief was one fault, one list and reads that are not due.

## Not verified

- Nothing here has run on the live site. Whether the edge keeps the 12-hour copy and whether a server can read its own public
  address are both unproven until deploy; if either fails, only outside-window answers from new servers stay marked 00:00 UTC.
- The share of live answers where the stored row arrives before the outside reads end.
- With the family lock on, a server cannot read the edge copy (no cookie): the in-window path still works.

## Ranked next round

1. The futures' previous closes (`futures-session-prev.server.ts`) have the same shape: merged after the answer, never outside
   the window. After a session ends, a new server falls back to daily bars, which accuracy2 found wrong across a roll, with
   nothing on the row to say so. Read from the code only; measure it on the live board after a session's end first.
2. A per-feed parser version for `feed:*`, raised by hand when a parser changes, so only that feed is asked again.
3. The two after-deploy reads above, then item 2's reads.

## Changelog lines

- fix: The 18 Kraken-priced coins (Monero, Kaspa and others) now show a true 24-hour change from a server's first answer whenever the price from a day ago arrives in time; before, many answers still said "since 00:00 UTC".
- fix: After an update to the site, stored page answers and the Patterns list are worked out again right after the first view, instead of waiting up to an hour, or for Patterns up to a day.
