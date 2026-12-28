# weak46: four small holes other rounds found on 2026-12-28

Not advice.

## Expected, written before any figure was read (2026-12-28 19:59 UTC)

1. **Our own host.** The callers are page reads, `/api/quotes` itself and the tick, asking for two shared copies: the coins' and the
   futures' stored prices from a day ago. Most failures are 503, our own "nothing held just now", given when the edge has no copy and
   the database is outside its ten minutes; a few are asks cut off at 3 seconds. None is a 304. No figure goes missing: a coin says
   "since 00:00 UTC" and a future shows no day change until the next database window.
2. **Formula version.** No row of either family names the version of the shown chance.
3. **Ledger.** One line besides the bets8 one, at most, still says "not yet run" with a judgement on file.
4. **Marks a day.** About 8,000 Kalshi and up to 3,000 Polymarket rows a day, more than twice what the storage plan assumes.
