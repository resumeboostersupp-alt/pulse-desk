// rise2 item a: the sheets the hand checks are read from: the 200 drawn by lot, and every main-list rise that holds a
// one-day step of two times or more up and has no second source. Our closes, volumes and stored splits and the kept
// Yahoo closes, up to the listed day and never past it. The sheets stay outside the repository.
//   node --max-old-space-size=1500 --experimental-strip-types scripts/rise2-hand.mjs <closes dir> <yahoo cache dir> <list dir>
import { readFileSync, writeFileSync } from "node:fs";
import { siteStocks } from "./rise1-list.mjs";
import { seriesOf, symbols, yahooKept } from "./rise2-list.mjs";

const [dir, cache, list] = process.argv.slice(2);
const read = (f) => readFileSync(`${list}/${f}.jsonl`, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const hand = read("hand-200"), open = new Map(), cuts = new Map(), lines = new Map(), big = [];
for (const r of read("main")) if (!r.second) open.set(r.s, [...(open.get(r.s) ?? []), r]);
for (const c of read("cuts")) cuts.set(c.s, [...(cuts.get(c.s) ?? []), c]);
const n = (v, k = 4) => (v == null ? "-" : Number(v.toPrecision(k)).toString());
const short = (v) => (v == null ? "-" : v >= 1e6 ? `${(v / 1e6).toPrecision(3)}M` : `${(v / 1e3).toPrecision(3)}k`);
const wanted = new Map([...hand.map((r) => r.s), ...open.keys()].map((s) => [s, 1])), stocks = siteStocks();
const line = (r, s, y) => {
  const a = s.d.indexOf(r.from), t = s.d.indexOf(r.to), usual = (i) => { const v = s.vol.slice(Math.max(0, i - 20), i).filter((z) => z > 0).sort((p, z) => p - z); return v[v.length >> 1] ?? null; };
  const g = (i) => (y?.close.has(s.d[i]) && y.close.has(s.d[i - 1]) ? `, Y ${((y.close.get(s.d[i]) / y.close.get(s.d[i - 1]) - 1) * 100).toFixed(0)}%` : "");
  const steps = [], splits = [];
  for (let i = a + 1; i <= t; i++) steps.push([Math.abs(Math.log(s.c[i] / s.c[i - 1])), i]);
  for (const z of s.splits) if (z.day >= s.d[Math.max(0, a - 5)] && z.day <= r.to) splits.push(`${z.day} x${n(z.factor, 3)}`);
  const top = steps.sort((p, z) => z[0] - p[0]).slice(0, r.w === 1 ? 1 : 3).map(([, i]) => `${s.d[i]} ${n(s.c[i - 1])}>${n(s.c[i])} (${((s.c[i] / s.c[i - 1] - 1) * 100).toFixed(0)}%, ${short(s.vol[i])} usual ${short(usual(i))}${g(i)})`);
  const cut = (cuts.get(r.s) ?? []).map((c) => `cut ${c.day} ${c.why}`), ends = y?.close.has(r.from) && y.close.has(r.to) ? `${((y.close.get(r.to) / y.close.get(r.from) - 1) * 100).toFixed(0)}%` : "none";
  return `${r.s} w${r.w} ${r.from}>${r.to} gain ${(r.gain * 100).toFixed(0)}% Y ${ends} | then ${n(r.price)} | first ${y?.first ?? "-"} stored ${s.d[0]} | ${s.c.slice(Math.max(0, a - 2), a + 1).map((c) => n(c)).join(" ")} .. ${s.c.slice(Math.max(a, t - 2), t + 1).map((c) => n(c)).join(" ")} | ${top.join("; ")}${splits.length ? ` | SPLITS ${splits.join(", ")}` : ""}${cut.length ? ` | ${cut.join(", ")}` : ""}${r.missing ? ` | missing ${r.missing}` : ""}`;
};
for (const x of symbols(dir, new Map([...wanted].filter(([s]) => stocks.has(s))))) {
  if (x.s === "SPY") continue;
  const s = seriesOf(x), y = yahooKept(cache, x.s);
  hand.forEach((r, k) => { if (r.s === x.s) lines.set(k, line(r, s, y)); });
  for (const r of open.get(x.s) ?? []) { const a = s.d.indexOf(r.from), t = s.d.indexOf(r.to); for (let i = a + 1; i <= t; i++) if (s.c[i] / s.c[i - 1] >= 2) { big.push([`${x.s} ${s.d[i]}`, line(r, s, y)]); break; } }
}
writeFileSync(`${list}/hand-sheet.txt`, `${hand.map((_, k) => `${k + 1}. ${lines.get(k)}`).join("\n")}\n`);
writeFileSync(`${list}/big-steps.txt`, `${big.map(([, l], k) => `${k + 1}. ${l}`).join("\n")}\n`);
console.log(`${lines.size} of the 200, ${big.length} rises with a step of two times or more and no second source`);
