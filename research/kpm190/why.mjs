// kpm190 (register 2027-01-01-kpm190-long-shots-why-read): why our number for a temperature long shot was twice too high.
// Days 1 January to 31 March 2025 only, used before; no other line of a file is kept. No network.
//   node research/kpm190/why.mjs <weather folder> <card13 data folder> <card13 left.tsv>   writes why.json beside this file
import { readFileSync, writeFileSync } from "node:fs";
import { feePerShare } from "../../src/lib/bet-value.ts";
import { chance, lead, nightly, stat, sum, mean, six, tenths } from "./sums.mjs";
const [wx, data, leftFile] = process.argv.slice(2);
const FROM = "2025-01-01", TO = "2025-03-31", CUT = "2025-02-15", H = 0.07, HOUR = 3600e3;
const inDays = (d) => d >= FROM && d <= TO;
const ST = { AUS: "KAUS", CHI: "KMDW", DEN: "KDEN", LAX: "KLAX", MIA: "KMIA", NY: "KNYC", PHIL: "KPHL" };
const lines = (f) => readFileSync(f, "utf8").trim().split("\n").map((l) => l.split("\t"));
const left = new Map(lines(leftFile).filter((l) => inDays(l[1])).map(([c, d, m, w]) => [`${c} ${d}`, { m: +m, w: +w }]));
const read = new Map();
for (const c in ST) for (const [d, v] of JSON.parse(readFileSync(`${wx}/weather-bias-acis-${ST[c]}.json`, "utf8")).data) if (inDays(d) && /^-?\d+$/.test(String(v))) read.set(`${c} ${d}`, +v);
const inf = (s) => (s === "inf" ? Infinity : s === "-inf" ? -Infinity : +s);
const words = new Map(lines(`${data}/contracts.tsv`).filter((l) => inDays(l[2])).map(([t, city, day, lo, hi]) => [t, { t, city, day, lo: inf(lo), hi: inf(hi) }]));
const end = new Map(lines(`${data}/results.tsv`).filter(([t]) => words.has(t)).map(([t, r]) => [t, r === "yes" ? 1 : 0]));
const first = new Map();
for (const [t, side, price, , at, id] of lines(`${data}/trades.tsv`)) {
  const c = words.get(t); if (!c || +at >= Date.parse(`${c.day}T05:00:00Z`)) continue;
  const k = `${t} ${side}`, had = first.get(k); if (!had || +at < had.at || (+at === had.at && id < had.id)) first.set(k, { cents: +price, at: +at, id });
}
const rows = [...words.values()].flatMap((c) => { const u = left.get(`${c.city} ${c.day}`); return u && end.has(c.t) ? [{ ...c, u, p: chance(u.m, u.w, c.lo, c.hi), y: end.get(c.t), r: read.get(`${c.city} ${c.day}`) ?? null }] : []; }).sort((a, b) => (a.t < b.t ? -1 : 1));
// every side somebody bought in the window
const sides = rows.flatMap((r) => ["yes", "no"].flatMap((side) => {
  const f = first.get(`${r.t} ${side}`); if (!f || f.cents < 2 || f.cents > 95) return [];
  const price = f.cents / 100, p = side === "yes" ? r.p : 1 - r.p, fee = feePerShare("kalshi", price, null);
  return [{ ...r, side, price, p, fee, won: side === "yes" ? r.y : 1 - r.y, room: p - H - price - fee }];
}));
const best = new Map();
for (const s of sides) { if (s.room < 0.02 - 1e-9) continue; const k = `${s.city} ${s.day}`, had = best.get(k); if (!had || s.room > had.room + 1e-9) best.set(k, s); }
const picks = [...best.values()].filter((s) => s.price <= 0.2), high = best.size - picks.length, cheap = sides.filter((s) => s.price <= 0.2);
const gain = (s) => s.won - s.price - s.fee, old = (s) => s.day < CUT;
const said = (l, f = (s) => s.p) => (l.length ? { n: l.length, nights: new Set(l.map((s) => s.day)).size, said: six(mean(l.map(f))), cost: six(mean(l.map((s) => s.price))), came: six(mean(l.map((s) => s.won))) } : { n: 0 });
const again = (s, lo, hi, k = 1) => { const q = chance(s.u.m, s.u.w * k, s.lo + lo, s.hi + hi); return s.side === "yes" ? q : 1 - q; };
// ---- the mend: one number, from the older half
const w = lead(cheap.filter(old)), stays = (s) => w.w >= 0.05 && w.w * (s.p - s.price) >= s.fee + 0.02 - 1e-9;
const show = (l) => ({ ...said(l), byBet: stat(l, gain), byNight: nightly(l, gain) });
const city = (c) => { const u = [...left].filter(([k]) => k.startsWith(c)).filter(([k]) => read.has(k)).map(([k, x]) => read.get(k) - x.m); return { n: u.length, miss: six(mean(u)), usual: six(mean(u.map(Math.abs))) }; };
const month = (m) => { const u = [...left].filter(([k]) => k.includes(m) && read.has(k)).map(([k, x]) => read.get(k) - x.m); return { n: u.length, miss: six(mean(u)), usual: six(mean(u.map(Math.abs))) }; };
const yes = picks.filter((s) => s.side === "yes"), off = (s) => (s.r == null ? null : s.r < s.lo ? s.lo - s.r : s.r > s.hi ? s.r - s.hi : 0);
const middle = (s) => (s.lo === -Infinity ? s.hi : s.hi === Infinity ? s.lo : (s.lo + s.hi) / 2);
const nights = new Map(); for (const s of picks) nights.set(s.day, (nights.get(s.day) ?? 0) + 1);
const bands = [[-1, 0], [0, 0.05], [0.05, 0.1], [0.1, 0.15], [0.15, 0.2], [0.2, 0.3], [0.3, 1]];
const out = {
  registerId: "2027-01-01-kpm190-long-shots-why-read", days: [FROM, TO], cityDays: left.size, ranges: rows.length, readingAgreesWithEnd: [rows.filter((r) => r.r != null && (r.r >= r.lo && r.r <= r.hi ? 1 : 0) === r.y).length, rows.filter((r) => r.r != null).length],
  sameAsCard13: { longShots: picks.length, others: high, byMonth: Object.fromEntries(["2025-01", "2025-02", "2025-03"].map((m) => [m, six(mean(picks.filter((s) => s.day.startsWith(m)).map(gain)))])) },
  q1: { allRanges: tenths(rows), cheapSides: said(cheap), byLead: bands.map(([a, b]) => ({ leadFrom: a, leadTo: b, ...said(cheap.filter((s) => s.p - s.price > a && s.p - s.price <= b)) })), picks: said(picks) },
  q2: { all: lead(cheap), older: w, newer: lead(cheap.filter((s) => !old(s))), yesOnly: lead(cheap.filter((s) => s.side === "yes")), everyPrice: lead(sides) },
  q3: {
    byCity: Object.fromEntries(Object.keys(ST).map((c) => [c, { ...city(c), picks: said(picks.filter((s) => s.city === c)) }])), byMonth: Object.fromEntries(["2025-01", "2025-02", "2025-03"].map((m) => [m, month(m)])),
    picksSaid: { asIs: six(mean(picks.map((s) => s.p))), edgeHalfDegreeDown: six(mean(picks.map((s) => again(s, -0.5, -0.5)))), edgeHalfDegreeUp: six(mean(picks.map((s) => again(s, 0.5, 0.5)))), width10Less: six(mean(picks.map((s) => again(s, 0, 0, 0.9)))), width20Less: six(mean(picks.map((s) => again(s, 0, 0, 0.8)))), width20More: six(mean(picks.map((s) => again(s, 0, 0, 1.2)))) },
    where: { yesPicks: yes.length, rangeWarmerThanOurMiddle: yes.filter((s) => middle(s) > s.u.m).length, degreesFromOurMiddle: six(mean(yes.map((s) => Math.abs(middle(s) - s.u.m)))), inTheRange: yes.filter((s) => off(s) === 0).length, oneDegreeOff: yes.filter((s) => off(s) === 1).length, further: yes.filter((s) => off(s) > 1).length },
    nights: { withAPick: nights.size, one: [...nights.values()].filter((n) => n === 1).length, two: [...nights.values()].filter((n) => n === 2).length, threeOrMore: [...nights.values()].filter((n) => n > 2).length },
  },
  mend: { w: w.w, half: { older: { asIs: show(picks.filter(old)), mended: show(picks.filter((s) => old(s) && stays(s))) }, newer: { asIs: show(picks.filter((s) => !old(s))), mended: show(picks.filter((s) => !old(s) && stays(s))) } }, both: { asIs: show(picks), mended: show(picks.filter(stays)) } },
};
writeFileSync(new URL("why.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
console.log(JSON.stringify(out, null, 1));
