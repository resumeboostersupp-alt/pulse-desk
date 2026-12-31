// card13: 'wx-card-v1' (register 2026-12-31-card13-weather-high-history). No network; the first of two programs.
//   node research/card13/wx.mjs fit   <weather folder> <data folder> <out folder>   readings to 2025-03-31, no price, no result
//   node research/card13/wx.mjs judge <weather folder> <data folder> <out folder>   the days kept aside, once
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { feePerShare } from "../../src/lib/bet-value.ts";
const [cmd, wx, data, out] = process.argv.slice(2);
const CITY = { AUS: ["KAUS", 6], CHI: ["KMDW", 6], DEN: ["KDEN", 7], LAX: ["KLAX", 8], MIA: ["KMIA", 5], NY: ["KNYC", 5], PHIL: ["KPHL", 5] }, CITIES = Object.keys(CITY);
const MODELS = ["gfs_seamless", "ecmwf_ifs025", "icon_seamless"], FIT = ["2024-03-01", "2025-03-31"], ASIDE = ["2025-04-01", "2025-11-24"], BESIDE = ["2024-04-01", "2025-03-31"];
const LS = [10, 30, 100, 300, 1000, 3000], C1 = [0, 0.25, 0.5, 0.75, 1], C2 = [0, 0.15, 0.3, 0.45], C0 = Array.from({ length: 21 }, (_, i) => (i - 10) / 10);
const num = (d) => Math.round(Date.parse(`${d}T00:00:00Z`) / 864e5), iso = (n) => new Date(n * 864e5).toISOString().slice(0, 10), sum = (a) => a.reduce((x, y) => x + y, 0), mean = (a) => sum(a) / a.length;
const six = (x) => Math.round(x * 1e6) / 1e6;
// ---------- readings and forecasts; nothing after `last` is kept
function load(last) {
  const F = {}, Y = {};
  for (const c of CITIES) {
    const [st, off] = CITY[c]; F[c] = new Map(); Y[c] = new Map();
    for (const [d, v] of JSON.parse(readFileSync(`${wx}/weather-bias-acis-${st}.json`, "utf8")).data) if (d >= "2024-02-01" && d <= last && /^-?\d+$/.test(String(v))) Y[c].set(num(d), +v);
    for (const y of ["2024", "2025"]) {
      const h = JSON.parse(readFileSync(`${wx}/weather-bias-om-${st}-${y}.json`, "utf8")).hourly, by = new Map();
      h.time.forEach((t, i) => { if (+t.slice(11, 13) <= 23 - off && t.slice(0, 10) <= last) { const d = t.slice(0, 10); if (!by.has(d)) by.set(d, []); by.get(d).push(i); } });
      for (const [d, ii] of by) {
        const f = MODELS.map((m) => { const v = ii.map((i) => h[`temperature_2m_previous_day1_${m}`][i]); return ii.length === 24 - off && v.every((x) => x != null) ? Math.max(...v) : null; });
        if (f.every((x) => x != null)) F[c].set(num(d), { f, m: mean(f) });
      }
    }
  }
  return { F, Y };
}
function units({ F, Y }, from, to) {
  const us = [];
  for (let d = num(from); d <= num(to); d++) for (const [ci, c] of CITIES.entries()) {
    const now = F[c].get(d); if (!now) continue;
    const past = []; for (let k = 2; k <= 22; k++) if (F[c].has(d - k) && Y[c].has(d - k)) past.push([F[c].get(d - k), Y[c].get(d - k)]);
    if (past.length < 10) continue;
    const miss = past.map(([f, y]) => y - f.m), a = mean(miss), S = Math.max(1, Math.sqrt(sum(miss.map((v) => (v - a) ** 2)) / (miss.length - 1)));
    const apart = (i) => now.f[i] - now.m - mean(past.map(([f]) => f.f[i] - f.m)), week = []; for (let k = 2; k <= 8; k++) if (Y[c].has(d - k)) week.push(Y[c].get(d - k));
    const D = iso(d), doy = d - num(`${D.slice(0, 4)}-01-01`) + 1, w = (2 * Math.PI * doy) / 365.25;
    us.push({ c, ci, d, month: D.slice(0, 7), m: now.m, a, lnS: Math.log(S), S, lnD: Math.log(0.5 + Math.max(...now.f) - Math.min(...now.f)), x: [1, a, apart(0), apart(1), week.length >= 5 ? now.m - mean(week) : 0, Math.sin(w), Math.cos(w)], y: Y[c].get(d) ?? null });
  }
  return us;
}
// ---------- the fit
function solve(A, b) { const n = b.length, M = A.map((r, i) => [...r, b[i]]); for (let i = 0; i < n; i++) { let p = i; for (let j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j; [M[i], M[p]] = [M[p], M[i]]; for (let j = i + 1; j < n; j++) { const k = M[j][i] / M[i][i]; if (k) for (let l = i; l <= n; l++) M[j][l] -= k * M[i][l]; } } const x = Array(n).fill(0); for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j]; x[i] = s / M[i][i]; } return x; }
const K = 7;
function middles(us, L) {
  const rms = Array.from({ length: K }, (_, k) => Math.sqrt(mean(us.map((u) => u.x[k] ** 2))) || 1), n = K * (1 + CITIES.length), A = Array.from({ length: n }, () => Array(n).fill(0)), b = Array(n).fill(0);
  for (const u of us) { const z = u.x.map((v, k) => v / rms[k]), at = [0, K * (1 + u.ci)], e = u.y - u.m; for (const p of at) for (let i = 0; i < K; i++) { b[p + i] += z[i] * e; for (const q of at) for (let j = 0; j < K; j++) A[p + i][q + j] += z[i] * z[j]; } }
  for (let i = 0; i < n; i++) A[i][i] += i < K ? 1 : L;
  const s = solve(A, b); return CITIES.map((_, c) => rms.map((r, k) => (s[k] + s[K * (1 + c) + k]) / r));
}
const mid = (B, u) => u.m + sum(u.x.map((v, k) => v * B[u.ci][k]));
function erfc(x) { // by series and continued fraction, to about 1e-15
  const z = Math.abs(x); let r;
  if (z < 2.5) { let t = z, s = z; for (let n = 1; n < 120; n++) { t *= (-z * z) / n; s += t / (2 * n + 1); } r = 1 - (2 / Math.sqrt(Math.PI)) * s; }
  else { let f = 0; for (let k = 80; k > 0; k--) f = (k / 2) / (z + f); r = Math.exp(-z * z) / Math.sqrt(Math.PI) / (z + f); }
  return x < 0 ? 2 - r : r;
}
const F = { normal: (z) => 0.5 * erfc(-z / Math.SQRT2), logistic: (z) => 1 / (1 + Math.exp((-z * Math.PI) / Math.sqrt(3))) };
const width = (g, u) => Math.max(1, Math.exp(g.c0 + g.c1 * u.lnS + g.c2 * u.lnD));
const chance = (g, middle, w, lo, hi) => (hi === Infinity ? 1 : F[g.curve]((hi + 0.5 - middle) / w)) - (lo === -Infinity ? 0 : F[g.curve]((lo - 0.5 - middle) / w));
function fit(us) {
  const months = [...new Set(us.map((u) => u.month))], left = {};
  for (const L of LS) left[L] = new Map();
  for (const mo of months) { const te = us.filter((u) => u.month === mo), a = Math.min(...te.map((u) => u.d)), b = Math.max(...te.map((u) => u.d)), tr = us.filter((u) => u.d < a - 22 || u.d > b + 22); for (const L of LS) { const B = middles(tr, L); for (const u of te) left[L].set(u, mid(B, u)); } }
  const mse = LS.map((L) => mean(us.map((u) => (u.y - left[L].get(u)) ** 2))), L = LS[mse.indexOf(Math.min(...mse))], out = left[L];
  let best = null;
  for (const curve of ["normal", "logistic"]) for (const c0 of C0) for (const c1 of C1) for (const c2 of C2) { const g = { curve, c0, c1, c2 }; let s = 0; for (const u of us) s -= Math.log(Math.max(0.001, chance(g, out.get(u), width(g, u), u.y, u.y))); s /= us.length; if (!best || s < best.loss - 1e-12) best = { ...g, loss: s }; }
  const { loss, ...g } = best;
  return { L, g, loss, mse, B: middles(us, L).map((r) => r.map(six)), out, months: months.length };
}
// ---------- contracts and cards
const inf = (s) => (s === "inf" ? Infinity : s === "-inf" ? -Infinity : +s);
const lines = (f) => readFileSync(`${data}/${f}`, "utf8").trim().split("\n").map((l) => l.split("\t"));
const contracts = (from, to) => lines("contracts.tsv").map(([t, city, day, lo, hi]) => ({ t, city, d: num(day), day, lo: inf(lo), hi: inf(hi) })).filter((c) => c.day >= from && c.day <= to);
function tenths(rows) { const T = Array.from({ length: 10 }, () => [0, 0, 0]); for (const r of rows) { const b = T[Math.min(9, Math.floor(r.p * 10))]; b[0]++; b[1] += r.p; b[2] += r.y; } return T.map(([n, p, y], i) => ({ tenth: i, rows: n, said: n ? six(p / n) : null, came: n ? six(y / n) : null, off: n ? six(Math.abs(p - y) / n) : null })); }
const worst = (T) => Math.max(...T.filter((x) => x.rows >= 200).map((x) => x.off));
function stat(cards, val) {
  if (!cards.length) return { n: 0, days: 0 };
  const v = cards.map(val), m = mean(v), by = new Map(); cards.forEach((c, i) => by.set(c.d, (by.get(c.d) ?? 0) + v[i] - m));
  const G = by.size, se = Math.sqrt((sum([...by.values()].map((x) => x * x)) * G) / (G - 1)) / v.length; return { n: v.length, days: G, mean: six(m), se: six(se), t: six(m / se) };
}
/** The card of each city and day: the most room at the near end; a tie goes to the first ticker, YES before NO. */
function cardsOf(rows, h, trades) {
  const best = new Map(), H = 3600e3;
  for (const r of [...rows].sort((a, b) => (a.t < b.t ? -1 : 1))) for (const side of ["yes", "no"]) {
    const list = trades.get(`${r.t} ${side}`), first = list?.[0]; if (!first || first.at >= Date.parse(`${r.day}T05:00:00Z`)) continue;
    const price = first.price / 100, p = side === "yes" ? r.p : 1 - r.p, fee = feePerShare("kalshi", price, null), room = p - h - price - fee;
    if (first.price < 2 || first.price > 95 || room < 0.02 - 1e-9) continue;
    const k = `${r.city} ${r.d}`, had = best.get(k); if (had && had.room >= room - 1e-9) continue;
    const next = list.find((x) => x.at >= first.at + 60e3 && x.at <= first.at + H);
    best.set(k, { t: r.t, city: r.city, d: r.d, day: r.day, side, p, price, fee, room, count: first.count, won: side === "yes" ? r.y : 1 - r.y, next: next ? next.price / 100 : null });
  }
  return [...best.values()];
}
function tradesOf() { const T = new Map(); for (const [t, side, price, count, at, id] of lines("trades.tsv")) { const k = `${t} ${side}`; if (!T.has(k)) T.set(k, []); T.get(k).push({ price: +price, count: +count, at: +at, id }); } for (const l of T.values()) l.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)); return T; }
const gain = (c) => c.won - c.price - c.fee, second = (c) => c.won - c.next - feePerShare("kalshi", c.next, null);
function money(cards, honest) {
  const parts = {};
  for (const [name, mine] of [["high", cards.filter((c) => c.price > 0.2)], ["long-shot", cards.filter((c) => c.price <= 0.2)]]) {
    const days = [...new Set(mine.map((c) => c.d))].sort((a, b) => a - b), cut = days[Math.floor(days.length / 2)], all = stat(mine, gain), halves = [stat(mine.filter((c) => c.d < cut), gain), stat(mine.filter((c) => c.d >= cut), gain)], later = stat(mine.filter((c) => c.next != null), second);
    const group = (f) => Object.fromEntries([...new Set(mine.map(f))].sort().map((k) => { const s = stat(mine.filter((c) => f(c) === k), gain); return [k, { n: s.n, mean: s.mean, se: s.se }]; }));
    const verdict = all.n < 200 || all.days < 60 ? "too few to tell" : honest && all.mean > 0 && all.t >= 2.25 && halves.every((x) => x.mean > 0) && later.mean > 0 ? "passed" : "did not pass";
    parts[name] = { verdict, all, halves, later, noFee: stat(mine, (c) => c.won - c.price), meanPrice: mine.length ? six(mean(mine.map((c) => c.price))) : null, meanChance: mine.length ? six(mean(mine.map((c) => c.p))) : null, cameTrue: mine.length ? six(mean(mine.map((c) => c.won))) : null, byCity: group((c) => c.city), bySide: group((c) => c.side), byMonth: group((c) => c.day.slice(0, 7)), contractsInTrade: mine.length ? [...mine.map((c) => c.count)].sort((a, b) => a - b)[mine.length >> 1] : null };
  }
  return parts;
}
const miss = (us, f) => six(mean(us.map((u) => Math.abs(u.y - f(u)))));
if (cmd === "fit") {
  const us = units(load(FIT[1]), ...FIT).filter((u) => u.y != null), r = fit(us), at = new Map(us.map((u) => [`${u.c} ${u.d}`, u]));
  const rows = contracts(...FIT).flatMap((c) => { const u = at.get(`${c.city} ${c.d}`); return u ? [{ ...c, p: chance(r.g, r.out.get(u), width(r.g, u), c.lo, c.hi), y: u.y >= c.lo && u.y <= c.hi ? 1 : 0 }] : []; });
  const T = tenths(rows), h = Math.max(5, Math.ceil(100 * worst(T) + 3 - 1e-9)) / 100;
  writeFileSync(`${out}/frozen.json`, JSON.stringify({ L: r.L, g: r.g, h, cities: CITIES, B: r.B }, null, 1));
  writeFileSync(`${out}/left.tsv`, us.map((u) => `${u.c}\t${iso(u.d)}\t${r.out.get(u)}\t${width(r.g, u)}`).join("\n") + "\n");
  const res = { units: us.length, days: new Set(us.map((u) => u.d)).size, months: r.months, L: r.L, g: r.g, loss: six(r.loss), mse: r.mse.map(six), missF: { plain: miss(us, (u) => u.m), whole21: miss(us, (u) => u.m + u.a), ours: miss(us, (u) => r.out.get(u)) }, contracts: rows.length, tenths: T, worst: worst(T), h };
  writeFileSync(`${out}/fit-js.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res));
} else if (cmd === "judge") {
  if (existsSync(`${out}/judge-js.json`)) throw new Error("the days kept aside were read once already");
  const z = JSON.parse(readFileSync(`${out}/frozen.json`, "utf8")), us = units(load(ASIDE[1]), ...ASIDE), at = new Map(us.map((u) => [`${u.c} ${u.d}`, u])), end = new Map(lines("results.tsv").map(([t, r]) => [t, r === "yes" ? 1 : 0])), trades = tradesOf();
  let noResult = 0, noChance = 0;
  const rows = contracts(...ASIDE).flatMap((c) => { const u = at.get(`${c.city} ${c.d}`); if (!u) { noChance++; return []; } if (!end.has(c.t)) { noResult++; return []; } return [{ ...c, p: chance(z.g, mid(z.B, u), width(z.g, u), c.lo, c.hi), y: end.get(c.t) }]; });
  const T = tenths(rows), honest = worst(T) <= 0.05 + 1e-9, cards = cardsOf(rows, z.h, trades), read = us.filter((u) => u.y != null);
  const left = new Map(readFileSync(`${out}/left.tsv`, "utf8").trim().split("\n").map((l) => l.split("\t")).map(([c, d, m, w]) => [`${c} ${num(d)}`, [+m, +w]]));
  const old = contracts(...BESIDE).flatMap((c) => { const l = left.get(`${c.city} ${c.d}`); return l && end.has(c.t) ? [{ ...c, p: chance(z.g, l[0], l[1], c.lo, c.hi), y: end.get(c.t) }] : []; });
  const res = { contracts: rows.length, cityDays: us.length, days: new Set(us.map((u) => u.d)).size, noResult, noChance, honest, worst: worst(T), tenths: T, missF: { plain: miss(read, (u) => u.m), whole21: miss(read, (u) => u.m + u.a), ours: miss(read, (u) => mid(z.B, u)) }, cards: cards.length, parts: money(cards, honest), beside: { note: "in no bar", contracts: old.length, parts: money(cardsOf(old, z.h, trades), true) } };
  writeFileSync(`${out}/judge-js.json`, JSON.stringify(res, null, 1));
  writeFileSync(`${out}/cards-js.tsv`, cards.sort((a, b) => a.d - b.d || (a.city < b.city ? -1 : 1)).map((c) => [c.day, c.city, c.t, c.side, c.p.toFixed(9), c.price, c.fee, c.won, c.next ?? ""].join("\t")).join("\n") + "\n");
  writeFileSync(`${out}/rows-js.tsv`, rows.map((r) => `${r.t}\t${r.p.toFixed(9)}`).sort().join("\n") + "\n");
  console.log(JSON.stringify(res, null, 1));
}
