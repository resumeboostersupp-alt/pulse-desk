// @ts-check
// The deploy guard's rules (enterprise1, 2026-12-19; owner: "a post-deploy smoke on the new build automatically rolls
// back ... when hard findings appear"). Pure: the workflow step (scripts/deploy-guard.mjs) reads the reports and
// carries out what these functions decide.
//
// The live check fails on any hard finding, and one console error on one sub-tab is a hard finding: far too many to
// undo a deploy for. The guard rolls back only for BREAKAGE THE NEW BUILD BROUGHT:
//   - a page that does not load, answers an HTTP error, shows "Something went wrong", never starts, or draws almost
//     nothing (the BREAKING kinds below; not console noise, not a slow section);
//   - on a page that did NOT have that breakage in the last finished run of an EARLIER build (so a page that was
//     already broken, or an outside source being down for every build, never undoes a deploy);
//   - on Today (the first page anyone sees) or on at least MIN_NEW_PAGES pages;
//   - and still broken when those pages are loaded a second time a few minutes later (a flake does not undo a deploy).
// Only when all of that holds is the deploy rolled back; every other red stays the live check's ordinary failure.

/** Finding kinds that mean a page is broken for a reader (scripts/smoke-lib.mjs judgeLoad). */
export const BREAKING = new Set(["load", "status", "error-boundary", "not-started", "blank"]);
/** Newly broken pages (besides Today) that undo a deploy. */
export const MIN_NEW_PAGES = 3;
/** The label of the one issue the guard keeps (opened on a rollback or a held rollback, closed when a deploy passes). */
export const LABEL = "deploy-guard";

/** "today/top@wide" -> "today/top". */
export const targetOf = (where) => String(where ?? "").replace(/@[^@]*$/, "");

/** The targets with a breaking finding in a report's failing list (allowlisted findings are already out of it). */
export function brokenTargets(report) {
  const out = new Set();
  for (const f of report?.failing ?? []) if (BREAKING.has(f?.kind) && f?.where && f.where !== "run") out.add(targetOf(f.where));
  return out;
}

const short = (sha) => String(sha ?? "").slice(0, 7);

/**
 * First judgement, right after the live check of a new build.
 * @param {{ current: any, previous: any, expected: string | null }} input
 * @returns {{ verdict: "pass" | "watch" | "confirm", reason: string, newlyBroken: string[] }}
 *   pass: nothing new is broken; watch: something new is broken but not enough to undo the deploy (the live check's
 *   own red covers it); confirm: load these pages again, then call confirmJudge.
 */
export function firstJudge({ current, previous, expected }) {
  const build = current?.summary?.build ?? null;
  if (!expected) return { verdict: "pass", reason: "not a deploy (no commit to judge)", newlyBroken: [] };
  if (!current?.summary) return { verdict: "pass", reason: "the live check wrote no report", newlyBroken: [] };
  if (current.summary.buildMatched === false) return { verdict: "pass", reason: `the site never served ${short(expected)} (the live check's own red covers it)`, newlyBroken: [] };
  if (!previous?.summary) return { verdict: "pass", reason: "no earlier report to compare with", newlyBroken: [] };
  const prevBuild = previous.summary.build ?? null;
  if (prevBuild && build && String(prevBuild).slice(0, 7) === String(build).slice(0, 7)) return { verdict: "pass", reason: "the earlier report is of the same build", newlyBroken: [] };
  const before = brokenTargets(previous);
  const newlyBroken = [...brokenTargets(current)].filter((t) => !before.has(t)).sort();
  if (!newlyBroken.length) return { verdict: "pass", reason: "no page the earlier build drew is broken now", newlyBroken };
  const today = newlyBroken.some((t) => t === "today" || t.startsWith("today/"));
  if (!today && newlyBroken.length < MIN_NEW_PAGES) return { verdict: "watch", reason: `${newlyBroken.length} page(s) newly broken, under the ${MIN_NEW_PAGES} that undo a deploy`, newlyBroken };
  return { verdict: "confirm", reason: `${today ? "Today and " : ""}${newlyBroken.length} page(s) broken that the earlier build drew`, newlyBroken };
}

/**
 * Second judgement, after the newly broken pages were loaded again.
 * @param {{ newlyBroken: string[], again: any }} input  again: the second load's report (null when it did not run)
 * @returns {{ rollback: boolean, stillBroken: string[], reason: string }}
 */
export function confirmJudge({ newlyBroken, again }) {
  if (!again?.summary) return { rollback: false, stillBroken: [], reason: "the second load wrote no report; nothing undone" };
  const now = brokenTargets(again);
  const stillBroken = newlyBroken.filter((t) => now.has(t));
  const today = stillBroken.some((t) => t === "today" || t.startsWith("today/"));
  if (today || stillBroken.length >= MIN_NEW_PAGES) return { rollback: true, stillBroken, reason: `${stillBroken.length} page(s) still broken on the second load${today ? ", Today among them" : ""}` };
  return { rollback: false, stillBroken, reason: `only ${stillBroken.length} page(s) still broken on the second load: a flake, nothing undone` };
}

/** SMOKE_ONLY for the second load: the exact target ids (prefix match in smoke.mjs). */
export const onlyFor = (targets) => targets.join(",");

/**
 * The issue text. Plain words, no secret, nothing private: page ids and the commit.
 * @param {{ sha: string, stillBroken: string[], rolledBack: boolean, why: string, runUrl: string, nowIso: string }} a
 */
export function issueBody({ sha, stillBroken, rolledBack, why, runUrl, nowIso }) {
  const lines = [
    rolledBack
      ? `The deploy of ${short(sha)} broke pages the build before it drew, so the guard rolled production back to the previous deployment (${nowIso}).`
      : `The deploy of ${short(sha)} broke pages the build before it drew. It was NOT rolled back: ${why}.`,
    "",
    "Still broken on a second load:",
    ...stillBroken.slice(0, 30).map((t) => `- ${t}`),
    "",
    rolledBack
      ? "The site now serves the previous build. Vercel stops putting new deploys live after a rollback; the guard promotes the next deploy of main by itself (and judges it the same way). To undo the rollback by hand: Vercel dashboard, Deployments, the newest one, Promote."
      : "To undo it by hand: Vercel dashboard, Deployments, the deploy before this one, Instant Rollback; or revert the merge on main.",
    "",
    `This issue closes itself when a later deploy passes the guard. Live check run: ${runUrl || "(no link)"}`,
  ];
  return lines.join("\n");
}

export const issueTitle = (sha, rolledBack) => (rolledBack ? `Deploy guard: rolled back ${short(sha)}` : `Deploy guard: ${short(sha)} broke pages (not rolled back)`);

/**
 * Picks the deployment to promote: the newest production deployment of `sha` that is READY.
 * @param {Array<{ uid?: string, url?: string, state?: string, readyState?: string, meta?: Record<string, string>, created?: number }>} deployments
 * @param {string} sha
 */
export function deploymentOf(deployments, sha) {
  const want = String(sha ?? "").toLowerCase();
  if (want.length < 7) return null;
  return (
    [...(deployments ?? [])]
      .filter((d) => String(d?.meta?.githubCommitSha ?? "").toLowerCase().startsWith(want) && (d.readyState ?? d.state) === "READY")
      .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))[0] ?? null
  );
}
