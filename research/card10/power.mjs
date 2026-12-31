// card10: how many games does each bar need? Made-up games only: it reads no file and was run before the entry was written.
// A made-up game: margin = 0.15 + x + noise (4.4 runs, never level), total = 8.7 + y + noise (4.5). x and y are what a perfectly honest
// model knows of the game, normal with a spread of s runs. `sure` 1.4 is a model that says 1.4 times as much as it knows.
// How sure: the sum over all rows of (our chance less the plain share) x (what came, 1 or 0, less the plain share), divided by the sum of
// the squares of the first. An honest chance gives 1; one that is 1.4 times too sure gives about 0.71.
//   node --experimental-strip-types research/card10/power.mjs kept|live [runs]
import { below } from "../../src/lib/card7/nba.ts";
const [which = "live", runs = "200"] = process.argv.slice(2), RUNS = Number(runs);
let seed = 20270101;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const norm = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const loss = (p, y) => -Math.log(Math.min(0.99, Math.max(0.01, y ? p : 1 - p)));

function one(kind, n, s, sure, bar) {
  const lines = kind === "total" ? [7.5, 8.5, 9.5] : kind === "winner" ? [0] : [1.5, -1.5], sd = kind === "total" ? 4.5 : 4.4, mid = kind === "total" ? 8.7 : 0.15, wide = Math.hypot(sd, s);
  // A question is "over the line"; below a line under zero it is turned round (away by over 1.5).
  const plain = lines.map((l) => below((mid - l) / wide));
  const ds = [], ten = Array.from({ length: 10 }, () => [0, 0, 0]); let sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    const x = norm() * s; let v = Math.round(mid + x + norm() * sd);
    if (kind === "total") v = Math.max(0, v); else if (v === 0) v = rnd() < below((mid + x) / sd) ? 1 : -1;
    let d = 0;
    lines.forEach((l, j) => { let p = below((mid + sure * x - l) / sd), q = plain[j], y = v > l; if (l < 0) { p = 1 - p; q = 1 - q; y = !y; } d += (loss(q, y) - loss(p, y)) / lines.length; const c = ten[Math.min(9, Math.floor(p * 10))]; c[0]++; c[1] += p; c[2] += y ? 1 : 0; sxx += (p - q) ** 2; sxy += (p - q) * ((y ? 1 : 0) - q); });
    ds.push(d);
  }
  const m = ds.reduce((a, b) => a + b, 0) / n; let ss = 0;
  for (let i = 0; i < n; i += 14) { let g = 0; for (let k = i; k < Math.min(n, i + 14); k++) g += ds[k] - m; ss += g * g; }
  const size = n / bar.parts, parts = Array.from({ length: bar.parts }, (_, k) => ds.slice(Math.round(k * size), Math.round((k + 1) * size)).reduce((a, b) => a + b, 0));
  const slope = sxy / sxx, gap = ten.reduce((a, c) => a + Math.abs(c[1] - c[2]), 0) / (n * lines.length);
  const worst = Math.max(0, ...ten.filter((c) => c[0] >= 200 * (kind === "winner" ? 1 : lines.length / 2)).map((c) => Math.abs(c[1] - c[2]) / c[0]));
  return [m / (Math.sqrt(ss) / n) >= bar.t, parts.every((x) => x > 0), gap <= bar.gap, worst <= bar.worst, slope >= bar.slope[0] && slope <= bar.slope[1]];
}
const BAR = { kept: { t: 3, parts: 5, gap: 0.02, worst: 0.05, slope: [0.75, 1.25] }, live: { t: 2, parts: 2, gap: 0.03, worst: 1, slope: [0.75, 1.25] } }[which], NS = which === "kept" ? [12000] : [1200, 2400, 3600, 4900];
console.log(which, JSON.stringify(BAR), "runs", RUNS, "| all, then alone: t, parts, mean gap, worst tenth, slope");
for (const kind of ["winner", "spread", "total"]) for (const n of NS) for (const s of [0.4, 0.55, 0.7]) console.log(kind.padEnd(7), "games", String(n).padStart(5), "knows", s.toFixed(2), ...[1, 1.4].flatMap((sure) => {
  const r = Array.from({ length: RUNS }, () => one(kind, n, s, sure, BAR)), pc = (f) => String(Math.round((100 * r.filter(f).length) / RUNS)).padStart(3);
  return [sure === 1 ? "| honest" : "| too sure", `${pc((x) => x.every(Boolean))}% (${[0, 1, 2, 3, 4].map((i) => pc((x) => x[i])).join(" ")})`];
}));
