// algo17, made-up series only: how often the alarm cries wolf, and how long it takes to notice a real break. No stored row,
// no network. Seeded, so it gives the same figures. The default is drift-v2 (2026-12-28-algo17-drift-alarm-v2-own-chance);
// "v1" gives the run that missed its bar (2026-12-28-algo17-drift-alarm-own-chance).
//   node --experimental-strip-types research/algo17/made-up.mjs [v1]
import { DRIFT, walk } from "../../src/lib/algo17/drift.ts";

const V1 = process.argv[2] === "v1", BAR = V1 ? 15 : DRIFT.bar, SEEDS = V1 ? [1701, 1702] : [1711, 1712];
const N = 20_000, STORED = 28, YEAR = 365;
let seed = 0;
const u = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const g = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
/** Days with a day-to-day swing of 1, each related to the one before by `rho`; `loud`: one day in seven is three times as noisy. */
function series(n, rho, { at = Infinity, by = 0, loud = false } = {}) {
  const out = [];
  let e = g();
  for (let i = 0; i < n; i++) { out.push(e * (loud && i % 7 === 0 ? 3 : 1) + (i >= at ? by : 0)); e = rho * e + Math.sqrt(1 - rho * rho) * g(); }
  return out;
}
const mid = (xs, q = 0.5) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor((s.length - 1) * q)]; };
const share = (x) => Math.round(x * 1000) / 1000;

const calm = [];
for (const [rho, loud] of [[0, false], [0.2, false], [0.4, false], [0.2, true]]) {
  seed = SEEDS[0];
  let one = 0, any = 0;
  for (let i = 0; i < N; i++) {
    let hit = 0;
    for (let f = 0; f < DRIFT.slots; f++) hit += walk(series(STORED + YEAR, rho, { loud }), BAR, true).alarms.length ? 1 : 0;
    one += hit; any += hit ? 1 : 0;
  }
  calm.push({ relatedDays: rho, loudDays: loud, oneFamilyAYear: share(one / N / DRIFT.slots), anyOfFourAYear: any / N, falseAlarmsAYear: share(one / N) });
}

// The rival: at each date the register already looks at Weather, the days since the last date against all earlier ones.
const D0 = Date.parse("2027-01-01"), dayNo = (d) => STORED + Math.round((Date.parse(d) - D0) / 86_400_000);
const LOOKS = [dayNo("2027-03-31"), dayNo("2027-06-30"), dayNo("2027-12-31")];
const stat = (xs) => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return [m, xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1) / xs.length]; };
function rival(xs, brk) {
  let from = STORED;
  for (const look of LOOKS) {
    const [a, va] = stat(xs.slice(0, from)), [b, vb] = stat(xs.slice(from, look));
    if (look > brk && (b - a) / Math.sqrt(va + vb) >= 2) return look - brk;
    from = look;
  }
  return Infinity;
}
const breaks = [];
for (const rho of [0, 0.2]) for (const by of [0.7, 0.9, 1.5]) {
  seed = SEEDS[1];
  const mine = [], other = [];
  let early = 0, sooner = 0;
  for (let i = 0; i < N; i++) {
    const at = STORED + Math.floor(u() * (dayNo("2027-12-01") - STORED + 1));
    const xs = series(LOOKS[2], rho, { at, by });
    const a = walk(xs, BAR, true).alarms[0];
    if (a && a.at < at) { early += 1; continue; }
    const m = a ? a.at - at + 1 : Infinity, r = rival(xs, at);
    mine.push(m); other.push(r);
    if (m < r) sooner += 1;
  }
  const tell = (xs) => ({ median: mid(xs), fourInFive: mid(xs, 0.8), neverIn2027: share(xs.filter((x) => x === Infinity).length / xs.length) });
  breaks.push({ relatedDays: rho, rise: by, series: mine.length, alarmBeforeBreak: early, alarm: tell(mine), waiting: tell(other), alarmSooner: share(sooner / mine.length) });
}
const own = calm[1], big = breaks.filter((b) => b.rise === 0.9);
const text = (k, v) => (v === Infinity ? "not in 2027" : v);
console.log(JSON.stringify({ version: V1 ? "drift-v1" : DRIFT.version, bar: BAR, series: N, calm, breaks,
  bars: { falseAlarms: own.anyOfFourAYear <= 0.2, sooner: big.every((b) => b.alarmSooner > 0.5), twoThirds: big.every((b) => b.alarm.median <= (2 / 3) * b.waiting.median) } }, text, 1));
