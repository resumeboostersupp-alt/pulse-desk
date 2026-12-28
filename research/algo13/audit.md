# algo13: a college basketball forecast, first test in shadow

## 1. The dry read, made to explain itself (patch algo13-a0)

Read 1 (2026-12-28, 14:30Z) was accepted: the key works, 365 schools and 365 ratings came back. It found 0 games ahead and could
not say why. It also stored no game, so the second read as first built had nothing to compare and could not say whether the Elo
before a game stays fixed. Read 2 waits for this patch.

**What was found in the code:** a coming game whose score is sent as 0 to 0 was counted as already played, because any score at
all counted. Whether the source does that is not known; read 2 counts it. A row that does not state its floor is also left out,
and is now counted.

Read 2 says, in counts, dates, status words and names (never a rating):

- how many games it was handed, the first and last start, every status word, and what each filter dropped;
- for coming and for finished games, how many carry the Elo before and after;
- whether a team's current rating equals the Elo after its last game, the Elo before its next, and whether the rating read 1
  stored is the Elo the source later put before that team's next game;
- the exchange names nothing matched, the schools no name reached, and every match made by another form of the name.

Read 3 (a later UTC day) compares each coming game with read 2: fixed, moved, or empty until the game was over.

Same three calls, same cap, at most once a UTC day; two runs at the same moment make one read. It stores its own private copy and
nothing else. Three calls of the 1,000 a month shared with football, each time.
