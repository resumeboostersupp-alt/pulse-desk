// tests3: writes src/lib/tests3/traded-results.ts from the two programs' own outputs, and refuses when they disagree
// (averages within 0.02 points, counts within 1%, as registered).
//   node research/tests/round3-results.mjs <dir with strict/ strict2/ second/ second2/ swing/ key/>
import { readFileSync, writeFileSync } from "node:fs";
const D = process.argv[2], J = (f) => JSON.parse(readFileSync(`${D}/${f}`, "utf8"));
const near = (a, b, what) => { if (Math.abs(a - b) > 0.0002) throw new Error(`the programs differ on ${what}: ${a} and ${b}`); };
const same = (a, b, what) => { if (Math.abs(a / b - 1) > 0.01) throw new Error(`the programs count ${what} differently: ${a} and ${b}`); };
const strictOf = (one, two) => Object.fromEntries(["published", "traded"].map((m) => {
  const a = J(one)[m].confirmation, b = J(two)[`${m}, with the laggard list`];
  same(a.names, b.names, m); near(a.spy.mean, b.spy[0], `${m} over SPY`); near(a.any.mean, b.any[0], `${m} over others`);
  return [m, { dates: a.dates, names: a.names, spy: { mean: a.spy.mean, t: a.spy.t }, any: { mean: a.any.mean, t: a.any.t } }];
}));
const first = J("strict/out.json"), again = J("strict2/out.json");
const older = J("strict2/older.json"), older2 = J("second2/older.json");
const olderOf = (m) => Object.fromEntries(["all", "strong", "weak"].map((w) => {
  const a = older[m][w].confirmation, b = older2[m][w].confirmation;
  same(a.names, b.names, `older ${m} ${w}`); near(a.net, b.net, `older ${m} ${w} over SPY`); near(a.gap, b.gap, `older ${m} ${w} over any stock`);
  return [w, { dates: a.dates, names: a.names, net: a.net, gap: a.gap, t: a.t }];
}));
if (older.moved.leave !== older2.moved[0] || older.moved.join !== older2.moved[1]) throw new Error("the programs move different BUYs");
const plain = J("swing/plain.json"), traded = J("swing/traded.json"), swing2 = J("swing/second.json");
const swing = traded.results.families.map((f) => {
  const was = plain.results.families.find((x) => x.id === f.id), s = swing2.traded[f.id];
  same(f.full.trades, s.trades, `swing ${f.id}`); near(f.full.meanExcess, s.excess, `swing ${f.id} over SPY`);
  const pick = (x) => ({ trades: x.full.trades, winRate: x.full.winRate, meanNet: x.full.meanNet, meanExcess: x.full.meanExcess, weekly: x.full.nw.mean, t: x.full.nw.t, halves: x.halves.map((h) => h.nw.t), pRandom: x.random.pRandom, verdict: x.verdict });
  return { id: f.id, name: f.name, was: pick(was), now: pick(f), ...swing2.moved[f.id] };
});
const key = J("key/out.json");
const out = {
  strict: { registerId: first.registerId, first: strictOf("strict/out.json", "second/out.json"), moved: first.moved, storeSplits: strictOf("strict2/out.json", "second2/out.json"), storeMoved: again.moved, verdict: "did not pass" },
  older: { registerId: older.registerId, published: olderOf("published"), traded: olderOf("traded"), moved: older.moved },
  swing: { registerId: older.registerId, notInStore: traded.notInStore, charts: traded.charts, families: swing },
  key: { registerId: key.registerId, checked: key.checked, agree: key.agree, kinds: Object.fromEntries(Object.entries(key.kinds).map(([k, v]) => [k, [v.checked, v.agree]])) },
};
writeFileSync(new URL("../../src/lib/tests3/traded-results.ts", import.meta.url), `// Written by research/tests/round3-results.mjs. Do not edit by hand. Each figure was reached by two programs written apart.\nexport const tradedResults = ${JSON.stringify(out, null, 1)};\n`);
console.log("written");
