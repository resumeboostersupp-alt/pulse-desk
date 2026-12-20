# etherscan1: the Etherscan reader (2026-12-20)

Owner, 2026-12-20, verbatim: "for etherscan - this is for personal use so please add". sources5 had dropped Etherscan
because its free plan is "licensed for Personal & Research use only". It is now built the sources5 way, read under
that personal-use answer, and switched off at once if the site is ever marked commercial (`SITE_NONCOMMERCIAL=0`,
site-terms.ts), like the sources4 personal-use readers.

What the owner can now do: once ETHERSCAN_API_KEY is saved, see Ethereum's gas price, supply and the last day's burn,
and the last day's USDT and USDC mints and burns on Ethereum, on the Crypto tab and the ETH coin page, with source and
read time. Context only: no score, no BUY, so nothing was registered in research/register.json.

## Pages read (WebFetch, one read each, no account, no key, no terms accepted)

| Page | What it says (short) |
|---|---|
| docs.etherscan.io/resources/rate-limits | Free plan: 3 calls a second, up to 100,000 calls a day, "selected chains", PRO endpoints not available; free use is capped at the daily limit with no overage |
| etherscan.io/apiterms | Free, Lite and Standard plans are for Personal & Research use only; display to end users needs a Commercial Application plan; attribution "Powered by Etherscan.io APIs" with a link to etherscan.io where data is shown; no caching or retention beyond what the terms permit (no period stated); Etherscan may throttle free users at any time |

No host refused. Only api.etherscan.io is asked (refused-hosts.ts does not list it). The link in the credit line and
the "tx" links go to etherscan.io in the visitor's browser; the site itself never asks etherscan.io.

The public-display point stands as the terms say it: the free plan does not grant display to end users, and the site
is reachable by others. The owner decided it is personal use; the credit line is shown wherever the data is.

## Built

| | |
|---|---|
| Env name | ETHERSCAN_API_KEY (no key: no request, no database read; Data status and the quota line say "no key set") |
| Host | api.etherscan.io, V2 API, chainid=1; the key travels only in the request address (Etherscan takes it nowhere else) |
| Provider limit | 3 calls a second, 100,000 a day (free plan) |
| Site cap (ingest/quota.ts `etherscan`) | 100 a minute, 60,000 a day: about 60% of each. Taken before every request |
| Cadence | gas + supply: 2 requests every 30 minutes (96 a day); stablecoins: 5 every 3 hours (40 a day). 136 a day in all, 400 ms apart |
| Refusals | HTTP 403/418/429/451, or Etherscan's own 200 answer saying a rate limit was reached, pause the reader for a day (FeedRefused); never another host |
| Bad answers | an invalid key, a non-JSON page, out-of-range figures, or a day of mints with one of its four asks unanswered: the last good copy stays, with a note |
| Kept copies | feed:s5-etherscan-chain (24 h age limit), feed:s5-etherscan-stables (24 h); warmed by the collector's own job "etherscan" (feeds lane, 22 s budget) so the 30-minute gas read never waits behind the sources5 job |
| Credit | "Powered by Etherscan.io APIs", linked to etherscan.io, under each block |
| Shown on | Crypto tab › More data (its own panel after the Bitcoin one, only once read) and the ETH coin page's On-chain activity card (a one-line note until read) |
| Health | /api/health?detail=1 `sources5.readers` (two Etherscan rows) and `sources5.keys` (names only) |
| Feed list / connections | feed-classes.ts, feed-sources.ts, source-watch.ts, connections.ts (CONNECTIONS not probed, KEYED sign-up row), api-quotas.ts quota line, lanes.ts warm-step host |

What each read carries:
- gastracker/gasoracle: safe, proposed and fast priority prices and the suggested base fee (gwei); rejected if out of order or over 10,000 gwei.
- stats/ethsupply2: Ether issued, staking rewards, burnt fees, withdrawn total. Supply shown = issued + staking - burnt (outside 90M to 150M ETH is rejected). The day's burn and net change come from samples the reader keeps for 36 hours (one per 20 minutes), the newest against the one nearest 24 hours back (20 to 30 h only). The supply formula is from general knowledge of the endpoint: check it against ultrasound.money / Coin Metrics on the first live read.
- block/getblocknobytime + logs/getLogs (4 asks): USDC mints (Transfer from 0x0) and burns (Transfer to 0x0); USDT Issue(uint256) and Redeem(uint256) events (topic hashes computed locally with keccak-256). Totals per coin, and each event of $1M or more listed (12 largest) with a tx link. A page of 1,000 logs that comes back full is marked "at least".

## Not built (chosen within the cap)

- Daily transaction count (stats/dailytx): one of Etherscan's PRO endpoints, not available on the free plan (its rate-limits page). Not asked.
- Large stablecoin transfers between holders, and other chains' USDT/USDC: much more traffic for context the site does not use.

## Checks run (real exit codes)

See the hand-back: node --test on etherscan.test.ts, sources5.test.ts and the guard tests, normally and under
`NODE_OPTIONS="--import ./scripts/clock-ahead.mjs"`; CI on builder/etherscan1.

## Not verified

- Never read live: no key on this Mac, and no request was made to api.etherscan.io. The answer shapes are from
  Etherscan's documentation and general knowledge of the V2 API; the first live read is the check (Data status, the
  Crypto tab and /api/health?detail=1 sources5.readers).

## Runbook row (docs/OWNER-RUNBOOK.md)

| ETHERSCAN_API_KEY | https://etherscan.io/apis (free account, then API Keys; free plan, personal and research use) | Ethereum gas, supply and the day's burn every 30 minutes, and the last day's USDT and USDC mints and burns on Ethereum every 3 hours: Crypto tab › More data and the ETH coin page (136 of its 100,000 requests a day). Off again if SITE_NONCOMMERCIAL=0 |

## Changelog lines (src/lib/changelog.ts, 2026-12-20)

- Saving ETHERSCAN_API_KEY turns on Ethereum's gas price now (safe, standard, fast and the base fee), its supply and the Ether burnt in the last day, every 30 minutes, on Crypto › More data and the ETH coin page.
- With the same key, the dollars of USDT and USDC minted and burnt on Ethereum in the last 24 hours, with each one of $1M or more listed and linked, every 3 hours (context only, in no score).

## Integrator, on the deployed server

1. Owner saves ETHERSCAN_API_KEY in Vercel (owner step: no account or key was made here).
2. After the next collector run: `curl -s -H "Authorization: Bearer $(cat ~/.config/pulse-desk/cron-secret)" "https://pulse-desk-kappa-two.vercel.app/api/health?detail=1" | jq '.sources5.readers[] | select(.name|test("Etherscan"))'` shows both readers "read".
3. Compare the shown supply with ultrasound.money / Coin Metrics (already on the Crypto tab); if it is off by the withdrawn total, change parseSupply's sum.
