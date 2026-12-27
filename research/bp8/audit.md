# bp8 audit: beat the price, round 8 of 40 (2026-12-27), focus G1

Notes and scripts: `research/bp8/sit_rate.py` (item 2, definitions fixed in its header before the first run; output
`research/bp8/sit-rate.json`). Code: `src/lib/bp8/` (props-role-q-v1, its figure, the read-only check), one optional
argument in `src/lib/bp2/props-role.ts`, the crowd write in `src/lib/ledger.server.ts`, `mode=bp8-check` in
`src/routes/api/jobs.ts`. Tests: `src/lib/bp8/bp8.test.ts` via `scripts/bp8-suite.test.mjs`.

## What is new since bp7

- New owner decisions (12-27): YES to investigating the NFL's game-day inactives page as a new host; YES to
  pre-registered sequential checkpoints on Props cells that use no exam unit.
- New source reading: www.nfl.com's robots.txt and terms of service, read once each (item 1, below). No earlier round
  read them.
- New check no earlier round ran: the Questionable (and Doubtful, Out) sit rate of skill players who hold a share, on
  nflverse's 2024, 2025 and 2026 final reports against the season record, and whether handing a Questionable
  teammate's share out at that rate predicts actual carries and targets better than props-role-v1 (item 2).
- New on main: bp7's sequential design (the first entry to use it is this round's).
- Unchanged since bp7 and not repeated: the scoreboard's Brier tables (no new graded Props or Weather row between
  bp7's 23:30Z read and this round's reads, see Live readouts), the news-timing figures (no new export), the NBM reader
  (bp6's, off limits).

## Live readouts

Read inside the window, read-only routes with the cron secret, `date -u` before each call:

| Time (Z, 12-27) | Route | Readout |
|---|---|---|
| 01:00:17 | bp7-check | Deployed (bp7 is live). news: none yet; across: 0 rows; flags: every Props row of 12-17 to 12-27 has flagged 0 (the 317 rows of 12-27 were written before the bp7 build served the crowd step). As bp7 expected before the first slate. |
| 01:00:24 | bp-scoreboard | Props 3,596 first rows on 15 due days: ours 0.2173, price 0.2089, gap +0.0085 (t 2.58; halves t 2.51 and 1.84); Weather 1,057 on 27 days: 0.1223 vs 0.0992 (t 4.80); Climate 30: 0.1189 vs 0.0640. Waiting: Props 926 (bp7: 918), Weather 90, Economy 17. Unchanged since bp7's 23:30Z read: no new graded row. |

bp2-check was not re-read (its inputs are unchanged since bp7's read; no new Props crowd run with props-role-v1 since then
except the 00Z one, which bp7-check's flags already count).

## Item 1: the NFL's game-day inactives page (new host) - stopped at the terms

Checked first: `refused-hosts.txt` held no nfl.com line. Read once each from this Mac on 2026-12-27, the contact
user agent the site's readers send:

- robots.txt (`www.nfl.com/robots.txt`, 00:29:15Z, 200, 343 bytes): `User-agent: *` disallows only `/_ctv/`,
  `/_fantasy-app/`, `/_libraries/`, `/_mobile-app/`, `/_mobileview/`, `/_phs/`, `/_sponsors/`, `/account/`,
  `/nfl-films-beta/`, `/search/`; the game and news pages are not disallowed.
- Terms of service (`www.nfl.com/legal/terms/`, 00:29:29Z, 200): section 1.3 "Permitted Uses" allows use "solely for
  your own individual non-commercial and informational purposes" and states that systematic retrieval of data or
  other content to create or compile a collection, compilation, database or directory is prohibited without the
  NFL's express prior written consent; the conduct list also bars robots, spiders or other automated agents that
  harvest information for a commercial purpose.
- Docs: the NFL publishes no public data interface or developer documentation for inactives (the game pages are
  filled by an internal, keyed API); there is nothing to read.

Verdict: a site-server route that fetches the inactives page at every game window is systematic retrieval of the
NFL's data, which the terms bar without written consent. Per the brief ("stop if automated use is barred") no dry
route was built, the inactives page itself was never requested, and no other host was tried in its place. The host is
recorded in the local refused-hosts list with the reason (terms bar, not a refusal by the server). The only path to
an official inactives read is the league's written consent or a licensed feed (an owner question; an unlock, not a
build).

## Item 2: the Questionable sit rate, history first (G1)

Definitions were written in the script's header before its first run. Population: a QB, RB, WR or TE on a club's
final weekly report (nflverse injuries) for a regular-season week the club played, who had a box-score line for the
club in one of its previous three games. Sat: no box-score line that week.

| Season (role) | Questionable sat | 95% | Doubtful sat | Out sat |
|---|---|---|---|---|
| 2024 (half 1) | 122 / 303 = 0.403 | 0.349-0.459 | 60 / 60 | 229 / 229 |
| 2025 (half 2) | 99 / 265 = 0.374 | 0.318-0.433 | 23 / 23 | 312 / 312 |
| 2026 weeks 1-13 (later check) | 57 / 180 = 0.317 | 0.253-0.388 | 8 / 8 | 215 / 215 |
| pooled 2024-25 | 221 / 568 = 0.389 | 0.350-0.430 | 83 / 83 | 541 / 541 |

- Stable by the fixed rule (halves differ by 0.029 < 0.06; each half's interval holds the other's point). 2026 runs
  lower (0.317; just under 2025's interval): disclosed in the entry, a pooled 0.39 may hand out a little too much this
  season.
- By final practice status the order holds in all three seasons: did not practise 0.59 / 0.53 / 0.47, limited
  0.40 / 0.37 / 0.30, full 0.16 / 0.28 / 0.21. Not usable now: the stored report the site reads keeps only the game
  status (an upgrade for a later round: store the practice status at the same read).
- By position (pooled): QB 0.69 (n 49), RB 0.33 (133), TE 0.45 (102), WR 0.34 (284).
- Doubtful and Out: every one of 624 (2024-25) sat, so props-role-v1 handing their share out in full is right.
- Bias check: a player with snaps but no recorded play counts as "sat"; 2026 snap counts show 1 of 57 such cases.

Mechanism check (same files; definitions fixed before its run): in player-weeks with a Questionable same-position
teammate who held a recent share, props-role-v1's E formula predicting the player's actual share of the club's
carries (RB) or targets (WR, TE), mean squared error:

| Season | rows | v1 (Questionable plays) | q = 0.39 | Questionable read as Out | paired t (0.39 against v1) |
|---|---|---|---|---|---|
| 2024 | 445 | 0.02838 | 0.02689 | 0.02739 | -3.69 |
| 2025 | 420 | 0.02609 | 0.02550 | 0.02876 | -1.44 |
| 2026 weeks 1-13 | 273 | 0.02457 | 0.02388 | 0.02486 | -1.55 |

q = 0.39 beats v1 in all three seasons (2.2% to 5.3% less error) and reading Questionable as Out is worse than v1 in
two of three. (With WR and TE pooled as one receiving group the same order holds: t -2.01, -1.98, -0.87.) Honest
limits: this measures share, not the Props chance; q was set on 2024-25 so those two rows are in-sample for q (a
single rate; the 2026 row is out of sample); a small, consistent gain, not proof.

Registered (bp8-a): `2026-12-27-bp8-props-role-questionable-forward`, props-role-q-v1 (below).

## Item 3: the first forward reading across inactives (12-27 slate)

Not read this round: the integrator asked for the hand-back at 02:30Z 12-27, before the slate (inactives rows are due
16:35-17:50Z). The readout at 01:00:17Z (above) is the baseline: news none, across 0 rows. The read moves to the next
round (ranked next round item 3), with the expected answer bp7 wrote: `inactives` rows 16:35-17:50Z, one per open
Props contract of the 1 pm ET games, `across.meanAbsOursMove` 0, `across.meanAbsPriceMove` the first forward figure.

## Milestone

**No registered challenger beats our current chance yet.** No register entry has reached its judge date (earliest
Weather 2027-03-01; Props 2027-02-16; the first sequential checkpoint is this round's, 2027-01-13).

## Upgrades (each with before and after; gap moved)

1. **The inactives host question has an answer (G1, source rules).** Before: bp7's owner question ("look into the
   league's inactives page?"), owner YES 12-27. After: robots allows the game pages but the terms bar systematic
   retrieval to compile a database without written consent; no route was built, the page was never requested, no
   other host is used. What the owner can now trust: the site will not read inactives in breach of the NFL's terms, and
   the only path is consent or a licensed feed (owner question 1).
2. **The Questionable sit rate is measured (G1, new figure).** Before: "Questionable starters read as playing" was a
   one-game case (12-26 Brown/Perine). After: 39% of share-holding Questionable skill players sat in 2024-25 (0.403 and
   0.374 on the held-out halves, stable; 0.317 on 2026 weeks 1-13); Doubtful 83/83 and Out 541/541 sat. What the owner
   can now trust: treating a Questionable starter as certain to play is wrong about four times in ten, and treating
   Doubtful as out (v1's rule) is right every time in two seasons.
3. **The share it frees is measured too (G1, mechanism, in-sample honest).** Before: no evidence that handing a
   Questionable teammate's share out helps. After: at q = 0.39 props-role-v1's share forecast errs 5.3%, 2.3% and 2.8%
   less (2024, 2025, 2026; t -3.69, -1.44, -1.55); treating Questionable as Out is worse than v1 in two of three. What
   the owner can now trust: the registered change points the right way on three seasons of real shares, before any
   forward row.
4. **props-role-q-v1 registered, the first entry with checkpoints (G1, lever 1 and owner 12-27).** Before: every Props
   entry is first read on 2027-02-16; no entry used bp7's design. After: props-role-q-v1 is read at 2027-01-13,
   2027-01-28 and 2027-02-17 with the false-pass rate held at 2.5% (O'Brien-Fleming), crowd rows only, no exam unit.
   What the owner can now trust: a real Questionable-role gain can be shown a month before the Super Bowl without a
   lucky streak counting as proof.
5. **Every Props row carries the Questionable-aware role chance (G1, data).** Before: no stored chance of ours knew a
   Questionable teammate might sit. After: each Props crowd row and each props-news row stores oursRoleQ, roleQV,
   roleQWhy, roleQMates, roleQOut and roleQRatio beside props-role-v1's fields, computed in its own try (a failure never
   takes v1's or the injury versions' fields), the price never read; on rows with no Questionable teammate it equals v1
   exactly (tested). What the owner can now trust: from the first crowd run after deploy the forward record fills in.
6. **A read-only check (G1/G4).** `mode=bp8-check`: rows by day stamped, spoke, touched, the move from v1, touched
   rows below v1 (should be 0), untouched rows that differ from v1 (should be 0), silent reasons; no outcome selected
   (tested). What the owner can now trust: the integrator can see the version writes and behaves as registered
   without reading its outcome early.
7. **The next piece of information is named (G1, new finding).** The final practice status splits the Questionable
   sit rate 0.21 (full) / 0.38 (limited) / 0.57 (did not practise) in 2024-25, the same order in 2026; the site's
   stored report drops it. Owner question 2.

Deliberately skipped as low value: a q per position (QB 0.69 on 49 cases; the rushing and receiving rows are RB, WR
and TE, whose rates 0.33-0.45 overlap, and three more figures would thin each half); applying the rate to the injury
versions (inj-props-v1/v2 move the player himself, not his teammates); any page change (no figure's meaning changed).

## Registrations

`2026-12-27-bp8-props-role-questionable-forward` (props-role-q-v1), alone in its commit with its test-ledger row,
before the code was committed and before any oursRoleQ figure existed. The first entry to use bp7's sequential design:
checkpoints 2027-01-13 (>= 150 units), 2027-01-28 (>= 230), 2027-02-17 (final); one-sided 0.025, O'Brien-Fleming
spending over 320 planned units (boundaries z 3.073, 2.416, 2.006 at the planned fractions); design hash
36bd354f7035c147. Crowd rows only: no props gate exam unit, exam quote or exam outcome (owner 12-27).
Primary cell: touched units (a Questionable same-position teammate handed out), d = Brier(oursRole) - Brier(oursRoleQ).

EXPECTED ANSWER (written in the entry first): CONTINUE (or no look yet) at the two interim checkpoints; at the final
look TOO FEW TO TELL (under 150 units) or DID NOT PASS. 150 to 400 touched units by 2027-02-16 (8% to 20% of the
units where oursRole speaks); mean d -0.001 to +0.004, t under 2 at every look; |oursRoleQ - oursRole| >= 0.005 on
40% to 80% of touched units, mean 0.005 to 0.02; oursRoleQ at or above oursRole on every touched unit; against ours on
touched units -0.002 to +0.006 (reported, no verdict).

## Check routes and switches (after deploy, inside a window)

- `/api/jobs?mode=bp8-check` (cron secret): before deploy, days show stamped 0. After the first crowd run on the new
  build: that day's `stamped` equals its Props `rows` written after the deploy, `spoke` equals props-role-v1's spoken
  count (bp2-check), `touched` 8% to 20% of `spoke` on a game week (fewer on a light Tuesday), `meanMoveFromV1` 0.005 to
  0.02, `maxMoveFromV1` under 0.15, `touchedBelowV1` 0, `untouchedDifferFromV1` 0; `silent` the same reasons and counts
  as props-role-v1's; `newsRows.spoke` above 0 once a props-news row is written on the new build.
- `/api/jobs?mode=bp7-check`: see item 3.
- No switch: props-role-q-v1 is a stored field beside v1's (no outside request, no new job).

## Owner questions

1. Official inactives: the NFL's terms bar systematic retrieval without written consent. Ask the league for consent or
   price a licensed feed (for research/unlocks.md), or leave inactives unread? (Default: leave unread; no action.)
2. Store the final practice status beside the game status at the injury read (the same nflverse file, no new host)?
   It splits the Questionable sit rate 0.21 (full practice) to 0.57 (did not practise) on 2024-25; a later version
   would need its own registration. (Default: yes in a later round, store only.)

## What is not verified

- Item 3 (bp7-check across the 12-27 inactives) was not read: the hand-back came before the slate.
- Nothing of bp8-b has run on the deployed server: no oursRoleQ row exists; the touched share (8% to 20%) is an
  expectation from 2024 history, not a live count.
- q is the 2024-25 rate; 2026 runs lower (0.317). If 2026's rate holds, q-v1 hands out a little too much share.
- The mechanism check scores the share of the position group's volume, not the Props chance; it says nothing about
  Brier on Kalshi rows. "Sat" counts a player with snaps but no recorded play (1 of 57 such cases on 2026 snap counts).
- "No public developer docs for inactives" is from the site's own pages and the absence of any published interface;
  no search beyond the site was made.
- The terms were read once; their wording may change. The refusal stands until the owner asks for consent.

## Re-ranked weaknesses (G1 first)

1. **Our chance reads no news at all** (bp7 rank 2, up): the scored row is written a median 70.8 h before kickoff and
   followed 1 of 263 price moves; nothing of this round changes the scored row's timing.
2. **No official inactives source** (bp7 rank 4, up, now blocked): the NFL's terms bar it; game-day outs stay unknown
   to every version until consent or a licence.
3. **Questionable starters read as playing** (bp7 rank 1, down): props-role-q-v1 now writes the measured rate; proof
   waits for its checkpoints (first 2027-01-13).
4. **Props role blindness** (unchanged): props-role-v1 (judged 2027-02-16) and now q-v1.
5. **The stored report drops practice status** (new): it would split Questionable 0.21 to 0.57.
6. **Props proof slow** (bp7 rank 5, eased): crowd-row Props cells may now use checkpoints; the first one is in.
7. Weather centre miss (1.72 F against the price's 1.28 F): nbm-centre-v1 waits for bp6's reader and the switch.
8. Registered challengers that cannot be judged because they do not write (algo1 rank 3).
9. Props grading backlog (926 waiting, was 918).
10. Props over-spread (calibration; registered recalibrations).

## Ranked next round

1. **A registered late-row cell on the props-news rows** (G1, weakness 1): our chance, v1 and q-v1 at the
   inactives write (85-10 min before kickoff) against the price at that write, sequential, crowd-kind rows only, no
   exam unit; register once bp7-check shows the rows write (expected answer first).
2. **Store the practice status at the injury read** (G1, weakness 5; same nflverse file, no new host), store only,
   then measure q by practice on 2024-25 halves for a later registered version.
3. **bp7-check across the 12-27 and 12-28 inactives** (this round's item 3, not reached before the hand-back); and
   the **first bp8-check after deploy** (G4): the touched share against the 8% to 20% expectation; v1 equality on
   untouched rows.
4. **Owner answers 1 and 2**; milestone line again (first checkpoint 2027-01-13).

## Tests and checks

- `src/lib/bp8/bp8.test.ts` (8 tests via `scripts/bp8-suite.test.mjs`): q-v1 equals v1 with no Questionable teammate
  (none, Out, Doubtful, reserve, no report); the Questionable hand-out formula (alone and with an Out teammate); q = 0
  is v1 and q = 1 is "as Out"; other position, other team and the player himself change nothing; v1 has no new field;
  q equals the committed sit rate rounded; the register entry's expected answer, exam-unit exclusion and design
  (designOf, hash) and the ledger's copy of it; the ledger row reads running; the crowd write's field order keeps
  bp2's, bp3's, bp5's, bp7's and models4's matches; the check counts rows and selects no outcome.
- Eight break-it mutations, each failing the suite (Questionable mate left active; kept share not reduced; v1 taking
  the option by default; q changed; crowd rows losing the field; the check selecting hit; the ledger's design copy
  changed; the wrong version stamp).
- Related set (after the rebase onto 842ad910): 138 test files (every test that reads the register, the test ledger, the crowd write, the jobs route,
  props-role or bp7), in batches of 8 under nice: normal 1,367 pass / 0 fail; clock-ahead 1,367 / 0.
- narrow-tsc on the 8 changed TypeScript files: exit 0. The personal-information grep: 0 hits.
- No migration, dependency, workflow, schedule, package.json or changelog.ts edit; no file of bp6, algo2, models9 or
  the props gate.

## Changelog lines

- model: A new forward test now gives a teammate listed Questionable 39% of an Out teammate's freed role (the share of Questionable skill players who sat in 2024 and 2025), so the Props role read no longer treats every Questionable starter as certain to play; it is judged at checkpoints fixed in advance (first 2027-01-13) and changes no shown chance unless it passes.
- data: The NFL's game-day inactives page will not be read: its terms bar automated collection without written consent, so no route was built and no other site is used in its place.
