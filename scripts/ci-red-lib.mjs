// cicd5 5 (2026-12-29): what is red on main now, with the test's name. main's nightly run failed at 04:34Z on
// 2026-12-29 and nobody acted for 12 hours: the issue came two and a half hours later, did not say which test, and the
// next release was not held. Two rules read one run's verdict for another's before: a green nightly run (which skips
// the tests) counted as CI's recovery from a red test, and only three red runs in a row were called failing.
// Here each kind of check keeps its own newest verdict on main. Pure but for readMainReds' two readers.
import { failingTests, kindOf } from "./flaky-ledger-lib.mjs";

export const KINDS = Object.freeze(["ci-check", "ci-safety", "clock-ahead", "clock-walk"]);
/** Runs looked back over; a kind with no verdict in them is left out. */
export const RUNS_BACK = 15;
const DONE = new Set(["success", "failure", "timed_out", "startup_failure"]);

/** The verdict of one kind of check in one run: "green" | "red" | null (skipped, cancelled or unfinished). */
export function kindVerdict(jobs, kind) {
  const mine = (jobs ?? []).filter((j) => kindOf(j.name) === kind);
  if (mine.some((j) => j.conclusion === "failure" || j.conclusion === "timed_out")) return "red";
  return mine.length && mine.every((j) => DONE.has(j.conclusion)) && mine.every((j) => j.conclusion === "success") ? "green" : null;
}

/** The jobs whose logs name what made `kind` red in this run (ci-check only sums up the build and the test shards). */
export const culprits = (jobs, kind) => (jobs ?? []).filter((j) => ["failure", "timed_out"].includes(j.conclusion) && (kind === "ci-check" ? ["ci-build", "ci-tests"] : [kind]).includes(kindOf(j.name)));

/**
 * What is red on main: [{ kind, run, url, at, sha, tests }], [] when nothing is. read.runs() -> main's CI runs, newest
 * first (GitHub's objects); read.jobs(runId) -> a run's jobs; read.log(jobId) -> a job's log text. A log that cannot be
 * read leaves `tests` with the job's name.
 */
export async function readMainReds(read) {
  const runs = (await read.runs()).filter((r) => r.head_branch === "main" && r.status === "completed" && DONE.has(r.conclusion)).slice(0, RUNS_BACK);
  const open = new Set(KINDS);
  const out = [];
  for (const r of runs) {
    if (!open.size) break;
    const jobs = await read.jobs(r.id);
    for (const kind of [...open]) {
      const v = kindVerdict(jobs, kind);
      if (!v) continue;
      open.delete(kind);
      if (v === "green") continue;
      const tests = new Set();
      for (const j of culprits(jobs, kind)) {
        const names = failingTests(await read.log(j.id).catch(() => ""));
        for (const n of names.length ? names : [`${j.name} (no test named)`]) tests.add(n);
      }
      out.push({ kind, run: r.id, url: r.html_url, at: r.created_at, sha: String(r.head_sha).slice(0, 8), tests: [...tests] });
    }
  }
  return out;
}

const WHAT = { "ci-check": "the tests or the build", "ci-safety": "the safety checks", "clock-ahead": "the tests with the clock 120 days ahead", "clock-walk": "the tests on a coming date" };
const short = (s) => (s.length > 140 ? `${s.slice(0, 139)}…` : s);
/** One red in plain words, with up to three tests by name. */
export function redLine(r) {
  const more = r.tests.length - 3;
  return `${WHAT[r.kind] ?? r.kind} failed on main (${r.sha}, ${String(r.at).slice(0, 16).replace("T", " ")} UTC): ${r.tests.slice(0, 3).map((t) => `"${short(t)}"`).join(", ") || "no test named"}${more > 0 ? ` and ${more} more` : ""}. ${r.url}`;
}

/** The Health alert's item: the id the site's own failed-run item for CI has, so there is one issue (oneIssuePerJob). */
export function mainRedItems(reds) {
  if (!Array.isArray(reds) || !reds.length) return [];
  return [{ id: "actions:failed:ci", group: "jobs", level: "red", text: `CI is red on main: ${reds.map(redLine).join(" ")}`, todo: "Mend the named test, then release. The release tool holds every other release until main is green again. docs/OWNER-RUNBOOK.md, 'main is red'." }];
}
