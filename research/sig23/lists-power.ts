// sig23 items 2 and 3, planning only: could a test of the Explosive list or the Under $10 list against SPY, or an earlier
// look at the shown stock BUY, answer by 2027-12-31?
//   node --experimental-strip-types research/sig23/lists-power.ts <folder with the kept Yahoo daily files> > research/sig23/lists-power.json
// Part 1 reads kept daily closes up to 2026-12-01 for SPREADS ONLY (never a mean): how far two stand-in lists wander from
// SPY over 20 sessions. The files hold today's listings, so stocks that later stopped trading are missing: a real list
// wanders a little more. Part 2 makes up worlds for the shown BUY with the spreads its own history entry implies.
import { readdirSync, readFileSync } from "node:fs";
import { boundaries, normCdf, tToZ } from "../../src/lib/bp7/sequential.ts";
import { nwSe } from "../../src/lib/squeeze.ts";

const folder = process.argv[2], WORLDS = Number(process.argv[3] ?? 20000), UP_TO = "2026-12-01", H = 20;
const mean = (x: readonly number[]) => x.reduce((a, b) => a + b, 0) / x.length;
const sd = (x: readonly number[]) => { const m = mean(x); return Math.sqrt(mean(x.map((v) => (v - m) ** 2)) * (x.length / (x.length - 1))); };
const r = (x: number, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

function closes(file: string): Map<string, number> | null {
  const q = JSON.parse(readFileSync(`${folder}/${file}`, "utf8"))?.chart?.result?.[0];
  if (!q?.timestamp) return null;
  const adj = q.indicators?.adjclose?.[0]?.adjclose ?? q.indicators?.quote?.[0]?.close ?? [];
  const out = new Map<string, number>();
  q.timestamp.forEach((t: number, k: number) => { const d = new Date(t * 1000).toISOString().slice(0, 10); if (adj[k] > 0 && d <= UP_TO) out.set(d, adj[k]); });
  return out;
}
const spy = closes("entry-oc-yahoo-SPY.json")!, days = [...spy.keys()].sort().slice(-1500), S = days.map((d) => spy.get(d)!);
const names = readdirSync(folder).filter((f) => f.startsWith("cheap-stocks-yahoo-")).flatMap((f) => { const c = closes(f); return c && c.size > 60 ? [days.map((d) => c.get(d) ?? NaN)] : []; });
/** Each session's list held 20 sessions from the next close, less SPY; one figure per 20-session block. */
function spreadOf(pick: (t: number) => number[]) {
  const block = new Map<number, number[]>(), size: number[] = [];
  for (let t = 21; t + 1 + H < days.length; t++) {
    const got = pick(t).map((i) => names[i][t + 1 + H] / names[i][t + 1] - 1).filter((x) => Number.isFinite(x) && x < 10);
    if (got.length < 5) continue;
    size.push(got.length);
    const b = Math.floor(t / H);
    block.set(b, [...(block.get(b) ?? []), mean(got) - (S[t + 1 + H] / S[t + 1] - 1)]);
  }
  const x = [...block.values()].filter((v) => v.length >= 5).map(mean);
  // Blocks overlap their neighbour by the 20 sessions held, so the wander of a mean uses lag 1.
  return { blocks: x.length, namesADay: Math.round(mean(size)), blockSpread: r(sd(x)), longRunSpread: r(nwSe(x, 1)! * Math.sqrt(x.length)) };
}
const vol = (i: number, t: number) => { const x: number[] = []; for (let k = t - 19; k <= t; k++) x.push(Math.log(names[i][k] / names[i][k - 1])); return sd(x); };
const cheap = (t: number) => names.flatMap((c, i) => (c[t] >= 1 && c[t] < 10 ? [i] : []));
const lists = {
  underTen: spreadOf(cheap),
  explosiveTen: spreadOf((t) => names.map((c, i) => [i, c[t] >= 1 ? vol(i, t) : NaN]).filter((x) => Number.isFinite(x[1]) && x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 10).map((x) => x[0])),
};
/** 12 graded blocks by 2027-12-31; a lone two-standard-error bar, kinder than the whole register's. */
const seen = Object.fromEntries(Object.entries(lists).map(([k, s]) => [k, [0.005, 0.01, 0.02, 0.04].map((edge) => ({
  edgePer20SessionsAfterCosts: edge, chanceBy2027End: r(1 - normCdf(2 - (edge / s.longRunSpread) * Math.sqrt(12)), 3), yearsForEvenChance: r(((2 * s.longRunSpread) / edge) ** 2 / 12.6, 1),
}))]));

let seed = 20261229;
const u = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) + 0.5) / 2 ** 32;
const z = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
const t5 = () => { const c = z() ** 2 + z() ** 2 + z() ** 2 + z() ** 2 + z() ** 2; return (z() / Math.sqrt(c / 5)) * Math.sqrt(3 / 5); };
/** The shown BUY's own design: spreads implied by its history (t 2.0 at +0.59%, t -0.7 at -0.26%, about 78 blocks). */
const B = { spy: 0.033, base: 0.026, link: 0.5, planned: 35 };
const designs: Record<string, { rows: number[]; spending: "obf" | "pocock" }> = {
  "as registered: 2028-01-31, 2029-01-31, 2030-01-31": { rows: [12, 24, 35], spending: "obf" },
  "with a look on 2027-07-30 added": { rows: [6, 12, 24, 35], spending: "obf" },
  "with a look on 2027-12-31 added": { rows: [11, 12, 24, 35], spending: "obf" },
  "with a look on 2027-12-31 and an easier early bar (pocock)": { rows: [11, 24, 35], spending: "pocock" },
};
const buy = Object.fromEntries(Object.entries(designs).map(([name, d]) => {
  const plan = boundaries(d.rows.map((x) => Math.min(1, x / B.planned)), 0.025, d.spending);
  const edges = [0, 0.005, 0.01, 0.02, 0.03].map((edge) => {
    const at = d.rows.map(() => 0);
    for (let w = 0; w < WORLDS; w++) {
      const a: number[] = [], b: number[] = [];
      for (let k = 0; k < B.planned; k++) { const s = t5(); a.push(edge + B.spy * (Math.sqrt(B.link) * s + Math.sqrt(1 - B.link) * t5())); b.push(edge + B.base * (Math.sqrt(B.link) * s + Math.sqrt(1 - B.link) * t5())); }
      for (let l = 0; l < d.rows.length; l++) {
        const n = d.rows[l], ok = [a, b].every((x) => { const y = x.slice(0, n), h = Math.floor(n / 2), se = nwSe(y, 1); return se != null && (tToZ(mean(y) / se, n) ?? -9) >= plan.bounds[l] && mean(y.slice(0, h)) > 0 && mean(y.slice(h)) > 0; });
        if (ok) { at[l]++; break; }
      }
    }
    return { edgePer20SessionsAfterCosts: edge, passedAtEachLook: at.map((x) => r(x / WORLDS, 3)), passedInAll: r(at.reduce((x, y) => x + y, 0) / WORLDS, 3) };
  });
  return [name, { blocksAtEachLook: d.rows, bars: plan.bounds.map((x) => r(x, 2)), edges }];
}));
console.log(JSON.stringify({ about: "Planning only: spreads, never a result.", upTo: UP_TO, files: names.length, lists, seen, shownBuy: { spreads: B, worlds: WORLDS, designs: buy } }, null, 1));
