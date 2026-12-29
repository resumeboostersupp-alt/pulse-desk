# cicd5: pipelines that keep working (2026-12-29)

## 1. No red code live, without a ruleset

Measured first: GitHub's rules on main are `[]`; the comment in ci.yml said a ruleset existed. All
45 commits whose CI went red on a push to main in December carry Vercel's own "success": every one was built. The build now begins with `scripts/release-gate.mjs`, which asks GitHub (no key) for
`ci-check` and `ci-safety` on the exact commit and stops before anything is built or migrated unless both are green.

| Case | What happens |
|---|---|
| Normal release: green on the release branch, main's own second run going | goes on at once, 2 reads |
| Either check red | stops at once |
| Red, a re-run going | waits for the re-run |
| Checks still running | waits, asking every 2 minutes, up to 25 (Vercel ends a build at 45) |
| No CI on the commit at all | stops after 6 minutes |
| GitHub slow or down | 3 tries, then the release tool's mark, then waits; stops at 25 minutes |
| GitHub's hourly limit for the build's shared address | not asked again before the time GitHub names; the mark lets a good release on; without one it stops |
| Hand re-deploy of an old good build | goes on if its newest finished verdict is green; stops if a later run on it went red |
| Vercel's Promote of an old build | builds nothing, so the gate never runs |
| Emergency | a dated line with a reason in the commit's own message; public for good, one commit, one day |

The mark is the ref `refs/ci-green/<commit>`, pushed by the release tool after it has read CI green, and read over git,
which the hourly limit does not count. It matters: the site's own GitHub reader was refused on 3 of 5 days in December
because Vercel's addresses are shared (scripts/health-alert-ack.json, sources:crypto-dev-refusals).

Checked against GitHub itself on 2026-12-29 (expected answer written first, all as expected): 671ad695 passes with 2
reads; d461a9f8, green twice and then red in the nightly run, is refused; e2c44f7a, green and then skipped by a nightly
run, passes. A mark was pushed, read without a key, let the gate through while its reads were refused, started no
workflow and no deploy, and was deleted. `/api/version` now also says how the live build was let through.

Not covered: a folder uploaded by hand with Vercel's own command-line tool can name a commit its files differ from.

## Changelog lines

- fix: A new version of the site is now built only when all of its tests and safety checks have passed; before this, a version with a failing test could still go live and change the database.
