// algo25: what a live test of a college basketball rating could show this season. Arithmetic only: no network, no price, no
// result. Reads counts.json (this round's counts) and committed files; writes power.json.
//   node --experimental-strip-types research/algo25/power.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { compute } from "../../scripts/m6-register-fdr.mjs";
import { bh, family, holm } from "../../scripts/edge-ledger.mjs";
import { verdictFor } from "../../src/lib/test-ledger.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const counts = JSON.parse(readFileSync(`${ROOT}research/algo25/counts.json`, "utf8"));
const LAST = "2026-12-30-rise5-crash-rebounds"; // the register as this round found it
const all = JSON.parse(readFileSync(`${ROOT}research/register.json`, "utf8")).entries.filter((e) => e?.id);
const entries = all.slice(0, all.findIndex((e) => e.id === LAST) + 1);
const verdicts = new Map();
for (const e of entries) verdicts.set(e.id, await verdictFor(e.id, entries).then((v) => v.verdict, () => "see results file"));
const reg = compute(entries, verdicts, await family(), bh, holm);
const ranks = reg.bhSurvivors.length + 1;

// The games left, from the full weeks counted (Monday to Sunday, 2026-11-30 to 12-20). The calendar is general knowledge of a
// college season and not stored data: about nine full weeks from January 5, one week of conference tournaments at the same
// pace, then about 100 games in the national tournaments.
const full = ["2026-11-30", "2026-12-07", "2026-12-14"].map((w) => counts.weeks[w]);
const avg = (k) => full.reduce((a, w) => a + w[k], 0) / full.length;
const share = avg("priced") / avg("past");
const most = Math.max(...full.map((w) => w.past));
const round = (x) => Math.round(x / 10) * 10;
const planned = {
  firstDay: "2027-01-05", listedAWeek: Math.round(avg("past")), pricedAWeek: Math.round(avg("priced")), pricedShare: +share.toFixed(2),
  low: round(avg("priced") * 9), middle: round(avg("priced") * 10 + 100 * share), high: round((most * 10 + 100) * share), everyGamePriced: round(most * 10 + 100),
};
const scenarios = [planned.low, planned.middle, planned.high, planned.everyGamePriced];

const phi = (x) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
/** Upper tail of the normal, by Simpson's rule. */
const tail = (z) => { const n = 2000, b = Math.max(z, 0) + 10, h = (b - z) / n; let s = phi(z) + phi(b); for (let i = 1; i < n; i += 1) s += phi(z + i * h) * (i % 2 ? 4 : 2); return s * h / 3; };
const zOf = (p) => { let lo = 0, hi = 8; for (let i = 0; i < 80; i += 1) { const m = (lo + hi) / 2; if (tail(m) > p) lo = m; else hi = m; } return (lo + hi) / 2; };

/**
 * The chance of a pass: whole t at or over z, and both halves above 0. `gap`: how far our chance sits from the price
 * (root mean square). `right`: how much of that gap is true (1: we are right and the price is wrong; 0.5: the truth lies
 * halfway, and neither is better). Gain in squared error a game = gap^2 (2 right - 1), spread about 2 gap sqrt(p(1-p)).
 */
function chance(n, gap, right, z, pq) {
  const t = Math.sqrt(n) * gap * (2 * right - 1) / (2 * Math.sqrt(pq));
  const each = t / Math.SQRT2; // each half's own t; whole t = (a + b) / sqrt 2
  const step = 0.02;
  let s = 0;
  for (let a = step / 2; a < each + 9; a += step) s += phi(a - each) * step * tail(Math.max(0, z * Math.SQRT2 - a) - each);
  return { t: +t.toFixed(2), pass: +s.toFixed(3) };
}

const pq = counts.priced.meanPriceTimesRest;
const plain = zOf(0.025), corrected = zOf(0.05 * ranks / reg.m);
const table = [];
for (const n of scenarios) for (const gap of [0.0475, 0.07, 0.1]) for (const right of [0.5, 0.75, 1])
  table.push({ games: n, gapPoints: +(gap * 100).toFixed(2), shareOfGapThatIsTrue: right, plainBar: chance(n, gap, right, plain, pq), wholeRegister: chance(n, gap, right, corrected, pq) });
/** Games for an 80% chance at the plain and the corrected bar, by search. */
const need = (gap, right, z) => { for (let n = 100; n < 200_000; n += 100) if (chance(n, gap, right, z, pq).pass >= 0.8) return n; return null; };
const out = {
  note: "Arithmetic from counts; games taken as independent, which flatters the test.",
  planned,
  register: { entries: entries.length, lastEntry: LAST, cells: reg.m, bestSoFar: ranks - 1, pNeeded: 0.05 * ranks / reg.m },
  bars: { plain: +plain.toFixed(2), wholeRegister: +corrected.toFixed(2) }, meanPriceTimesRest: pq, table,
  gamesForEightyInHundred: [0.0475, 0.07, 0.1].flatMap((gap) => [0.75, 1].map((right) => ({ gapPoints: +(gap * 100).toFixed(2), shareOfGapThatIsTrue: right, plain: need(gap, right, plain), wholeRegister: need(gap, right, corrected) }))),
};
writeFileSync(`${ROOT}research/algo25/power.json`, `${JSON.stringify(out, null, 1)}\n`);
console.log(JSON.stringify(out));
