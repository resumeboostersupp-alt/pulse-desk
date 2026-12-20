// The weekly builder-branch clean-up (cicd4, 2026-12-20; .github/workflows/branch-cleanup.yml). Reads every builder/*
// branch from the checkout (fetch-depth 0), decides with branch-cleanup-lib.mjs, and deletes through the GitHub API
// unless DRY_RUN is "true". Writes the list to the run summary and branch-cleanup.json.
//   DRY_RUN=true GITHUB_REPOSITORY=owner/repo node scripts/branch-cleanup.mjs
// Needs: git (a full clone), gh (GH_TOKEN). Never pushes; never touches a branch outside builder/.
import { execFileSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { cleanupPlan, cherryInMain, landedInMain, summaryMarkdown, PREFIX } from "./branch-cleanup-lib.mjs";

const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const repo = process.env.GITHUB_REPOSITORY;
const dryRun = process.env.DRY_RUN !== "false";
const main = process.env.MAIN_REF || "refs/remotes/origin/main";
if (!repo) throw new Error("GITHUB_REPOSITORY is not set");

const refs = git("for-each-ref", `refs/remotes/origin/${PREFIX}`, "--format=%(refname:strip=3)\t%(objectname)\t%(committerdate:iso-strict)")
  .trim()
  .split("\n")
  .filter(Boolean)
  .map((l) => {
    const [name, sha, committedAt] = l.split("\t");
    return { name, sha, committedAt };
  });

const mainCommits = new Set(git("log", "--format=%aI%x09%s", main).split("\n").filter(Boolean));
for (const b of refs) {
  let inMain = false;
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", b.sha, main]);
    inMain = "ancestor";
  } catch {
    try {
      if (landedInMain(git("log", "--format=%aI%x09%s", `${main}..${b.sha}`), mainCommits)) inMain = "landed";
      else if (cherryInMain(git("cherry", main, b.sha))) inMain = "patches";
    } catch {
      inMain = false; // unreadable: kept
    }
  }
  b.inMain = inMain;
}

const openHeads = execFileSync("gh", ["api", `repos/${repo}/pulls?state=open&per_page=100`, "--paginate", "-q", ".[] | select(.head.repo.full_name == .base.repo.full_name) | .head.ref"], { encoding: "utf8" })
  .split("\n")
  .map((s) => s.trim())
  .filter(Boolean);
const plan = cleanupPlan(refs, { nowMs: Date.now(), openHeads });
const deleted = [];
const failed = [];
if (!dryRun) {
  for (const r of plan.remove) {
    try {
      execFileSync("gh", ["api", "-X", "DELETE", `repos/${repo}/git/refs/heads/${r.name.split("/").map(encodeURIComponent).join("/")}`], { stdio: ["ignore", "ignore", "pipe"] });
      deleted.push(r.name);
      console.log(`deleted ${r.name} (tip ${r.sha})`);
    } catch (e) {
      failed.push({ name: r.name, error: String(e?.stderr ?? e?.message ?? e).trim().split("\n")[0].slice(0, 160) });
    }
  }
}
const md = summaryMarkdown(plan, { dryRun, deleted, failed, total: refs.length });
console.log(md);
writeFileSync("branch-cleanup.json", JSON.stringify({ at: new Date().toISOString(), dryRun, total: refs.length, remove: plan.remove, later: plan.later, keep: plan.keep, deleted, failed }, null, 1));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
process.exitCode = failed.length ? 1 : 0;
