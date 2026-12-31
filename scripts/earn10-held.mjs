// earn10: how many kept report sentences on this computer name another listed company (research/earn/round10.md, section 3). Reads a copy
// of the site's own search answers (one company a line, outside the repository) and prints counts; --show prints what was found, for
// reading here only. No request.   node --experimental-strip-types scripts/earn10-held.mjs <copy.jsonl> [--show]
import { readFileSync } from "node:fs";
import { universe } from "../src/lib/universe-data.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";
import { counter, enough, nameList } from "../src/lib/trends/who-names.ts";

const [file, show] = process.argv.slice(2), plain = (s) => s.trim().toUpperCase().replace(/[-/]/g, ".");
const c = counter(nameList([...universe.markets, ...cheapUniverse.markets].map((m) => [plain(m.s), m.n ?? ""])));
const companies = new Set(); let reports = 0;
for (const line of readFileSync(file, "utf8").split("\n").filter(Boolean)) {
  const j = JSON.parse(line); companies.add(j.cik);
  for (const r of j.rows) {
    if (/^202[34]/.test(r.filed) || !r.said.length) continue;
    reports++;
    for (const x of r.said) { const h = c.add(plain(j.s), x.text); if (h && show) console.log(`${j.s} | ${h.named.map((n) => n.name).join("/")} | ${h.ties.join()} | ${x.text.slice(Math.max(0, h.named[0].at - 90), h.named[0].at + 110)}`); }
  }
}
const count = c.done();
console.log(JSON.stringify({ companies: companies.size, reports, ...count, enough: enough(count) }));
