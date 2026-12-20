// The health alert (watch stage B, owner 2026-12-13: "Yes, queue both"). Run every two hours by
// .github/workflows/health-alert.yml: reads the site's /api/health answer (saved by the workflow), carries forward when
// each item first went amber or red (a small state file the workflow keeps between runs), and exits 1, so the run
// fails and GitHub emails the repository owner, when any item is red and not an acknowledged owner decision. The
// rules are in src/lib/site-health.ts (pure, tested).
//
//   node --experimental-strip-types scripts/health-alert.mjs <health.json> <http status> <state.json> [db-verdict.json] [upkeep-stalls.json]
//
// actionsgreen (2026-12-14): this is the ONE alarm path. /api/health now carries the last daily check's red items and
// the source watch's alarms ("findings"), and the Database health job's verdict comes from its cache file, so the
// Daily health, Sources and Database health jobs do their work and succeed.
//
// The run's summary names each failing item in plain words and what to do. No secret is used or needed. The failing
// rows also go to health-alert-failing.json for the issue step (ops1).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { healthItems, nextSince, judgeAlert, parseAcks, alertMarkdown, dbVerdictItems } from "../src/lib/site-health.ts";
import { failingItems, stallItems } from "./actions-upkeep-lib.mjs";

const [healthPath = "health.json", statusArg = "", statePath = "health-alert-state.json", dbPath = null, stallPath = null] = process.argv.slice(2);
const read = (p) => {
  try {
    return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null;
  } catch {
    return null;
  }
};
const now = new Date();
const status = Number(statusArg) || null;
const items = healthItems(read(healthPath), status);
if (dbPath) items.push(...dbVerdictItems(read(dbPath), now.getTime()));
// ops1: stalled scheduled workflows, and the upkeep itself, from the upkeep's stall file (Actions cache).
if (stallPath) items.push(...stallItems(read(stallPath), now.getTime()));
// cicd2: jobs that keep failing (the upkeep's failing list): one red item, so one issue, per workflow.
if (stallPath) items.push(...failingItems(read(stallPath)));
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
process.exit(verdict.fail ? 1 : 0);
