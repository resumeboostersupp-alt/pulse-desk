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
