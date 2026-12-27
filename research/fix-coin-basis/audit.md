# Coin basis: the board's Kraken coins over 24 hours (owner yes 2026-12-27)

Found by e2e12: 18 of 18 Kraken coins on the board said "since 00:00 UTC" although their prices a day before were stored.
Cause: the board worked out the change from this server's memory before the stored samples were merged in, then kept and
stored that first answer.

Change: the stored copy (kv `board-quotes:v1:*`) and the copy this server keeps now wait for the merge. The fast lane's
own answer still never waits on the database, so the first answer of a server that has just started can still say
"since 00:00 UTC"; it is labelled as such, and later answers from that server are over 24 hours.

Limit: samples are merged only inside the database window (first ten minutes of each half hour), so a server started
outside it keeps the 00:00 UTC figure until its next read inside a window.

## Changelog lines

- fix: The crypto board's Monero, Kaspa and 16 other Kraken-priced coins now move to a true 24-hour change once their price from a day ago is loaded; until then they stay marked "since 00:00 UTC".
