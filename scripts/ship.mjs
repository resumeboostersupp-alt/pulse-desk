// Ships a release commit to main (cicd4, 2026-12-20): the integrator's steps, in scripts/ship-lib.mjs (tested).
//   node scripts/ship.mjs <commit> [--pages "/,/?tab=today"] [--dry-run]
// Run from a checkout of the repository with push access (the integrator's worktree). Uses only git, gh and curl;
// reads no secret. Exit 0 shipped and checked, 1 refused or a check failed (the reason is printed), 2 bad usage.
import { execFileSync } from "node:child_process";
import { ship, parsePages, ShipRefused } from "./ship-lib.mjs";

const args = process.argv.slice(2);
const sha = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--pages");
if (!sha) {
  console.error('usage: node scripts/ship.mjs <commit> [--pages "/,/?tab=today"] [--dry-run]');
  process.exit(2);
}
const at = args.indexOf("--pages");
const run = (cmd, a) => execFileSync(cmd, a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 16 * 1024 * 1024 });
const stamp = () => new Date().toISOString().slice(11, 19);
try {
  const r = await ship({ sha, run, sleep: (ms) => new Promise((ok) => setTimeout(ok, ms)), log: (l) => console.log(`${stamp()} ${l}`), pages: parsePages(at >= 0 ? args[at + 1] : ""), dryRun: args.includes("--dry-run") });
  console.log(`${stamp()} ${r.dryRun ? "dry run done: nothing pushed" : `shipped ${r.live.slice(0, 8)} (CI run ${r.ciRun})`}`);
} catch (e) {
  console.error(`${stamp()} ${e instanceof ShipRefused ? "REFUSED" : "FAILED"}: ${String(e?.stderr ?? "").trim() || e.message}`);
  process.exit(1);
}
