// What is red on main, by name (cicd5 5; rules in ci-red-lib.mjs). Reads GitHub through gh, changes nothing.
//   node scripts/ci-red.mjs          prints each red; exit 1 when there is one, 0 when none, 2 when GitHub could not be read
//   node scripts/ci-red.mjs --note   prints one line for the site's run list, or nothing; always exits 0
import { execFileSync } from "node:child_process";
import { readMainReds, redLine } from "./ci-red-lib.mjs";
import { runRetry } from "./net-retry.mjs";

const repo = process.env.GITHUB_REPOSITORY || "resumeboostersupp-alt/pulse-desk";
const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
const gh = (path) => runRetry(run, "gh", ["api", `repos/${repo}${path}`]);
const note = process.argv.includes("--note");
try {
  const reds = await readMainReds({
    runs: async () => JSON.parse(await gh("/actions/workflows/ci.yml/runs?branch=main&status=completed&per_page=30")).workflow_runs,
    jobs: async (id) => JSON.parse(await gh(`/actions/runs/${id}/jobs?per_page=100`)).jobs,
    log: async (id) => gh(`/actions/jobs/${id}/logs`),
  });
  if (note) console.log(reds.map((r) => `${r.kind}: ${r.tests.slice(0, 3).join("; ")}`).join(" | ").replace(/\s+/g, " ").slice(0, 280));
  else {
    console.log(reds.length ? reds.map(redLine).join("\n") : "main is green");
    process.exitCode = reds.length ? 1 : 0;
  }
} catch (e) {
  console.error(`main's checks could not be read: ${String(e?.stderr || e?.message || e).trim().slice(0, 200)}`);
  process.exitCode = note ? 0 : 2;
}
