// The nightly reconciliation's issues (pipeline4, .github/workflows/reconcile.yml). Reads the site's answer to
// /api/collect?only=reconcile (saved by the workflow), prints the summary, and opens ONE GitHub issue for each kind of
// figure that is apart past its tolerance and has no open issue yet ("Reconcile: <label>"); a kind with an open issue
// gets nothing new, so the owner hears once per kind, not every night. The job stays green when figures disagree (the
// issue and Data status carry it); it fails only when the answer could not be read.
//   node scripts/reconcile-issues.mjs reconcile.json        (GH_TOKEN and GITHUB_REPOSITORY set: opens issues)
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const titleOf = (k) => `Reconcile: ${k.label}`;

/** The kinds apart past their tolerance whose issue is not open yet. Pure. */
export function newKinds(view, openTitles) {
  const open = new Set(openTitles);
  return (view?.kinds ?? []).filter((k) => k.apart > 0 && !open.has(titleOf(k)));
}

const pct = (x) => `${(x * 100).toFixed(2)}%`;

/** The issue body for one kind: what is compared, the tolerance, and the widest disagreements with every copy. Pure. */
export function bodyOf(view, k, runUrl = "") {
  const fmt = (v) => (k.kind === "day-change" || k.kind === "index-day-change" ? pct(v) : String(Math.round(v * 10000) / 10000));
  const lines = [
    `${k.label}: ${k.apart} of ${k.compared} apart by more than ${k.tolerance} (session ${view.day ?? "n/a"}, checked ${view.at}).`,
    "",
    "Each row is one subject and every stored copy of the figure. Read only from the site's own stores; no outside host asked.",
    "",
    "| subject | spread | copies |",
    "|---|---:|---|",
    ...k.top.map((a) => `| ${a.subject} | ${k.kind === "day-change" || k.kind === "index-day-change" ? `${(a.spread * 100).toFixed(2)} pts` : pct(a.spread)} | ${a.copies.map((c) => `${c.where} ${fmt(c.value)}`).join("; ")} |`),
    "",
    "Close this issue when the cause is fixed; the next run opens a new one if the kind is apart again.",
  ];
  if (runUrl) lines.push("", `Run: ${runUrl}`);
  return lines.join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const view = JSON.parse(readFileSync(process.argv[2], "utf8"));
  if (!view || !Array.isArray(view.kinds)) {
    console.log("The answer holds no reconciliation.");
    process.exit(1);
  }
  for (const k of view.kinds) console.log(`${k.kind}: ${k.compared} compared, ${k.apart} apart (${k.tolerance})`);
  for (const n of view.notes ?? []) console.log(`note: ${n}`);
  const repo = process.env.GITHUB_REPOSITORY;
  if (!repo || !process.env.GH_TOKEN) process.exit(0);
  const open = JSON.parse(execFileSync("gh", ["issue", "list", "-R", repo, "--state", "open", "--search", "\"Reconcile:\" in:title", "--json", "title", "-L", "100"], { encoding: "utf8" })).map((i) => i.title);
  for (const k of newKinds(view, open)) {
    writeFileSync("body.md", bodyOf(view, k, process.env.RUN_URL ?? ""));
    execFileSync("gh", ["issue", "create", "-R", repo, "--title", titleOf(k), "--body-file", "body.md"], { stdio: "inherit" });
    console.log(`opened: ${titleOf(k)}`);
  }
}
