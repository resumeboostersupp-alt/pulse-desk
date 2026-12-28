# audit30: independent recheck of 2026-12-28's releases (r1228h to r1228no), and what a visitor now reads

## 0. Did CI test the commit that went live?

Asked because the local pre-release script tested one fixed worktree, even for a release built in another. Each run was read once with `gh run view` and its `headSha` compared with the commit recorded as live.

| Release | CI run | Commit tested = commit recorded live | Result | Jobs |
|---|---|---|---|---|
| r1228h | 52240340184 | bb8cb3e8, same | success | 11 of 11 |
| r1228i | 52246620836 | cbeb1fa0, same | success | 11 of 11 |
| r1228j | 52253797226 | c6fb4a3a, same | success | 11 of 11 |
| r1228k | 52258293354 | d6bb64cf, same | success | 11 of 11 |
| r1228l | 52263213180 | 70497338, same | success | 11 of 11 |
| r1228m | 52267322156 | 242de1f1, same | success | 11 of 11 |
| r1228no | 52273109082 | c0520707, same | success | 11 of 11 |

All seven were first attempts, ended before the release was recorded as live, and are commits on `main`. So the local fault let no untested code out in these seven releases. The full 40-letter commit was compared. Which commit was live comes from the release log, whose "live" line is written only when the site's own version address answers with that commit's first eight letters. This audit did not ask the site for it again.

## 1. Set-aside revenue (sig19)

Read at 12:30Z from the stored copies, as the stock pages read them, with this round's own code. The rules for judging were written before any figure was read. The site counts 173 companies set aside; 164 could be judged here (one row a company, only names in the Every stock list).

| What was found | Companies |
|---|---|
| Right to hide: only a part of sales, or broken quarters | 130 |
| Another measure, not wrong: sales before or after interest cost, or with gains on contracts | 20 |
| Newest quarter looks right and Nasdaq's looks wrong, but our own twelve months are off (below) | 7 |
| A true figure hidden | 4 |
| Not clear without the filing | 3 |

- By reason: second source 78, cash 53, profit 33. The cash and profit checks were right in all but one of their 86 companies, a landowner that takes in cash by selling sites. 60 of the 86 have no second source, so they were judged from the filed figures alone.
- The "another measure" row was split off after reading: the written rules had it only for a lender filed above Nasdaq. Six large banks are the other way round.
- The false hits come from comparing one quarter only.

**Misses.** 60 companies not set aside tripped one of the written tests. Most are true (one-off gains, coin holdings, royalty and drug companies). At least eight are small banks showing fees only. They pass because the checks ask for every quarter or every year, and one weak period lets the company through.
