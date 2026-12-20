// Rebuilds scripts/test-timings.json (the time-balanced shard plan's input, scripts/test-shard.mjs) from one CI run's
// per-file times (cicd4, 2026-12-20). Each ci-tests shard keeps its times as an artifact test-timings-<shard>
// (scripts/test-timing-reporter.mjs). Run it after the suite's shape changes a lot (many files added or one grows):
//   node scripts/test-timings-update.mjs <CI run id>       (needs gh; writes the file, prints the shard totals)
// A file missing from the timings still runs: it counts as the median time until the next update.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Merges the reporter's per-shard JSON objects into { files: { path: ms } } (file-level time, whole ms, sorted). */
export function mergeTimings(objects, meta = {}) {
  const files = {};
  for (const o of objects) for (const [f, r] of Object.entries(o ?? {})) if (Number.isFinite(r?.fileMs)) files[f] = Math.max(files[f] ?? 0, Math.round(r.fileMs));
  return { ...meta, note: "Per-file test times (ms) from one CI run, for scripts/test-shard.mjs's time-balanced shards. Rebuild: node scripts/test-timings-update.mjs <run id>.", files: Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const id = process.argv[2];
  if (!/^\d+$/.test(id ?? "")) {
    console.error("usage: node scripts/test-timings-update.mjs <CI run id>");
    process.exit(2);
  }
  const repo = process.env.GITHUB_REPOSITORY || "resumeboostersupp-alt/pulse-desk";
  const dir = mkdtempSync(join(tmpdir(), "test-timings-"));
  execFileSync("gh", ["run", "download", id, "-R", repo, "-p", "test-timings-*", "-D", dir], { stdio: "inherit" });
  const objects = [];
  for (const sub of readdirSync(dir)) for (const f of readdirSync(join(dir, sub))) objects.push(JSON.parse(readFileSync(join(dir, sub, f), "utf8")));
  rmSync(dir, { recursive: true, force: true });
  const out = mergeTimings(objects, { run: Number(id) });
  writeFileSync(new URL("./test-timings.json", import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
  console.log(`${Object.keys(out.files).length} files written to scripts/test-timings.json`);
}
