// Judges every migration file numbered FIRST_CHECKED or later (rules: scripts/migration-safety-lib.mjs) and exits 1
// when one is refused. Run by CI on every push (.github/workflows/ci.yml), before the build that would apply it.
//   node scripts/migration-safety.mjs
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { FIRST_CHECKED, judgeMigration } from "./migration-safety-lib.mjs";

const dir = new URL("../migrations/", import.meta.url).pathname;
let checked = 0;
let refused = 0;
for (const name of readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) {
  const j = judgeMigration(name, readFileSync(join(dir, name), "utf8"));
  if (!j.checked) continue;
  checked++;
  for (const a of j.allowed) console.log(`${name}: ${a.rule} on ${a.table} let through by its comment: ${a.reason}`);
  for (const f of j.refused) {
    refused++;
    console.log(`${name}: REFUSED (${f.rule} on ${f.table}) ${f.text}\n    ${f.statement}`);
  }
}
console.log(`migration safety: ${checked} file(s) from ${String(FIRST_CHECKED).padStart(4, "0")} on checked, ${refused} refused.`);
if (refused) {
  console.log("A refused statement must be made additive, or, when its lock was weighed, let through by a comment in the same file: -- migration-safety: allow <rule> on <table>: <reason>");
  process.exit(1);
}
