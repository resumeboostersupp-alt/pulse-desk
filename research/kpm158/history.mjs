// kpm158: the test on past coin prices (register 2026-12-30-kpm158-coins-own-chance-history). Stored hourly prices only.
//   node --experimental-strip-types research/kpm158/history.mjs choose <folder of kept candles> <work file>
//   node --experimental-strip-types research/kpm158/history.mjs final  <folder of kept candles> <work file>   (once)
// 'choose' fits on the first part, scores the five on the second and freezes the numbers. 'final' reads the part kept aside.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { above, GROUPS, groupOf, HOUR, NEED, plainSwing, spread, swings, weighted } from "../../src/lib/kpm158/chance.ts";
import { studentCdf } from "../../src/lib/bp7/sequential.ts";

const [stage, dir, work] = process.argv.slice(2);
const COINS = ["BTC-USD", "ETH-USD"], LEFT = [1, 2, 3, 4, 6, 8, 12, 16, 20, 24, 36, 48, 72, 96, 120, 168];
const LEVELS = [-15, -10, -7, -5, -4, -3, -2, -1.5, -1, -0.5, -0.25, 0, 0.25, 0.5, 1, 1.5, 2, 3, 4, 5, 7, 10, 15];
const FIT_END = Date.parse("2025-03-01T00:00:00Z");
const PART = { choose: ["2025-03-01", "2025-07-15"], final: ["2025-07-16", "2025-12-02"] };

// ---------- prices: the log price at each hour
const price = Object.fromEntries(COINS.map((c) => {
  const m = new Map();
  for (const f of readdirSync(dir).filter((x) => x.startsWith(`cb-${c}-`))) { const j = JSON.parse(readFileSync(`${dir}/${f}`, "utf8")), rows = Array.isArray(j) ? j : Object.values(j).find(Array.isArray); for (const r of rows) m.set(r[0] * 1000 + HOUR, Math.log(r[4])); }
  return [c, m];
}));
const pastAt = (c, at) => ({ at, hourly: Array.from({ length: NEED.moves + 1 }, (_, k) => price[c].get(at - k * HOUR) ?? null) });

// ---------- closes: 12:00 and 17:00 in New York
const ny = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit" });
const closes = (from, to) => {
  const out = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t < Date.parse(`${to}T00:00:00Z`) + 36 * HOUR; t += HOUR) {
    const p = Object.fromEntries(ny.formatToParts(t).map((x) => [x.type, x.value])), day = `${p.year}-${p.month}-${p.day}`;
    if ((p.hour === "12" || p.hour === "17") && day >= from && day <= to) out.push({ t, day });
  }
  return out;
};
const week = (day) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };

// ---------- the fit part
function solve(A, b) { const n = b.length, M = A.map((r, i) => [...r, b[i]]); for (let i = 0; i < n; i++) { let p = i; for (let j = i; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j; [M[i], M[p]] = [M[p], M[i]]; for (let j = 0; j < n; j++) if (j !== i) { const k = M[j][i] / M[i][i]; for (let l = i; l <= n; l++) M[j][l] -= k * M[i][l]; } } return M.map((r, i) => r[n] / r[i]); }
/** Least mean of realised / said + log said, said = exp(x b): Newton steps, halved while they do not help. */
function least(X, y) {
  const n = X[0].length, loss = (b) => { let s = 0; for (let i = 0; i < y.length; i++) { const e = X[i].reduce((a, x, k) => a + x * b[k], 0); s += y[i] * Math.exp(-e) + e; } return s / y.length; };
  let b = [0, 0.2, 0.3, 0.5], L = loss(b);
  for (let step = 0; step < 100; step++) {
    const g = Array(n).fill(0), H = g.map(() => Array(n).fill(0));
    for (let i = 0; i < y.length; i++) { const e = X[i].reduce((a, x, k) => a + x * b[k], 0), q = y[i] * Math.exp(-e); for (let k = 0; k < n; k++) { g[k] += (1 - q) * X[i][k]; for (let l = 0; l < n; l++) H[k][l] += q * X[i][k] * X[i][l]; } }
    const d = solve(H, g);
    let size = 1, next, l2;
    do { next = b.map((x, k) => x - size * d[k]); l2 = loss(next); size /= 2; } while (!(l2 <= L) && size > 1e-6);
    const done = L - l2 < 1e-12; if (l2 <= L) { b = next; L = l2; } if (done) break;
  }
  return b;
}
const lgamma = (x) => { const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.001208650973866179, -0.000005395239384953]; let y = x, t = x + 5.5, s = 1.000000000190015; t -= (x + 0.5) * Math.log(t); for (const c of g) s += c / ++y; return -t + Math.log((2.5066282746310005 * s) / x); };
function ends(z) {
  let best = null;
  for (const df of [3, 4, 5, 6, 8, 10, 15, 30, 200]) for (let i = 0; i <= 50; i++) {
    const sc = Math.round((0.5 + i * 0.02) * 100) / 100, k = lgamma((df + 1) / 2) - lgamma(df / 2) - 0.5 * Math.log(df * Math.PI) - Math.log(sc);
    let l = 0; for (const x of z) l -= ((df + 1) / 2) * Math.log1p((x * x) / (sc * sc * df));
    l = l / z.length + k; if (!best || l > best.l) best = { l, df, sc };
  }
  return [best.df, best.sc];
}
function fit() {
  // every hour of the fit part from which a whole month lies behind
  const from = COINS.flatMap((c) => { const ts = [...price[c].keys()].filter((t) => t < FIT_END).sort((a, b) => a - b); return ts.filter((t) => t >= ts[0] + NEED.moves * HOUR).map((t) => ({ c, t, past: pastAt(c, t) })); });
  const cell = Array.from({ length: 168 }, () => [0, 0]);
  for (const x of from) { const v = swings(x.past, null), a = x.past.hourly[0], b = price[x.c].get(x.t + HOUR); if (!v || a == null || b == null || x.t + HOUR > FIT_END) continue; const k = ((x.t / HOUR - 96) % 168 + 168) % 168; cell[k][0] += Math.min(25, ((b - a) ** 2) / v.v720); cell[k][1]++; }
  const raw = cell.map(([s, n]) => s / n), smooth = raw.map((_, k) => (raw[(k + 167) % 168] + raw[k] + raw[(k + 1) % 168]) / 3), m = smooth.reduce((a, b) => a + b, 0) / 168;
  const wk = smooth.map((x) => Math.round((x / m) * 1e4) / 1e4), f = { week: wk, har: [], ends: [] }, all = { 3: [], 4: [], 5: [] };
  for (const c of [3, 5]) for (let g = 0; g < 4; g++) {
    const X = [], y = [], w = c === 5 ? wk : null;
    for (const x of from) {
      const v = swings(x.past, w); if (!v) continue;
      for (const h of LEFT.filter((h) => groupOf(h) === g)) {
        const end = x.t + h * HOUR; if (end > FIT_END) continue;
        let sq = 0, ok = true; for (let k = 0; k < h; k++) { const a = price[x.c].get(x.t + k * HOUR), b = price[x.c].get(x.t + (k + 1) * HOUR); if (a == null || b == null) { ok = false; break; } sq += (b - a) ** 2; }
        if (ok) { X.push([1, Math.log(v.v24), Math.log(v.v168), Math.log(v.v720)]); y.push(sq / (w ? weighted(x.t, end, w) : h)); }
      }
    }
    all[c].push(least(X, y).map((b) => Math.round(b * 1e6) / 1e6));
  }
  const tails = {};
  for (const c of [4, 5]) tails[c] = GROUPS.map((_, g) => {
    const z = [];
    for (const x of from) for (const h of LEFT.filter((h) => groupOf(h) === g)) { const end = x.t + h * HOUR, a = x.past.hourly[0], b = price[x.c].get(end); if (end > FIT_END || a == null || b == null) continue; const s = spread(c, x.past, end, { ...f, har: all[c] ?? [] }); if (s) z.push((b - a) / s); }
    return ends(z);
  });
  const of = { 1: f, 2: f, 3: { ...f, har: all[3] }, 4: { ...f, ends: tails[4] }, 5: { week: wk, har: all[5], ends: tails[5] } };
  return { hours: from.length, of };
}

// ---------- cases and scores
function cases([a, b], of, cands) {
  const out = []; let left = 0;
  for (const { t: end, day } of closes(a, b)) for (const c of COINS) for (const h of LEFT) {
    const at = end - h * HOUR, y = price[c].get(end), past = pastAt(c, at), x0 = past.hourly[0];
    const s = y == null || x0 == null ? null : Object.fromEntries(cands.map((k) => [k, spread(k, past, end, of[k])]));
    if (!s || Object.values(s).some((v) => v == null)) { left++; continue; }
    for (const L of LEVELS) { const up = Math.log(1 + L / 100); out.push({ c, h, g: groupOf(h), day, L, y: y - x0 > up ? 1 : 0, p: Object.fromEntries(cands.map((k) => [k, above(k, up, s[k], groupOf(h), of[k])])), s, x: y - x0 }); }
  }
  return { rows: out, left };
}
const ll = (p, y) => -Math.log(Math.min(0.999, Math.max(0.001, y ? p : 1 - p))), br = (p, y) => (p - y) ** 2;
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
function grouped(rows, val, key) { const m = new Map(); let n = 0, s = 0; for (const r of rows) { const v = val(r), k = key(r), g = m.get(k) ?? [0, 0]; g[0] += v; g[1]++; m.set(k, g); n++; s += v; } const mu = s / n, G = m.size; let q = 0; for (const [a, c] of m.values()) q += (a - mu * c) ** 2; return { mean: mu, se: Math.sqrt((q * G) / (G - 1)) / n, groups: G }; }
const r4 = (x, k = 4) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** k) / 10 ** k);
function gain(rows, k, m = ll) { const v = (r) => m(r.p[1], r.y) - m(r.p[k], r.y), d = grouped(rows, v, (r) => r.day), w = grouped(rows, v, (r) => week(r.day)), se = Math.max(d.se, w.se); return { rows: rows.length, days: d.groups, weeks: w.groups, plain: r4(mean(rows.map((r) => m(r.p[1], r.y)))), ours: r4(mean(rows.map((r) => m(r.p[k], r.y)))), gain: r4(d.mean, 5), error: r4(se, 5), t: r4(d.mean / se, 2) }; }
const BANDS = [[0, 0.02, 1], [0.02, 0.1, 2], [0.1, 0.2, 3], [0.2, 0.35, 4], [0.35, 0.5000001, 5]];
function folded(rows, k) { return BANDS.map(([a, b, bar]) => { const xs = rows.flatMap((r) => { const p = r.p[k], q = Math.min(p, 1 - p); return q >= a && q < b ? [[q, p <= 0.5 ? r.y : 1 - r.y, r.day]] : []; }); const said = mean(xs.map((x) => x[0])), came = mean(xs.map((x) => x[1])), days = new Set(xs.map((x) => x[2])).size, enough = xs.length >= 200 && days >= 30; return { from: a, to: Math.min(0.5, b), cases: xs.length, days, said: r4(said), came: r4(came), off: r4((came - said) * 100, 2), bar, enough, ok: enough ? Math.abs(came - said) * 100 <= bar : null }; }); }
const tenths = (rows, k) => Array.from({ length: 10 }, (_, i) => { const xs = rows.filter((r) => Math.min(9, Math.floor(r.p[k] * 10)) === i); return { from: i / 10, cases: xs.length, said: r4(mean(xs.map((r) => r.p[k])), 3), came: r4(mean(xs.map((r) => r.y)), 3) }; });

if (stage === "choose") {
  const f = fit(), { rows, left } = cases(PART.choose, f.of, [1, 2, 3, 4, 5]);
  const five = [1, 2, 3, 4, 5].map((k) => ({ candidate: k, logLoss: r4(mean(rows.map((r) => ll(r.p[k], r.y))), 5), brier: r4(mean(rows.map((r) => br(r.p[k], r.y))), 5), ...(k > 1 ? { gain: gain(rows, k) } : {}), byGroup: GROUPS.map((_, g) => r4(mean(rows.filter((r) => r.g === g).map((r) => ll(r.p[k], r.y))), 5)) }));
  const min = Math.min(...five.map((x) => x.logLoss)), chosen = five.find((x) => x.logLoss <= min + 0.0002).candidate;
  // the kept-aside part has 140 days against 137 here: the same error, so the smallest gain it can show is twice this one's.
  const out = { fitHours: f.hours, cases: rows.length, leftOut: left, five, chosen, smallestGain: chosen === 1 ? null : r4(2 * gain(rows, chosen).error, 5), foldedHere: GROUPS.map((g, i) => ({ group: g.name, bands: folded(rows.filter((r) => r.g === i), chosen) })), fitted: f.of[chosen], all: f.of };
  writeFileSync(work, JSON.stringify(out)); const { fitted, all, ...say } = out; console.log(JSON.stringify(say, null, 1)); console.log(JSON.stringify({ har: fitted.har, ends: fitted.ends, har3: all[3].har, ends4: all[4].ends }));
} else if (stage === "final") {
  const OUT = new URL("../../src/lib/kpm158/history-results.ts", import.meta.url);
  if (existsSync(OUT)) throw new Error("the kept-aside part has been read: one final run");
  const w = JSON.parse(readFileSync(work, "utf8")), k = w.chosen; if (k === 1) throw new Error("the control was chosen: nothing to compare");
  const { rows, left } = cases(PART.final, w.all, [1, k]), days = [...new Set(rows.map((r) => r.day))].sort(), cut = days[Math.floor(days.length / 2)];
  const half = [rows.filter((r) => r.day < cut), rows.filter((r) => r.day >= cut)].map((x) => gain(x, k)), coins = COINS.map((c) => ({ coin: c, ...gain(rows.filter((r) => r.c === c), k) }));
  const whole = gain(rows, k), brier = gain(rows, k, br), better = whole.gain > 0 && whole.t >= 2 && half.every((h) => h.gain > 0) && coins.every((c) => c.gain > 0) && brier.gain >= 0;
  const groups = GROUPS.map((g, i) => { const mine = rows.filter((r) => r.g === i), bands = folded(mine, k), judged = bands.filter((b) => b.enough); return { group: g.name, ...gain(mine, k), calibrated: judged.length >= 3 && judged.every((b) => b.ok), bands, plainBands: folded(mine, 1).map((b) => ({ said: b.said, came: b.came, off: b.off, cases: b.cases })) }; });
  // Ranges 1% wide: middle at each level from -5 to 5.
  const one = rows.filter((r) => r.L === 0), range = GROUPS.map((g, i) => { const xs = one.filter((r) => r.g === i).flatMap((r) => [-5, -3, -2, -1, 0, 1, 2, 3, 5].map((m) => { const a = Math.log(1 + (m - 0.5) / 100), b = Math.log(1 + (m + 0.5) / 100); return [above(k, a, r.s[k], i, w.all[k]) - above(k, b, r.s[k], i, w.all[k]), r.x > a && r.x <= b ? 1 : 0]; })); return { group: g.name, bands: [[0, 0.02], [0.02, 0.1], [0.1, 0.2], [0.2, 0.35], [0.35, 1]].map(([a, b]) => { const v = xs.filter((x) => x[0] >= a && x[0] < b); return { from: a, to: b, cases: v.length, said: r4(mean(v.map((x) => x[0]))), came: r4(mean(v.map((x) => x[1]))) }; }) }; });
  const res = { registerId: "2026-12-30-kpm158-coins-own-chance-history", chosen: k, choosing: { cases: w.cases, leftOut: w.leftOut, five: w.five, smallestGain: w.smallestGain }, keptAside: { from: PART.final[0], to: days.at(-1), cases: rows.length, leftOut: left, days: days.length, whole, brier, halves: half, coins, better, notWorse: whole.gain >= 0, groups, byHoursLeft: LEFT.map((h) => ({ hours: h, ...gain(rows.filter((r) => r.h === h), k) })), tenths: tenths(rows, k), ranges: range } };
  writeFileSync(OUT, `// kpm158: written once by research/kpm158/history.mjs (register ${res.registerId}). Do not edit.\nexport const coinsOwnHistory = ${JSON.stringify(res, null, 1)} as const;\n`);
  const f = w.all[k];
  writeFileSync(new URL("../../src/lib/kpm158/fitted.ts", import.meta.url), `// kpm158: the frozen numbers of 'coins-own-v1', fitted on hourly prices before 2025-03-01 (research/kpm158/history.mjs). Do not\n// edit: a change is a new version with a new entry. \`shown\`: the groups of hours left that were calibrated on the part kept aside.\nimport type { Candidate, Fitted } from "./chance.ts";\nexport const CHOSEN: Candidate = ${k};\nexport const SHOWN: readonly boolean[] = ${JSON.stringify(groups.map((g) => g.calibrated && whole.gain >= 0))};\nexport const FITTED: Fitted = ${JSON.stringify(f)};\n`);
  console.log(JSON.stringify(res.keptAside, null, 1));
}
