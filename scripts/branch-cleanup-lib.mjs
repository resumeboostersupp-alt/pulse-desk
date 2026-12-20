// Which builder branches the weekly clean-up removes (cicd4, 2026-12-20: 102 builder/* branches on GitHub). Pure:
// tested in branch-cleanup.test.mjs; scripts/branch-cleanup.mjs reads git and GitHub and acts.
//
// A branch is removed only when all of these hold:
//  - its name starts with builder/ and it is not builder/integrator (never removed, whatever its state);
//  - its work is already in main: its tip is an ancestor of main; or every commit it has that main has not landed in
//    main as the same commit (same author time to the second and same subject line: integrators land a builder's work
//    with `git am`, which gives new commit ids but keeps both; 98 of the 104 builder branches on 2026-12-20); or every
//    such commit is patch-for-patch in main (`git cherry`);
//  - its tip commit is older than IDLE_DAYS (no commit for 7 days);
//  - no open pull request comes from it.
// Anything else is kept, with the reason. At most MAX_DELETES go in one run (the rest wait a week), so a fault in this
// rule cannot empty the repository in one go; every deleted branch's tip id is listed, so any can be pushed back.

export const PREFIX = "builder/";
export const NEVER = Object.freeze(["builder/integrator"]);
export const IDLE_DAYS = 7;
export const MAX_DELETES = 120;

/**
 * branches: [{ name, sha, committedAt (ISO), inMain: "ancestor" | "landed" | "patches" | false }]; openHeads: names with an open
 * pull request. Returns { remove: [{ name, sha, committedAt, inMain, idleDays }], keep: [{ name, why }], later: [...] }.
 */
export function cleanupPlan(branches, { nowMs, openHeads = [], idleDays = IDLE_DAYS, max = MAX_DELETES } = {}) {
  const open = new Set(openHeads);
  const remove = [];
  const keep = [];
  for (const b of Array.isArray(branches) ? branches : []) {
    if (!b || typeof b.name !== "string") continue;
    if (!b.name.startsWith(PREFIX)) continue; // only builder branches are ever looked at
    const idle = Number.isFinite(Date.parse(b.committedAt)) ? (nowMs - Date.parse(b.committedAt)) / 86_400_000 : null;
    const why = NEVER.includes(b.name)
      ? "never removed"
      : !/^[0-9a-f]{40}$/.test(String(b.sha ?? ""))
        ? "no readable tip"
        : open.has(b.name)
          ? "has an open pull request"
          : !b.inMain
            ? "has work main does not have"
            : idle == null
              ? "no readable commit date"
              : idle < idleDays
                ? `last commit ${idle.toFixed(1)} days ago (under ${idleDays})`
                : null;
    if (why) keep.push({ name: b.name, why, ...(b.inMain && idle != null && idle < idleDays && !NEVER.includes(b.name) && !open.has(b.name) ? { eligibleFrom: new Date(Date.parse(b.committedAt) + idleDays * 86_400_000).toISOString().slice(0, 10) } : {}) });
    else remove.push({ name: b.name, sha: b.sha, committedAt: b.committedAt, inMain: b.inMain, idleDays: Math.floor(idle) });
  }
  remove.sort((a, b) => Date.parse(a.committedAt) - Date.parse(b.committedAt) || a.name.localeCompare(b.name));
  keep.sort((a, b) => a.name.localeCompare(b.name));
  return { remove: remove.slice(0, max), later: remove.slice(max), keep };
}

/**
 * Whether every commit of a branch that main has not (`git log --format=%aI%x09%s main..tip` lines) landed in main as
 * the same commit (`git log --format=%aI%x09%s main` lines): same author time and subject. No commit of its own: true.
 */
export function landedInMain(branchLines, mainLines) {
  const have = mainLines instanceof Set ? mainLines : new Set(String(mainLines ?? "").split("\n").filter(Boolean));
  const own = (Array.isArray(branchLines) ? branchLines : String(branchLines ?? "").split("\n")).filter(Boolean);
  return own.every((l) => have.has(l));
}

/** Reads `git cherry <main> <tip>` output: in main when no line starts with "+" (every commit has an equivalent). */
export function cherryInMain(out) {
  return !String(out ?? "")
    .split("\n")
    .some((l) => l.startsWith("+"));
}

/** The run summary (markdown). */
export function summaryMarkdown(plan, { dryRun, deleted = [], failed = [], total }) {
  const lines = [`## Builder branch clean-up${dryRun ? " (dry run: nothing deleted)" : ""}`, ""];
  lines.push(`${total} builder branches read; ${plan.remove.length} ${dryRun ? "would be deleted" : "to delete"}, ${plan.keep.length} kept${plan.later.length ? `, ${plan.later.length} more next week (at most ${MAX_DELETES} a run)` : ""}.`);
  if (!dryRun) lines.push(`Deleted ${deleted.length}${failed.length ? `; ${failed.length} could not be deleted` : ""}. Any can be restored: \`git push origin <tip>:refs/heads/<name>\`.`);
  const rows = (title, list) => {
    if (!list.length) return;
    lines.push("", `### ${title} (${list.length})`, "", "| Branch | Tip | Last commit | In main by |", "|---|---|---|---|");
    for (const r of list) lines.push(`| ${r.name} | ${String(r.sha).slice(0, 12)} | ${String(r.committedAt).slice(0, 10)} (${r.idleDays} d) | ${{ ancestor: "ancestor", landed: "same commits (git am)", patches: "same patches" }[r.inMain] ?? r.inMain} |`);
  };
  rows(dryRun ? "Would delete" : "Deleted", dryRun ? plan.remove : plan.remove.filter((r) => deleted.includes(r.name)));
  if (failed.length) {
    lines.push("", `### Could not delete (${failed.length})`, "");
    for (const f of failed) lines.push(`- ${f.name}: ${f.error}`);
  }
  if (plan.keep.length) {
    const by = {};
    for (const k of plan.keep) (by[k.why.replace(/[\d.]+ days ago/, "N days ago")] ??= []).push(k.name);
    lines.push("", `### Kept (${plan.keep.length})`, "");
    for (const [why, names] of Object.entries(by)) lines.push(`- ${why}: ${names.length} (${names.slice(0, 40).join(", ")}${names.length > 40 ? ", …" : ""})`);
    const soon = {};
    for (const k of plan.keep) if (k.eligibleFrom) soon[k.eligibleFrom] = (soon[k.eligibleFrom] ?? 0) + 1;
    const days = Object.entries(soon).sort();
    if (days.length) lines.push("", `Already in main, kept only for the 7 days: ${days.map(([d, n]) => `${n} from ${d}`).join(", ")}.`);
  }
  return lines.join("\n") + "\n";
}
