// cause3: draws, by lot, stock-sessions of the main list on which a company's own news paper could first move the stock and no
// results paper could: 1,000 for each open year (register 2026-12-30-cause3-companies-own-words, "lotOfPapers"). It reads the
// main list and the filing days, no price of the day itself or after. Prints counts; writes "N ABC 2026-05-04" lines.
//   node --max-old-space-size=2600 --experimental-strip-types scripts/cause3-lot.mjs <list dir> <days dir> <out file>
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { closedDay } from "../src/lib/cause/papers.ts";
import * as L from "../src/lib/rise/like.ts";
import { READ } from "./cause3-count.mjs";
import { daysOf } from "./rise2-events.mjs";
import { readBoard } from "./rise2-list.mjs";

export const SEED = "cause3 lot 2026-12-30", A_YEAR = 1000, UNTIL = "2026-12-24", YEARS = ["2019", "2020", "2021", "2022", "2025", "2026"];
export const sha = (s) => createHash("sha256").update(s).digest("hex");
const no = (d) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
/** The first of each year's lines in the order of the lot. */
export function byLot(all, aYear = A_YEAR) {
  const left = new Map(YEARS.map((y) => [y, aYear])), out = [];
  for (const x of all.filter((z) => !closedDay(z.day) && z.day <= UNTIL).map((z) => ({ ...z, h: sha(`${SEED}|${z.s}|${z.day}`) })).sort((a, b) => (a.h < b.h ? -1 : 1))) {
    const y = x.day.slice(0, 4), n = left.get(y) ?? 0;
    if (n > 0) { left.set(y, n - 1); out.push(`N ${x.s} ${x.day}`); }
  }
  return out;
}
async function main([listDir, daysDir, out]) {
  const b = readBoard(listDir), days = b.days, row = new Map(b.syms.map((s, i) => [s, i])), numbers = days.map(no), all = [], held = {};
  for (const [s, x] of daysOf(daysDir)) {
    const i = row.get(s);
    if (i == null) continue;
    const at = new Map();
    for (const [n, k] of x.ev) {
      // the session a paper of day n could first move: that day, or the next one with trading
      let lo = 0, hi = numbers.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (numbers[m] < n) lo = m + 1; else hi = m; }
      if (lo < 1 || lo >= days.length) continue;
      (at.get(lo) ?? at.set(lo, new Set()).get(lo)).add(k);
    }
    for (const [t, kinds] of at) if (!kinds.has("earnings") && READ.some((k) => kinds.has(k)) && L.tradeable(b, i, t - 1)) all.push({ s, day: days[t] });
  }
  for (const x of all) if (!closedDay(x.day) && x.day <= UNTIL) held[x.day.slice(0, 4)] = (held[x.day.slice(0, 4)] ?? 0) + 1;
  const lines = byLot(all);
  writeFileSync(out, `${lines.join("\n")}\n`);
  console.log(JSON.stringify({ stockSessionsWithSuchAPaper: held, drawn: lines.length }));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main(process.argv.slice(2));
