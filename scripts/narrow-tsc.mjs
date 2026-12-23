// weak1 (W5, 2026-12-23): a narrow typecheck of the TypeScript files this branch changed, tests included, before a
// push. Round after round a red CI run came from a type error in a test file that only the full typecheck read (the
// owner is e-mailed for each red run), and the full typecheck is too heavy to run on the builders' machine.
//   node scripts/narrow-tsc.mjs [base]      base defaults to refs/remotes/origin/main; exits with tsc's code
// Waits while another typecheck runs (one at a time on the machine), runs under nice, and removes its tsconfig after.
// To run it before every push from a worktree: `git config --worktree core.hooksPath scripts/hooks` is NOT done for
// you (it writes git config); call it by hand or from your own hook (scripts/hooks/pre-push is ready to use).
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { changedTsFiles, narrowConfig } from "./narrow-tsc-lib.mjs";

const base = process.argv[2] || "refs/remotes/origin/main";
const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const nameStatus = execFileSync("git", ["diff", "--name-status", `${base}...HEAD`], { cwd: root, encoding: "utf8" })
  + execFileSync("git", ["diff", "--name-status", "HEAD"], { cwd: root, encoding: "utf8" });
const files = changedTsFiles(nameStatus).filter((f) => existsSync(join(root, f)));
if (!files.length) {
  console.log("narrow tsc: no TypeScript file changed against " + base);
  process.exit(0);
}
const busy = () => {
  const r = spawnSync("ps", ["-axo", "args"], { encoding: "utf8" });
  return (r.stdout ?? "").split("\n").some((l) => /node .*tsc/.test(l) && !l.includes("narrow-tsc"));
};
for (let i = 0; busy() && i < 60; i++) {
  if (i === 0) console.log("narrow tsc: another typecheck is running; waiting (one at a time)");
  spawnSync("sleep", ["10"]);
}
const cfg = join(root, `.tsconfig.narrow-${process.pid}.json`);
writeFileSync(cfg, JSON.stringify(narrowConfig(files), null, 1));
console.log(`narrow tsc: ${files.length} file${files.length === 1 ? "" : "s"}: ${files.join(", ")}`);
let code = 1;
try {
  const r = spawnSync("nice", ["-n", "10", process.execPath, "--max-old-space-size=8192", join(root, "node_modules/typescript/bin/tsc"), "--noEmit", "-p", cfg], { cwd: root, stdio: "inherit" });
  code = r.status ?? 1;
} finally {
  unlinkSync(cfg);
}
console.log(`narrow tsc: exit ${code}`);
process.exit(code);
