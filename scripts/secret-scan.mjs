// Fails when the lines a push adds carry a secret's shape (rules: scripts/secret-scan-lib.mjs). Run by CI:
//   node scripts/secret-scan.mjs <base commit>      (CI passes the push's "before" commit, or main's merge base)
// Prints file, line and kind only, never the value.
import { execFileSync } from "node:child_process";
import { scanDiff } from "./secret-scan-lib.mjs";

const base = process.argv[2];
const zero = /^0+$/;
let from = base && !zero.test(base) ? base : "";
const git = (args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
if (from) {
  try {
    git(["cat-file", "-e", `${from}^{commit}`]);
  } catch {
    from = "";
  }
}
if (!from) {
  try {
    from = git(["merge-base", "HEAD", "refs/remotes/origin/main"]).trim();
  } catch {
    from = "HEAD~1";
  }
}
const diff = git(["diff", "-U0", "--no-color", "--no-ext-diff", "--diff-filter=AM", from, "HEAD"]);
const found = scanDiff(diff);
console.log(`secret scan: lines added since ${from.slice(0, 7)} read; ${found.length} finding(s).`);
for (const f of found) console.log(`  ${f.file}:${f.line} ${f.id} (${f.hint})`);
if (found.length) {
  console.log("Remove the value (keep only its NAME and read it from the environment), and if it was real, revoke it: it is public now. A made-up test value may carry `secret-scan: ignore` on its line.");
  process.exit(1);
}
