# bp15: T-Rank is no longer read

## 1. The stop (patch bp15-s)

`barttorvik.com/robots.txt` disallows `/*.json` for every program, and no terms of the site's own say otherwise
(bp14, section 1). The live site asked for exactly such a file. It now cannot:

| Place | Before | Now |
|---|---|---|
| `src/lib/ingest/refused-hosts.ts` | not listed | listed and gated: the server's one request path answers 403 itself, for the host and its subdomains |
| `src/lib/outside/college-hoops.ts` | read the season file once an hour per server | the request code is deleted; only the game and school-name matching stays |
| `src/lib/outside/readers.ts`, `src/lib/outside-prefilter.ts` | listed the reader | removed, so the page no longer counts it among the sources it asks |
| `src/lib/connections.ts` | probed the file | listed as "no longer asked", with the reason; never probed |
| `src/lib/jobs/lanes.ts` | listed the host as reachable | removed |
| `src/lib/sources.ts` | listed T-Rank as a source in use | removed |

A full search of the source finds the host named in three files only: the refused list, the connection list and
`src/lib/outside/stopped.ts`. A test keeps it that way.

**Stored figures.** A question's outside readings are kept for an hour, and an older set is shown when the sources do not
answer. `stopped.ts` drops any T-Rank reading from a stored set before it is shown.

**What the page says.** On a question about who wins one men's college game: "T-Rank, a college basketball rating, is no
longer read here: its publisher asks programs not to read the file its win chances came from."

No forecast, record or call used T-Rank: it was context only, so nothing else changes.

## After-deploy checks (bp15-s)

1. The connection list (`src/lib/connections.ts`, id `barttorvik`) shows "not probed" and a note starting "Not asked:
   barttorvik.com is on the refused list".
2. Open a men's college game question on the bets page once games resume: no T-Rank reading, and the sentence above is there.
3. In the request tally, `barttorvik.com` gets no request after the deploy hour. A stopped attempt would be listed there as
   stopped here; none is expected, because no code asks.

## Not verified

- The look of the sentence on the live page.
- That nothing outside the robots file permits the read, for example an agreement we hold no note of.

## Changelog lines

- data: College basketball questions no longer show T-Rank's win chance, because its publisher asks programs not to read that file. The page says so where the figure used to be.
