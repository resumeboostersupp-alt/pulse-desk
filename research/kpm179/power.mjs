// kpm179, way TWO: the smallest true gain each test would find 8 times in 10, by made-up seasons, with the judge's own sum and the
// register's own sequential bounds. Written apart from formula.py; both read assume.json only. No price, ending or result is read.
//   node --experimental-strip-types research/kpm179/power.mjs [id ...]     writes power.json (keeps what is there)
import { readFileSync, writeFileSync } from "node:fs";
import { boundaries, normCdf, sequentialP, tToZ } from "../../src/lib/bp7/sequential.ts";
// kpm180: KPM_POWER_DIR names another folder with its own assume.json; power.json is then written there.
const HERE = process.env.KPM_POWER_DIR ? new URL(`file://${process.env.KPM_POWER_DIR}/`) : import.meta.url;
const A = JSON.parse(readFileSync(new URL("assume.json", HERE), "utf8")), DAY = 86_400_000, ms = (d) => Date.parse(`${d}T00:00:00Z`);
let s = 179; const from = (id) => { s = 179; for (const c of id) s = (Math.imul(s, 31) + c.charCodeAt(0)) | 0; }; // each test starts from its own name, so any run of it gives the same figures
const rnd = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const poisson = (m) => { if (m > 30) return Math.max(0, Math.round(m + Math.sqrt(m) * gauss())); let k = 0, p = Math.exp(-m), c = p; const u = rnd(); while (u > c && k < 300) { k++; p *= m / k; c += p; } return k; };
const CUT = new Float64Array(1001); for (let i = 0; i <= 1000; i++) { let lo = -9, hi = 9; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (normCdf(m) < i / 1000) lo = m; else hi = m; } CUT[i] = lo; }
const weight = (t, seasons) => { const k = new Date(t).toISOString().slice(5, 10); for (const [a, b, w] of seasons) if (a <= b ? k >= a && k <= b : k >= a || k <= b) return w; return 0; };
/** Cases of one day: how many and the sum of their results after costs. Football's player bets fall on some days only, all at once. */
function dayOf(p, w, rate, gain) {
  const n = p.id === "props-fees" ? (rnd() < w ? poisson(rate) : 0) : poisson(rate * w);
  if (!n) return null;
  const tie = Math.sin((Math.PI * p.rho) / 2), luck = Math.sqrt(tie) * gauss(), own = Math.sqrt(1 - tie), [lo, hi] = p.cost ?? A.cost; let x = 0;
  for (let i = 0; i < n; i++) { const c = lo + (hi - lo) * rnd(), q = Math.min(0.99, Math.max(0.01, c + gain)); x += (luck + own * gauss() < CUT[Math.round(q * 1000)] ? 1 : 0) - c; }
  return [n, x];
}
/** The judge: mean by case, error by day with the small-number factor, both halves of the days above zero. */
function judge(days) {
  const G = days.length; if (G < 3) return null;
  let n = 0, x = 0; for (const [a, b] of days) { n += a; x += b; }
  const m = x / n; let ss = 0; for (const [a, b] of days) ss += (b - m * a) ** 2;
  const h = G >> 1, first = days.slice(0, h).reduce((a, d) => a + d[1], 0);
  return { n, G, t: m / (Math.sqrt((ss * G) / (G - 1)) / n), halves: first > 0 && x - first > 0 };
}
const kept = new Map(), boundsOf = (ts) => { const k = ts.map((t) => t.toFixed(2)).join(); if (!kept.has(k)) kept.set(k, boundaries(k.split(",").map(Number), 0.025, "obf").bounds); return kept.get(k); };
const parts = (p) => [...(p.more ?? []), ...p.season];
/** Share of made-up worlds in which the test has passed by each of its looks. */
function passes(p, rate, gain, tries) {
  const by = p.looks.map(() => 0), cal = [];
  const cut = p.looks.map(([d]) => (p.last ? ms(p.last) : ms(d) - 2 * DAY));
  for (let t = ms(p.start); t <= cut.at(-1); t += DAY) cal.push([t, weight(t, parts(p))]);
  for (let r = 0; r < tries; r++) {
    const days = [], ts = []; let i = 0;
    for (const [t, w] of cal) {
      const d = w ? dayOf(p, w, rate, gain) : null; if (d) days.push(d);
      if (t !== cut[i]) continue;
      const k = i++, last = k === p.looks.length - 1, j = judge(days);
      if (!p.planned) { if (j && j.n >= p.minRows && j.G >= p.minDays && j.halves && j.t >= (p.register ? A.registerZ : p.t)) by[k]++; break; }
      if (!last && (j?.n ?? 0) < p.looks[k][1]) continue; // short of its rows: read later than its day, so it counts at the next look here
      const f = last ? 1 : Math.min(0.99, Math.round((100 * j.n) / p.planned) / 100); if (f <= (ts.at(-1) ?? 0)) continue;
      ts.push(f);
      if (!j || j.n < p.minRows || j.G < p.minDays || !j.halves) continue;
      const z = tToZ(j.t, j.G), b = boundsOf(ts); if (z == null || z < b.at(-1)) continue;
      // The p handed to the register counts what earlier looks used up, so a late look can fail it however good it is.
      if (sequentialP(ts.map((x) => Math.round(x * 100) / 100), b, ts.length - 1, z) > 1 - normCdf(A.registerZ)) { if (last) break; continue; }
      for (let q = k; q < by.length; q++) by[q]++; break;
    }
  }
  return by.map((x) => x / tries);
}
const GAINS = [0, 0.02, 0.03, 0.04, 0.05, 0.06, 0.08, 0.1, 0.12, 0.16, 0.2];
const eighty = (curve) => { for (let i = 1; i < curve.length; i++) if (curve[i][1] >= 0.8) { const [a, x] = curve[i - 1], [b, y] = curve[i]; return Math.round(1000 * (a + ((b - a) * (0.8 - x)) / (y - x))) / 10; } return null; };
const file = new URL("power.json", HERE); let out = {}; try { out = JSON.parse(readFileSync(file, "utf8")); } catch { /* the first run */ }
const ask = process.argv.slice(2), row = (name, looks, curves) => ({ name, looks: looks.map((d, k) => ({ day: d, smallestCents: eighty(curves.map(([g, b]) => [g, b[k]])), foundIn100: Object.fromEntries(curves.filter(([g]) => [0, 0.02, 0.03, 0.04, 0.06].includes(g)).map(([g, b]) => [`${Math.round(g * 100)}c`, Math.round(1000 * b[k]) / 10])) })) });
for (const p of A.money) {
  if (ask.length && !ask.includes(p.id)) continue; from(p.id);
  const r = {}; for (const [k, name] of [[1, "middle"], [0, "low"], [2, "high"]]) {
    const tries = p.aDay[1] > 5 ? 300 : 1000, curves = [];
    for (const g of GAINS) { curves.push([g, passes(p, p.aDay[k], g, tries)]); if (curves.at(-1)[1][0] > 0.97) { for (const h of GAINS.filter((x) => x > g)) curves.push([h, p.looks.map(() => 1)]); break; } }
    r[name] = row(p.name, p.looks.map(([d]) => d), curves);
  }
  out[p.id] = r; console.log(p.id, JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.looks.map((l) => [l.day, l.smallestCents, l.foundIn100])]))));
}
for (const j of A.joint) {
  if (ask.length && !ask.includes(j.id)) continue; from(j.id);
  const of = j.of.map((id) => A.money.find((p) => p.id === id)), cal = []; for (let t = ms("2027-01-01"); t <= ms(j.last); t += DAY) cal.push(of.map((p) => (t >= ms(p.start) ? weight(t, p.season) : 0)));
  const curves = GAINS.map((g) => { let k = 0; for (let r = 0; r < 1000; r++) { const days = []; for (const ws of cal) { let n = 0, x = 0; of.forEach((p, i) => { const d = ws[i] ? dayOf(p, ws[i], p.aDay[1], g) : null; if (d) { n += d[0]; x += d[1]; } }); if (n) days.push([n, x]); } const q = judge(days); if (q && q.n >= j.minRows && q.G >= j.minDays && q.halves && q.t >= j.t) k++; } return [g, [k / 1000]]; });
  out[j.id] = { middle: row(j.name, [j.look], curves) }; console.log(j.id, JSON.stringify(out[j.id].middle.looks));
}
// Our chance against the price as a forecast: the price is off by a bell of width d, our chance is right. Squared error, one case a row.
for (const f of A.forecast) {
  if (ask.length && !ask.includes(f.id)) continue; from(f.id);
  const days = Math.round(f.n / f.aDay), tie = Math.sin((Math.PI * f.rho) / 2), curves = [0, 0.02, 0.03, 0.04, 0.05, 0.06, 0.08, 0.1, 0.12, 0.14, 0.16, 0.18, 0.2].map((d) => {
    let k = 0; const tries = f.n > 3000 ? 200 : 1000;
    for (let r = 0; r < tries; r++) { const ds = []; for (let i = 0; i < days; i++) { const luck = Math.sqrt(tie) * gauss(); let x = 0; for (let c = 0; c < f.aDay; c++) { const p = 0.2 + 0.6 * rnd(), q = Math.min(0.99, Math.max(0.01, p + d * gauss())), y = luck + Math.sqrt(1 - tie) * gauss() < CUT[Math.round(p * 1000)] ? 1 : 0; x += (q - y) ** 2 - (p - y) ** 2; } ds.push([f.aDay, x]); } const j = judge(ds); if (j && j.t >= f.z) k++; }
    return [d, k / tries];
  });
  out[`forecast-${f.id}`] = { name: f.name, day: f.day, running: f.running, smallestCents: eighty(curves), at5: curves.find(([d]) => d === 0.05)[1] }; console.log(f.id, JSON.stringify(out[`forecast-${f.id}`]));
}
writeFileSync(file, `{\n${Object.keys(out).sort().map((k) => `${JSON.stringify(k)}: ${JSON.stringify(out[k])}`).join(",\n")}\n}\n`);
