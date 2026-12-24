// CI's dependency audit (rules: scripts/dep-audit-lib.mjs). Reads the lock file only; no install.
//   node scripts/dep-audit.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { advisoriesOf, judgeAudit } from "./dep-audit-lib.mjs";

// cicd2: three tries 20 s apart, then the run FAILS. It used to pass unjudged when npm audit gave no JSON, so a registry
// outage, or an npm change in its output, left every release unaudited with a green check.
const readAudit = () => {
  let raw;
  try {
    raw = execFileSync("npm", ["audit", "--omit=dev", "--package-lock-only", "--json"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  } catch (err) {
    raw = err?.stdout ?? ""; // npm audit exits 1 when it finds anything; its JSON is still on stdout
  }
  try {
    const j = JSON.parse(raw);
    return j && typeof j === "object" && !j.error && j.vulnerabilities && typeof j.vulnerabilities === "object" ? j : null;
  } catch {
    return null;
  }
};
let audit = null;
for (let i = 1; i <= 3 && !audit; i++) {
  audit = readAudit();
  if (!audit && i < 3) {
    console.log(`dependency audit: try ${i} gave no readable answer; trying again in 20 s.`);
    execFileSync("sleep", ["20"]);
  }
}
if (!audit) {
  console.log("dependency audit: npm audit gave no readable answer in 3 tries (registry down?); FAILING, so an unaudited release is never green. Run CI again when the registry answers.");
  process.exit(1);
}
const allow = JSON.parse(readFileSync(new URL("./audit-allow.json", import.meta.url), "utf8"));
const j = judgeAudit(advisoriesOf(audit), allow, new Date().toISOString().slice(0, 10));
for (const e of j.excused) console.log(`excused ${e.severity} ${e.id} in ${e.pkg}: ${e.reason}`);
for (const u of j.unused) console.log(`note: audit-allow.json excuses ${u.id} in ${u.package}, which no longer appears: remove it`);
// weak5: an excuse within WARN_DAYS of its end is a warning on the run (not a failure), so it is weighed before it lapses.
for (const e of j.ending) console.log(`::warning title=Dependency audit::the excuse for ${e.id} in ${e.package} ends on ${e.until}: weigh it again in scripts/audit-allow.json before then, or every CI run fails from that day`);
for (const b of j.bad) console.log(`audit-allow.json entry ${b.entry?.id ?? "?"}: ${b.why}`);
for (const f of j.failing) console.log(`FAILING ${f.severity} ${f.id} in ${f.pkg}: ${f.title}`);
console.log(`dependency audit: ${j.failing.length} failing, ${j.excused.length} excused, ${j.bad.length} bad allow entries.`);
if (!j.ok) {
  console.log("Fix: `npx -y npm@10 audit fix --omit=dev --package-lock-only` (npm 10, as CI), or excuse an advisory that cannot reach the site in scripts/audit-allow.json with a reason and an until day.");
  process.exit(1);
}
