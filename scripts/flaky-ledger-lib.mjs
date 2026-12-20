// The flaky-test ledger (cicd4, 2026-12-20). Pure: tested in flaky-ledger.test.mjs; scripts/flaky-ledger.mjs reads
// GitHub and writes the run summary, and .github/workflows/flaky-ledger.yml runs it each night.
//
// A flake: a test that failed in one CI run (or attempt) and then passed in a later run or attempt of the SAME commit,
// in the same kind of job (ci-tests with ci-tests, clock-ahead with clock-ahead: the clock-ahead runs move the clock,
// so a test failing only there is a time bomb, not a flake). "Passed" means every job of that kind in the later run
// finished (success or failure, not cancelled or skipped) and none of them listed the test as failing.
// A test that flakes FLAKE_ISSUE_COUNT or more times within FLAKE_WINDOW_DAYS opens (or comments on) one issue.

export const FLAKE_WINDOW_DAYS = 7;
export const FLAKE_ISSUE_COUNT = 3;
export const RUNS_READ = 200;

/** A job's kind: its name without the matrix part ("ci-tests (3)" -> "ci-tests"). */
export const kindOf = (name) => String(name ?? "").replace(/\s*\(.*\)\s*$/, "").trim();
/** The job kinds that run tests (ci-check ran the whole suite in one job before cicd3, 2026-12-20). */
export const TEST_KINDS = new Set(["ci-tests", "clock-ahead", "ci-check"]);

/**
 * The failing test names in a job's log: TAP ("not ok N - name", node 22 in CI) or spec ("✖ name (12ms)"), with the
 * Actions timestamp in front; file-level lines (a path ending .ts/.mjs/.js) and the "failing tests:" heading left out.
 */
export function failingTests(log) {
  const names = new Set();
  for (const raw of String(log ?? "").split("\n")) {
    const line = raw.replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\s?/, "");
    if (/^\s*not ok \d+ - .*\s#\s*(?:TODO|SKIP)\b/i.test(line)) continue; // a to-do or skipped test is no failure
    const m = /^\s*not ok \d+ - (.+)$/.exec(line) ?? /^\s*✖ (.+?) \([\d.]+m?s\)\s*$/.exec(line);
    if (!m) continue;
    const n = m[1].trim();
    if (/\.(?:ts|tsx|mts|mjs|js)$/.test(n) || n === "failing tests:") continue;
    names.add(n);
  }
  return [...names];
}

/**
 * runs: [{ id, attempt, sha, at (ISO), url, jobs: [{ name, conclusion, failed: [test names] }] }] (one entry per run
 * attempt). Returns the flake events, oldest first: [{ test, kind, sha, failedIn, passedIn, at }].
 */
export function flakeEvents(runs) {
  const bySha = new Map();
  for (const r of Array.isArray(runs) ? runs : []) {
    if (!r?.sha || !Array.isArray(r.jobs)) continue;
    if (!bySha.has(r.sha)) bySha.set(r.sha, []);
    bySha.get(r.sha).push(r);
  }
  const events = [];
  for (const [sha, list] of bySha) {
    list.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.attempt ?? 1) - (b.attempt ?? 1));
    for (let i = 0; i < list.length; i++) {
      const failedByKind = {};
      for (const j of list[i].jobs) {
        const k = kindOf(j.name);
        if (!TEST_KINDS.has(k) || j.conclusion !== "failure") continue;
        for (const t of j.failed ?? []) (failedByKind[k] ??= new Set()).add(t);
      }
      for (const [k, tests] of Object.entries(failedByKind)) {
        for (const t of tests) {
          const later = list.slice(i + 1).find((r) => {
            const js = r.jobs.filter((j) => kindOf(j.name) === k);
            return js.length > 0 && js.every((j) => j.conclusion === "success" || j.conclusion === "failure") && !js.some((j) => (j.failed ?? []).includes(t));
          });
          if (later) events.push({ test: t, kind: k, sha, failedIn: list[i].url ?? String(list[i].id), passedIn: later.url ?? String(later.id), at: list[i].at });
        }
      }
    }
  }
  return events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.test.localeCompare(b.test));
}

/** Per test: all flakes in the runs read, and those within the window; those at or over the issue line. */
export function ledger(events, nowMs, { windowDays = FLAKE_WINDOW_DAYS, issueAt = FLAKE_ISSUE_COUNT } = {}) {
  const rows = {};
  for (const e of events) {
    const r = (rows[e.test] ??= { test: e.test, kinds: new Set(), total: 0, recent: 0, last: null, runs: [] });
    r.kinds.add(e.kind);
    r.total += 1;
    if (nowMs - Date.parse(e.at) <= windowDays * 86_400_000) r.recent += 1;
    if (!r.last || Date.parse(e.at) > Date.parse(r.last)) r.last = e.at;
    r.runs.push(e.failedIn);
  }
  const list = Object.values(rows)
    .map((r) => ({ ...r, kinds: [...r.kinds].sort() }))
    .sort((a, b) => b.recent - a.recent || b.total - a.total || a.test.localeCompare(b.test));
  return { rows: list, alarm: list.filter((r) => r.recent >= issueAt) };
}

/** The run summary. */
export function ledgerMarkdown(l, { runsRead, from, to, windowDays = FLAKE_WINDOW_DAYS, issueAt = FLAKE_ISSUE_COUNT }) {
  const cell = (s) => String(s).replace(/\|/g, "\\|").replace(/\n/g, " ");
  const lines = [`## Flaky tests: ${l.rows.length ? `${l.rows.length} test${l.rows.length === 1 ? "" : "s"} failed and then passed on the same commit` : "none"}`, ""];
  lines.push(`Read the last ${runsRead} CI runs (${from ?? "?"} to ${to ?? "?"}), every attempt. A flake is a test that failed and then passed on the same commit in the same kind of job. ${issueAt} or more flakes of one test within ${windowDays} days opens an issue.`);
  if (l.rows.length) {
    lines.push("", `| Test | Flakes (last ${windowDays} days) | Flakes (all read) | Job | Last | Failed in |`, "|---|---|---|---|---|---|");
    for (const r of l.rows) lines.push(`| ${cell(r.test)} | ${r.recent} | ${r.total} | ${r.kinds.join(", ")} | ${String(r.last).slice(0, 16).replace("T", " ")} | ${r.runs.slice(-3).join(" ")} |`);
  }
  if (l.alarm.length) lines.push("", `**${l.alarm.length} test${l.alarm.length === 1 ? "" : "s"} at or over ${issueAt} flakes in ${windowDays} days**: ${l.alarm.map((r) => cell(r.test)).join("; ")}.`);
  return lines.join("\n") + "\n";
}

/** The issue's words (the repository is public: test names and run links only). */
export function issueBody(l, runUrl) {
  return [
    `These tests failed and then passed on the same commit ${FLAKE_ISSUE_COUNT} or more times in ${FLAKE_WINDOW_DAYS} days (nightly flaky-test ledger${runUrl ? `, ${runUrl}` : ""}):`,
    "",
    ...l.alarm.map((r) => `- ${r.test}: ${r.recent} in ${FLAKE_WINDOW_DAYS} days (${r.kinds.join(", ")}); failed in ${r.runs.slice(-3).join(" ")}`),
    "",
    "A flaky test can turn any run red, and every failed run e-mails the owner: fix the test (a fixed date, a timer, an order it relies on) or the code under it. Close this issue when fixed; the next night opens a new one if it flakes again.",
  ].join("\n");
}
