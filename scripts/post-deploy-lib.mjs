// The post-deploy steps (ops1, 2026-12-19): what integrators did by hand after each deploy of main, made automatic.
// Pure rules here; scripts/post-deploy.mjs runs them (.github/workflows/post-deploy.yml). Tested in
// post-deploy-lib.test.mjs.
import { readWorkflow } from "./actions-upkeep-lib.mjs";

/** Workflows the post-deploy run never starts as "new or changed": they run themselves on a deploy, or are this one. */
export const NEVER = new Set(["ci.yml", "live-check.yml", "post-deploy.yml", "health-alert.yml", "actions-upkeep.yml"]);
/** Started after every deploy, last, in this order: the health picture, then the upkeep (which starts anything due). */
export const ALWAYS = ["health-alert.yml", "actions-upkeep.yml"];

/**
 * The timed workflows a deploy added or changed (their first run, which integrators used to dispatch by hand inside the
 * database's write window). changed: paths changed between the last post-deploy run's commit and this one;
 * texts: file name -> workflow text as deployed. Only files that can be started by hand and have a schedule.
 */
export function workflowsToStart(changed, texts) {
  const out = [];
  for (const p of changed) {
    const m = /^\.github\/workflows\/([^/]+\.ya?ml)$/.exec(p);
    if (!m || NEVER.has(m[1]) || texts[m[1]] == null) continue;
    const wf = readWorkflow(texts[m[1]]);
    if (wf.dispatch && wf.crons.length) out.push(m[1]);
  }
  return [...new Set(out)].sort();
}

/**
 * Milliseconds to wait until the database's write window is open (the first ten minutes of each half hour), with a
 * minute's margin at each end: started at minute 1 to 7 of the half hour. 0 when it is open now.
 */
export function waitForWindowMs(nowMs) {
  const into = nowMs % 1_800_000;
  const open = 60_000;
  const close = 7 * 60_000;
  if (into >= open && into <= close) return 0;
  return into < open ? open - into : 1_800_000 - into + open;
}

