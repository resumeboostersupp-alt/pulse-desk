# eia-wpsr: weekly petroleum from ir.eia.gov (owner 2026-12-21: "Yes, read it")

Branch builder/eia-wpsr on main 260bdcc4. Outcome: **not built, blocked**. No code, no migration, no feed key, no
register entry. This note is the whole patch. The Commodities › Weekly petroleum block stays as commodities4 left it
(the Macro tab's kept copy of EIA's API).

## What was read (from the builders' machine, one request at a time, plain client, no browser headers)

| # | When (UTC) | URL | Answer |
|---|---|---|---|
| 1 | 2026-12-21 00:37 | https://ir.eia.gov/robots.txt | 403, EIA's "Access Restricted" page (12,194 B, `x-cache: Error from cloudfront`): "The WPSR has been modernized. Effective December 9 ... the legacy tables and formats have been retired"; "may only be accessible during a specific release window". No robots file is served. |
| 2 | 00:38 | https://ir.eia.gov/index.html | 200. Lists WNGSR (Thursday 10:30) and WPSR (Wednesday 10:30), and asks automated clients to "follow the security and automated retrieval policy", which lives on www.eia.gov (refused host: not read). No WPSR file list on ir.eia.gov. |
| 3 | 00:39 | https://ir.eia.gov/wpsr/wpsr.json (the consolidated file EIA's June 2026 test notice named) | 403, the same "Access Restricted" page. |

After the 403 on a WPSR file the host was not asked again (the house rule: a 403 pauses, no retry, no other client).
www.eia.gov, irtest.eia.gov and api.eia.gov were not contacted.

## Why it is blocked

- Outside a release window every ir.eia.gov/wpsr path answers 403 to a plain request. Inside it, the files are handed
  out through a 302 to a CloudFront signed URL (EIA's own page: "follow a 302 redirect").
- A public research log (GitHub, mattcone/depletion-ledger, research/API-RECIPES.md, notes of 2026-12-15 and 12-16)
  records that plain requests to ir.eia.gov/wpsr/* got 403 "Access Restricted" for 14 days running, release mornings
  included, and that the files came back only with a full browser header set and a forged
  `Referer: https://www.eia.gov/petroleum/supply/weekly/`. That is pretending to be a browser arriving from the
  refused host: switching client to get round a refusal. Not done, and not proposed.
- EIA's "security and automated retrieval policy" (the terms for this host) is on www.eia.gov, so it could not be read.
- So no real WPSR table could be saved, and the brief's failing-first test "on a real saved table" cannot be written.
  A parser for the modernized files (names and columns changed on 2026-12-09) written without one would be a guess;
  this round does not ship a parser that has never seen its input.

## Owner decisions

1. **Recommended: leave it.** The block keeps showing EIA's own crude, gasoline and distillate stocks and week change
   from the Macro tab's api.eia.gov copy (commodities4). Five-year range, year-ago, Cushing, refinery use and SPR stay
   empty, and the note already says so.
2. Optional, low cost: one plain request from the deployed server (not this Mac) to ir.eia.gov/wpsr/summary.txt during
   the next release window, to learn whether the server is treated differently from this machine. If it answers 200 a
   builder can save the real files then and build the reader as briefed; if 403, record ir.eia.gov/wpsr as refusing
   (path-level, so the WNGSR reader on /ngs/ is unaffected). Needs a yes, and an integrator step on the server.
3. Not recommended: browser-like headers with a www.eia.gov Referer. That is the workaround above. It gets round EIA's
   gate, and EIA's retrieval policy is unread.

## Not done, and why
- Reader, parser, cadence window, quota line, feed class, max-age, read-clock, lanes host, health and the allowed-host
  note: none built, because nothing they would carry can be read. Adding them would put a feed on the site that fails
  every week.
- ir.eia.gov was not added to refused-hosts.ts. That list matches whole hosts, and the WNGSR reader
  (ir.eia.gov/ngs/wngsr.json) still answers the deployed site.

## Checks
- Diff: this file only. Grepped for the owner's name, local paths and email: none.
- No tests touched, so none run. CI on builder/eia-wpsr: see hand-back.

## Changelog lines
- None. Nothing on the site changes.
