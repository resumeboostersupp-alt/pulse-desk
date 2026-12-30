// rise9 (2026-12-30-rise9-before-the-rise, "lookBack"): what stood at the close before each one-day rise of 15% or more over
// SPY since 2019 (round 7's rises of the main list), beside the ordinary days of the same stocks. It looks back from rises,
// so it can never say how often a condition was followed by one: that is scripts/rise9-before.mjs.
//   node --max-old-space-size=2600 --experimental-strip-types scripts/rise9-back.mjs <list dir> <events dir> <extras.json> <days dir> <rows-main.jsonl> <out.json> <days-*.bin ...>   writes the counts, and days and letters (no price) for the stock pages
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DAY0 } from "../src/lib/rise/beside-words.ts";
import { FACTS } from "../src/lib/rise/before-words.ts";
import * as R from "../src/lib/rise/rises.ts";
import { COLS, ID, signsAt, world } from "./rise9-before.mjs";

/** The ten facts at the close of a: 1 there, 0 not, -1 not known. In the order of FACTS. */
export function factsAt(w, i, a, signs = signsAt(w, i, a)) {
  const f = w.moves.fifth[i * w.T + a + 1], c = w.C[i], g = a >= 21 && !R.touchesHeldBack(w.days[a - 21], w.days[a]) ? c[a] / c[a - 21] - 1 : Number.NaN;
  return [f > 4 ? -1 : f === 4 ? 1 : 0, Number.isFinite(g) ? (g >= 0.15 ? 1 : 0) : -1, Number.isFinite(g) ? (g <= -0.15 ? 1 : 0) : -1, ...signs];
}
/** For each fact: how many rises of those it is known for, and the share of the same stocks' ordinary days, each stock counted as often as it rose. */
export function backOf(rises, ordinary) {
  return FACTS.map((f, k) => {
    let n = 0, x = 0, both = 0, seen = 0, usual = 0;
    for (const [s, rows] of rises) {
      const r = rows.filter((v) => v[k] >= 0), o = (ordinary.get(s) ?? []).filter((v) => v[k] >= 0), there = r.filter((v) => v[k] === 1).length;
      n += r.length; x += there;
      if (r.length && o.length) { both += r.length; seen += there; usual += (r.length * o.filter((v) => v[k] === 1).length) / o.length; }
    }
    return { id: f.id, known: n, there: x, share: x / n, compared: both, shareCompared: seen / both, usual: usual / both };
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [dir, evDir, extras, daysDir, rowsFile, out, ...bins] = process.argv.slice(2), t0 = Date.now();
  if (!JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries.some((e) => e.id === ID)) throw new Error("not registered");
  const w = world(dir, evDir, extras, daysDir), at = new Map(w.days.map((d, t) => [d, t])), of = new Map(w.syms.map((s, i) => [s, i])), start = w.days.findIndex((d) => d >= DAY0), rises = new Map(), ordinary = new Map(), lines = []; let left = 0;
  for (const l of readFileSync(rowsFile, "utf8").split("\n")) {
    if (!l) continue;
    const r = JSON.parse(l); if (r.w !== 1 || r.early) continue;
    const i = of.get(r.s), a = at.get(r.from); if (i === undefined || a === undefined || w.days[a + 1] !== r.to) { left++; continue; }
    const f = factsAt(w, i, a); rises.set(r.s, [...(rises.get(r.s) ?? []), f]); lines.push([r.s, r.to, f]);
  }
  for (const b of bins) { const z = readFileSync(b), v = new Float64Array(z.buffer.slice(z.byteOffset, z.byteOffset + z.length)); for (let o = 0; o < v.length; o += COLS) { if (v[o + 1] < start) continue; const s = w.syms[v[o]]; if (!rises.has(s)) continue; if (!ordinary.has(s)) ordinary.set(s, []); ordinary.get(s).push(factsAt(w, v[o], v[o + 1], Array.from(v.subarray(o + 7, o + COLS)))); } }
  const facts = backOf(rises, ordinary), none = lines.filter(([, , f]) => !f.includes(1)).length, days = [...ordinary.values()].reduce((q, v) => q + v.length, 0);
  // no fact at all, among rises and the same stocks' ordinary days
  let both = 0, usual = 0; for (const [s, rows] of rises) { const o = ordinary.get(s); if (o?.length) { both += rows.length; usual += (rows.length * o.filter((v) => !v.includes(1)).length) / o.length; } }
  const res = { registerId: ID, what: "at the close before a one-day rise of 15% or more over SPY since 2019, stocks at $5 or more; and on ordinary days of the same stocks", rises: lines.length, stocks: rises.size, left, ordinaryDays: days, nothing: { rises: none, share: none / lines.length, usual: usual / both }, facts };
  writeFileSync(out, `${JSON.stringify(res, (k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toFixed(5)) : v), 1)}\n`);
  const by = new Map(); for (const [s, d, f] of lines) { const n = Math.round((Date.parse(d) - Date.parse(DAY0)) / 86_400_000).toString(36).padStart(3, "0"); by.set(s, [...(by.get(s) ?? []), n + FACTS.map((x, k) => (f[k] === 1 ? x.letter : "")).join("")]); }
  writeFileSync(new URL("../src/lib/rise/before-days.ts", import.meta.url), `// rise9: made by scripts/rise9-back.mjs (${ID}). A ticker, then its one-day rises of 15% or more over SPY
// since 2019 without 2023 and 2024, main list only: the day (days since 2019-01-01, base 36) and a letter for each thing there at the
// close BEFORE it (before-words.ts). Read on the server only. No price is here.
export const BEFORE_LIST = \`
${[...by].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([s, x]) => `${s}:${x.sort().join(",")}`).join("\n")}
\`;
`);
  console.log(JSON.stringify(res, null, 1), `${((Date.now() - t0) / 1000).toFixed(0)} s, ${Math.round(process.memoryUsage().rss / 1e6)} MB`);
}
