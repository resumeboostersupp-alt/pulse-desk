// The health alert (watch stage B, owner 2026-12-13: "Yes, queue both"). Run every two hours by
// .github/workflows/health-alert.yml: reads the site's /api/health answer (saved by the workflow), carries forward when
// each item first went amber or red (a small state file the workflow keeps between runs), and writes the red items that
// are not an acknowledged owner decision for the issue step, which opens one issue per new red (jobs1: the run itself
// stays green when it judged correctly; see the exit below). The rules are in src/lib/site-health.ts (pure, tested).
//
//   node --experimental-strip-types scripts/health-alert.mjs <health.json> <http status> <state.json> [db-verdict.json] [upkeep-stalls.json] [main-rules.json] [release-result.json]
//
// actionsgreen (2026-12-14): this is the ONE alarm path. /api/health now carries the last daily check's red items and
// the source watch's alarms ("findings"), and the Database health job's verdict comes from its cache file, so the
// Daily health, Sources and Database health jobs do their work and succeed.
//
// The run's summary names each failing item in plain words and what to do. No secret is used or needed. The failing
// rows also go to health-alert-failing.json for the issue step (ops1).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { healthItems, nextSince, judgeAlert, parseAcks, alertMarkdown, dbVerdictItems } from "../src/lib/site-health.ts";
import { failingItems, mainRuleItems, oneIssuePerJob, stallItems } from "./actions-upkeep-lib.mjs";
import { mainRedItems } from "./ci-red-lib.mjs";
import { releaseItems } from "./release-lib.mjs";

const [healthPath = "health.json", statusArg = "", statePath = "health-alert-state.json", dbPath = null, stallPath = null, rulesPath = null, releasePath = null] = process.argv.slice(2);
const read = (p) => {
  try {
    return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null;
  } catch {
    return null;
  }
};
const now = new Date();
const status = Number(statusArg) || null;
const found = healthItems(read(healthPath), status);
if (dbPath) found.push(...dbVerdictItems(read(dbPath), now.getTime()));
// ops1: stalled scheduled workflows, and the upkeep itself, from the upkeep's stall file (Actions cache).
if (stallPath) found.push(...stallItems(read(stallPath), now.getTime()));
// cicd2: jobs that keep failing (the upkeep's failing list): one red item, so one issue, per workflow. cicd3: it has
// the same id as the site's failed-run item for that job, and the two are merged here (one issue per job).
if (stallPath) found.push(...failingItems(read(stallPath)));
// cicd5: a red check on main, with the test's name; first of its id, so its words lead the issue.
if (stallPath) found.unshift(...mainRedItems(read(stallPath)?.ciRed));
// cicd3 drill (a): main must require the CI checks (GitHub's rules for main, read by the workflow).
if (rulesPath) found.push(...mainRuleItems(read(rulesPath)));
// cicd5: the last release GitHub made, or the last deploy the page alarm asked about, when it was not well.
if (releasePath) found.push(...releaseItems(read(releasePath)));
const items = oneIssuePerJob(found);
const state = read(statePath);
const since = nextSince(state?.since, items, now.toISOString());
writeFileSync(statePath, JSON.stringify({ at: now.toISOString(), since }, null, 1));
const acks = parseAcks(read(new URL("./health-alert-ack.json", import.meta.url)), now.toISOString().slice(0, 10));
const verdict = judgeAlert(items, since, now.getTime(), acks.active);
let md = alertMarkdown(verdict, now.toISOString());
if (acks.expired.length) md += `\n${acks.expired.length} acknowledgement(s) in scripts/health-alert-ack.json have expired: ${acks.expired.map((a) => a.id).join(", ")}.\n`;
if (acks.bad.length) md += `\n${acks.bad.length} acknowledgement(s) in scripts/health-alert-ack.json lack an id, a reason or a valid expiry day and count for nothing.\n`;
console.log(md);
// ops1: the failing rows for the issue step (scripts/health-issues.mjs): one GitHub issue per red key.
writeFileSync("health-alert-failing.json", JSON.stringify({ at: now.toISOString(), failing: verdict.failing.map(({ id, group, level, text, todo, since }) => ({ id, group, level, text, todo, since })) }));
if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, md, { flag: "a" });
// jobs1 (owner 2026-12-20: "make sure all jobs run correctly"): the run is green when it judged correctly. It used to
// exit 1 whenever any unacknowledged item was red, so a long-known red failed every run (37 of 37, each one an email).
// The loud path for a red is now the issue step alone (health-issues.mjs): a NEW red key opens an issue assigned to the
// owner (one email), an amber item that goes red opens one too, a red that clears closes it, and a cleared one that comes
// back is reopened; a red that stays red only has its issue's body brought up to date (no email). Every red still shows
// on Data status, in /api/health and in this run's summary. HEALTH_ALERT_FAIL_ON_RED=1 restores the old exit.
process.exit(verdict.fail && process.env.HEALTH_ALERT_FAIL_ON_RED === "1" ? 1 : 0);
