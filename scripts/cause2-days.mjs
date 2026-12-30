// cause2 (2026-12-30-cause2-when-the-move-began, 2026-12-30-cause2-what-was-left): which stock-days the minute reader asks
// for, by the entries' lots. From the kept daily prices, the drawn days of cause1 and the filing days; no request. The list
// is names and days, five lots, each stock-day once, SPY beside every request. The three lots picked by what could be seen
// at the time are asked for together, session by session, so that few requests go out half empty:
//   drawn    the days drawn in cause1
// A day whose stored open, high or low is missing is in neither of the next two lots: a missing price is unknown, not a
// move (2026-12-30-cause2-days-drawn-again; the first draw read it as a fall of 100%).
//   open     every session: stocks that opened 4.5% or more from the close before
//   during   every session: stocks that were 4.5% or more from it at some time of the day
//   papers   results and other news papers by lot, whatever the stock did
//   moves    every other one-day jump and fall of 15% or more, with its nearest like stock
//   node --max-old-space-size=2600 --experimental-strip-types scripts/cause2-days.mjs <list dir> <bars dir> <days-right dir> <rise7 rows-main.jsonl> <out dir> <counts.json>
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import * as L from "../src/lib/rise/like.ts";
import { LIST_NAMES, MOST, lineOf } from "../src/lib/cause/minute-days.ts";
import { PICKS } from "../src/lib/cause/picks.ts";
import { readPicks } from "../src/lib/cause/units.ts";
import { draw } from "./cause1-picks.mjs";
import { READ } from "./cause3-count.mjs";
import { daysOf } from "./rise2-events.mjs";

export const SEED = "cause2 days 2026-12-30", FIRST = "2019-01-03", LAST = "2026-12-01", FAR = 0.045;
export const MANY = { open: [15, 10], during: [8, 4], papers: 500 };
const LOTS = ["drawn", "open", "during", "papers", "moves"], READ_WITH = { drawn: "drawn", open: "seen", during: "seen", papers: "seen", moves: "moves" };
export const lot = (...x) => createHash("sha256").update([SEED, ...x].join("|")).digest("hex");
/** Whether a session may be asked for: its session before counts too. */
export const isOpen = (from, to) => to >= FIRST && to <= LAST && !(from <= "2024-12-31" && to >= "2023-01-01");
/** A day's open, high and low as changes from the close before; null when one of them is missing. `r`: one stored unit over that close. */
export const changesOf = (o, h, l, r) => ([o, h, l].every((x) => typeof x === "number" && Number.isFinite(x) && x > 0) && r > 0 && Number.isFinite(r) ? [o * r - 1, h * r - 1, l * r - 1] : null);
export const UP = { open: (x) => x[1] >= FAR, during: (x) => x[2] >= FAR }, DOWN = { open: (x) => x[1] <= -FAR, during: (x) => x[3] <= -FAR };
export const lowest = (list, key, n) => list.map((x) => [key(x), x]).sort((p, q) => (p[0] < q[0] ? -1 : 1)).slice(0, n).map((x) => x[1]);

async function main([dir, bars, papersDir, rowsFile, outDir, countsFile]) {
  const { b, picks: moves } = await draw(dir, rowsFile, () => Infinity), T = b.days.length, no0 = new Map(b.days.map((d, t) => [Date.parse(`${d}T00:00:00Z`) / 86_400_000, t])), row = new Map(b.syms.map((s, i) => [s, i]));
  // far[t] = [i, open, high, low] of the main list, as changes from the close before
  const far = b.days.map(() => []), missing = {};
  for (const f of readdirSync(bars).filter((x) => /^bars-\d+\.json\.gz$/.test(x)).sort()) for (const x of JSON.parse(gunzipSync(readFileSync(`${bars}/${f}`))).symbols) {
    const i = row.get(x.s); if (i === undefined) continue;
    x.d.forEach((d, k) => { const t = no0.get(d); if (!(t > 0) || !isOpen(b.days[t - 1], b.days[t]) || !L.tradeable(b, i, t - 1) || !(b.C[i][t] > 0) || !(x.c[k] > 0)) return; 
      const r = b.C[i][t] / x.c[k] / b.C[i][t - 1], v = changesOf(x.o[k], x.h[k], x.l[k], r), m = (missing[b.days[t].slice(0, 4)] ??= { stockDays: 0, missingAPrice: 0, open: 0, high: 0, low: 0, shutOutThoughHighWasUp: 0, shutOutThoughLowWasDown: 0 }); m.stockDays++;
      if (!v) { m.missingAPrice++; for (const [name, z] of [["open", x.o[k]], ["high", x.h[k]], ["low", x.l[k]]]) if (!(z > 0)) m[name]++; if (x.h[k] > 0 && x.h[k] * r - 1 >= FAR) m.shutOutThoughHighWasUp++; if (x.l[k] > 0 && x.l[k] * r - 1 <= -FAR) m.shutOutThoughLowWasDown++; return; }
      const q = [i, ...v]; if (UP.open(q) || UP.during(q) || DOWN.open(q) || DOWN.during(q)) far[t].push(q);
    });
  }
  const seen = new Set(), want = LIST_NAMES.map(() => new Map()), rows = [], counts = Object.fromEntries(LOTS.map((k) => [k, { stockDays: 0, new: 0 }])), asked = {};
  // every membership goes to the study's own file, with the stored daily change to check the minutes against; the reader gets each stock-day once, under the first lot that has it
  const put = (list, t, i, what, more = {}) => {
    const s = b.syms[i], day = b.days[t], k = `${s}|${day}`, c = counts[list]; c.stockDays++; c[what] = (c[what] ?? 0) + 1; rows.push([list, what, s, b.days[t - 1], day, more.of ?? null, Number((b.C[i][t] / b.C[i][t - 1] - 1).toFixed(5))]);
    if (seen.has(k)) return; seen.add(k); c.new++; const w = want[LIST_NAMES.indexOf(READ_WITH[list])]; (w.get(t) ?? w.set(t, []).get(t)).push(s);
  };
  const at = new Map(b.days.map((d, t) => [d, t])), move = (list, p) => { if (!isOpen(p.from, p.to)) return false; put(list, at.get(p.to), row.get(p.s), p.kind === "J" ? "jump" : "fall"); return true; };
  const drawn = readPicks(PICKS), had = new Set(drawn.map((p) => `${p.kind}|${p.s}|${p.to}`));
  for (const p of drawn) { const of = `${p.s}|${p.to}`; if (move("drawn", p)) for (const s of p.like) put("drawn", at.get(p.to), row.get(s), "like", { of }); for (const [a, z] of p.ordinary) if (isOpen(a, z) && isOpen(p.from, p.to)) put("drawn", at.get(z), row.get(p.s), "ordinary", { of }); }
  for (let t = 1; t < T; t++) {
    if (!isOpen(b.days[t - 1], b.days[t])) continue;
    const by = (list) => (x) => lot(list, b.syms[x[0]], b.days[t]);
    for (const list of ["open", "during"]) for (const [what, ok, n] of [["up", UP[list], MANY[list][0]], ["down", DOWN[list], MANY[list][1]]]) { const all = far[t].filter(ok), c = counts[list]; c[`${what} held`] = (c[`${what} held`] ?? 0) + all.length; for (const x of lowest(all, by(`${list} ${what}`), n)) put(list, t, x[0], what); }
  }
  const papers = { results: new Map(), news: new Map() };
  const numbers = b.days.map((d) => Date.parse(`${d}T00:00:00Z`) / 86_400_000);
  for (const [s, x] of daysOf(papersDir)) {
    const i = row.get(s), days = new Map(); if (i === undefined) continue;
    // the session a paper of day d could first move: that day, or the next one with trading
    for (const [d, kind] of x.ev) { const t = numbers.findIndex((n) => n >= d); if (t > 0) (days.get(t) ?? days.set(t, new Set()).get(t)).add(kind); }
    for (const [t, k] of days) { const kind = k.has("earnings") ? "results" : READ.some((z) => k.has(z)) ? "news" : null; if (!kind || !isOpen(b.days[t - 1], b.days[t]) || !L.tradeable(b, i, t - 1)) continue; const y = b.days[t].slice(0, 4); (papers[kind].get(y) ?? papers[kind].set(y, []).get(y)).push([i, t]); }
  }
  for (const kind of ["results", "news"]) for (const [y, all] of [...papers[kind]].sort()) { counts.papers[`${kind} held ${y}`] = all.length; for (const [i, t] of lowest(all, ([i, t]) => lot(`papers ${kind}`, b.syms[i], b.days[t]), MANY.papers)) put("papers", t, i, kind); }
  for (const p of moves) if (!had.has(`${p.kind}|${p.s}|${p.to}`) && move("moves", p) && p.like[0]) put("moves", at.get(p.to), row.get(p.like[0]), "like", { of: `${p.s}|${p.to}` });

  const lines = [];
  LIST_NAMES.forEach((list, k) => {
    const days = [...want[k]].map(([t, s]) => [lot("order", list, b.days[t]), t, s]).sort((p, q) => (p[0] < q[0] ? -1 : 1));
    let n = 0; for (const [, t, s] of days) for (let j = 0; j < s.length; j += MOST) { lines.push(lineOf({ list, from: b.days[t - 1], to: b.days[t], part: j / MOST, symbols: s.slice(j, j + MOST) })); n++; }
    asked[list] = { units: n, sessions: days.length, stockDays: days.reduce((q, x) => q + x[2].length, 0) };
  });
  // the first draw's counts stay, named as withdrawn
  const had0 = existsSync(countsFile) ? JSON.parse(readFileSync(countsFile, "utf8")) : null, withdrawn = had0?.withdrawn ?? (had0 && { why: "a missing price was read as a fall of 100%; no minute price had been asked for", lots: had0.lots, asked: had0.asked, stockDays: had0.stockDays, units: had0.units, sha256: had0.sha256 });
  mkdirSync(outDir, { recursive: true });
  const text = `${lines.join("\n")}\n`; writeFileSync(`${outDir}/days.txt`, text); writeFileSync(`${outDir}/missing-by-year.json`, `${JSON.stringify(Object.fromEntries(Object.entries(missing).sort()), null, 1)}\n`); writeFileSync(`${outDir}/rows.jsonl`, `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`);
  writeFileSync(countsFile, `${JSON.stringify({ registerIds: ["2026-12-30-cause2-when-the-move-began", "2026-12-30-cause2-what-was-left", "2026-12-30-cause2-days-drawn-again"], note: "Counts of names and days only. No minute price was asked for.", seed: SEED, first: FIRST, last: LAST, lots: counts, asked, stockDays: seen.size, units: lines.length, sha256: createHash("sha256").update(text).digest("hex"), withdrawn }, null, 1)}\n`);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main(process.argv.slice(2));
