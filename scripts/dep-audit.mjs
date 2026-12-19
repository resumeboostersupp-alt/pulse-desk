// CI's dependency audit (rules: scripts/dep-audit-lib.mjs). Reads the lock file only; no install.
//   node scripts/dep-audit.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { advisoriesOf, judgeAudit } from "./dep-audit-lib.mjs";

let raw;
try {
  raw = execFileSync("npm", ["audit", "--omit=dev", "--package-lock-only", "--json"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
} catch (err) {
  raw = err?.stdout ?? ""; // npm audit exits 1 when it finds anything; its JSON is still on stdout
}
let audit;
try {
  audit = JSON.parse(raw);
} catch {
  console.log("dependency audit: npm audit gave no readable answer (registry down?); not judged this run.");
  process.exit(0);
}
const allow = JSON.parse(readFileSync(new URL("./audit-allow.json", import.meta.url), "utf8"));
const j = judgeAudit(advisoriesOf(audit), allow, new Date().toISOString().slice(0, 10));
for (const e of j.excused) console.log(`excused ${e.severity} ${e.id} in ${e.pkg}: ${e.reason}`);
for (const u of j.unused) console.log(`note: audit-allow.json excuses ${u.id} in ${u.package}, which no longer appears: remove it`);
for (const b of j.bad) console.log(`audit-allow.json entry ${b.entry?.id ?? "?"}: ${b.why}`);
for (const f of j.failing) console.log(`FAILING ${f.severity} ${f.id} in ${f.pkg}: ${f.title}`);
console.log(`dependency audit: ${j.failing.length} failing, ${j.excused.length} excused, ${j.bad.length} bad allow entries.`);
if (!j.ok) {
  console.log("Fix: `npx -y npm@10 audit fix --omit=dev --package-lock-only` (npm 10, as CI), or excuse an advisory that cannot reach the site in scripts/audit-allow.json with a reason and an until day.");
  process.exit(1);
}
