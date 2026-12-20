// The weekly full-history secret scan (cicd2 5, CI/CD audit 2 item 7, 2026-12-20). CI's secret scan reads the lines one
// push adds; this reads every line ever added on every branch GitHub holds (git log -p --remotes=origin), with the
// same rules (scripts/secret-scan-lib.mjs), and fails on any finding that scripts/secret-history-known.json does not
// already excuse (kind, file and count). Run by .github/workflows/secret-history.yml (weekly and by hand), whose
// failure the upkeep turns into a red item and an issue. Prints kind, file and count only, never a value.
//   node scripts/secret-history.mjs [git log revision arguments, default --remotes=origin]
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { scanDiff } from "./secret-scan-lib.mjs";

/** The findings over the known counts, by "kind file" key. */
export function newFindings(found, known) {
  const counts = new Map();
  for (const f of found) counts.set(`${f.id} ${f.file}`, (counts.get(`${f.id} ${f.file}`) ?? 0) + 1);
  return [...counts].filter(([k, n]) => n > (Number(known?.[k]) || 0)).map(([key, n]) => ({ key, n, known: Number(known?.[key]) || 0 }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const revs = process.argv.slice(2);
  const diff = execFileSync("git", ["log", "-p", "-U0", "--no-color", "--no-ext-diff", "--diff-filter=AM", "--format=", ...(revs.length ? revs : ["--remotes=origin"])], { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 * 1024 });
  const found = scanDiff(diff);
  const known = JSON.parse(readFileSync(new URL("./secret-history-known.json", import.meta.url), "utf8")).known ?? {};
  const fresh = newFindings(found, known);
  console.log(`full-history secret scan: ${Math.round(diff.length / 1e6)} MB of added lines read; ${found.length} finding(s), ${fresh.length} not already known.`);
  for (const f of fresh) console.log(`  NEW ${f.key}: ${f.n} (known ${f.known})`);
  if (fresh.length) {
    console.log("Find it with: git log -p --remotes=origin -S '<the first characters>' -- <file>. If it is real, revoke it at once (it is public). Then mark a made-up value `secret-scan: ignore`, or add the finding to scripts/secret-history-known.json with the reason.");
    process.exit(1);
  }
}
