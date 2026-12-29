// algo19: how many due days does the weekly scan need? Made-up days only, seeded; no stored row is read.
//   node --experimental-strip-types research/algo19/made-up.mjs
// Twenty slices; a slice's day is a normal figure with swing 1. A real weak spot adds `size` swings to one slice.
// For scale, from audits already printed: Weather against the price is about 0.9 of its day's swing, Props 0.7, Chicago alone 0.5.
import { scan, SLICES } from "../../src/lib/algo19/weekly.ts";

let s = 1901;
const u = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const normal = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
const pct = (x, n) => Math.round((1000 * x) / n) / 10;
const RUNS = 4000;
const out = [];
for (const days of [30, 45, 60, 90, 120, 180]) {
  const line = { days, findDays: Math.floor(days * 0.6), laterDays: days - Math.floor(days * 0.6) };
  let any = 0, both = 0;
  for (let r = 0; r < RUNS; r++) {
    const named = scan(SLICES.map(() => Array.from({ length: days }, normal)), 0);
    if (named.length) any += 1;
    if (named.some((x) => x.held)) both += 1;
  }
  line.nothingWeak = { namesSomething: pct(any, RUNS), andItHolds: pct(both, RUNS) };
  for (const size of [0.3, 0.5, 0.9]) {
    let named = 0, held = 0;
    for (let r = 0; r < RUNS; r++) {
      const x = scan(SLICES.map((_, i) => Array.from({ length: days }, () => normal() + (i ? 0 : size))), 0).find((n) => n.slice === 0);
      if (x) named += 1;
      if (x?.held) held += 1;
    }
    line[`weakBy${size}`] = { named: pct(named, RUNS), andHeld: pct(held, RUNS) };
  }
  out.push(line);
}
console.log(JSON.stringify({ note: "percent of made-up scans; days unrelated, so kind to the scan", runs: RUNS, slices: SLICES.length, out }, null, 1));
