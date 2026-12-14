// The health alert (watch stage B, owner 2026-12-13: "Yes, queue both"). Run every two hours by
// .github/workflows/health-alert.yml: reads the site's /api/health answer (saved by the workflow), carries forward when
// each item first went amber or red (a small state file the workflow keeps between runs), and exits 1, so the run
// fails and GitHub emails the repository's owner, when any item is red or has been amber for more than a day. The
// rules are in src/lib/site-health.ts (pure, tested).
//
//   node --experimental-strip-types scripts/health-alert.mjs <health.json> <http status> <state.json>
//
// The run's summary names each failing item in plain words and what to do. No secret is used or needed.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { healthItems, nextSince, judgeAlert, parseAcks, alertMarkdown } from "../src/lib/site-health.ts";

const [healthPath = "health.json", statusArg = "", statePath = "health-alert-state.json"] = process.argv.slice(2);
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
const state = read(statePath);
const since = nextSince(state?.since, items, now.toISOString());
writeFileSync(statePath, JSON.stringify({ at: now.toISOString(), since }, null, 1));
const acks = parseAcks(read(new URL("./health-alert-ack.json", import.meta.url)), now.toISOString().slice(0, 10));
const verdict = judgeAlert(items, since, now.getTime(), acks.active);
let md = alertMarkdown(verdict, now.toISOString());
if (acks.expired.length) md += `\n${acks.expired.length} acknowledgement(s) in scripts/health-alert-ack.json have expired: ${acks.expired.map((a) => a.id).join(", ")}.\n`;
if (acks.bad.length) md += `\n${acks.bad.length} acknowledgement(s) in scripts/health-alert-ack.json lack an id, a reason or a valid expiry day and count for nothing.\n`;
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, md, { flag: "a" });
process.exit(verdict.fail ? 1 : 0);
