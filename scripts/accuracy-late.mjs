// kpm182: GitHub starts the accuracy check's own timetable up to hours late, when the clock (rt-clock.mjs) has long started the same
// hour's check. The late one opened every page of the site a second time, once in the very minutes in which the exchanges' lane reads
// Kalshi's list. Here a timetable start says whether it is needed: not when it comes over ten minutes after its due time AND the check
// has already begun since that time. Everything else runs, and so does any start for which the answer cannot be had.
//   node scripts/accuracy-late.mjs   (in the workflow: GITHUB_TOKEN with actions: read; writes run=yes or run=no)
import { appendFileSync, readFileSync } from "node:fs";
import { lastFire, readWorkflow } from "./actions-upkeep-lib.mjs";

export const FILE = "accuracy-check.yml", LATE_MIN = 10;
/** `runs`: [{id, event, conclusion, createdMs}] of this workflow, this run among them. */
export function needed({ event, id, createdMs, crons, runs }) {
  if (event !== "schedule") return { run: true, why: "not a start by the timetable" };
  const due = lastFire(crons, createdMs);
  if (due == null || createdMs - due <= LATE_MIN * 60_000) return { run: true, why: "on time" };
  const at = (t) => new Date(t).toISOString().slice(11, 16);
  const other = runs.find((r) => String(r.id) !== String(id) && ["schedule", "workflow_dispatch"].includes(r.event) && [null, undefined, "", "success"].includes(r.conclusion) && r.createdMs >= due && r.createdMs < createdMs);
  return other ? { run: false, why: `due ${at(due)} UTC and ${Math.round((createdMs - due) / 60_000)} minutes late; the check has begun since, at ${at(other.createdMs)}` } : { run: true, why: `late, and no check has begun since ${at(due)} UTC` };
}

async function main(env = process.env) {
  let said = { run: true, why: "the earlier runs could not be read" };
  try {
    const event = env.GITHUB_EVENT_NAME, crons = readWorkflow(readFileSync(new URL(`../.github/workflows/${FILE}`, import.meta.url), "utf8")).crons;
    if (event !== "schedule") said = needed({ event, crons, runs: [] });
    else {
      const r = await fetch(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/workflows/${FILE}/runs?per_page=50`, { headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "pulse-desk-accuracy-late" }, signal: AbortSignal.timeout(15_000) });
      if (r.ok) {
        const runs = ((await r.json()).workflow_runs ?? []).map((x) => ({ id: x.id, event: x.event, conclusion: x.conclusion, createdMs: Date.parse(x.created_at) }));
        const me = runs.find((x) => String(x.id) === String(env.GITHUB_RUN_ID));
        if (me) said = needed({ event, id: me.id, createdMs: me.createdMs, crons, runs });
      }
    }
  } catch { /* it runs */ }
  console.log(`${said.run ? "This check runs" : "This check is left out"}: ${said.why}.`);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `run=${said.run ? "yes" : "no"}\n`);
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
