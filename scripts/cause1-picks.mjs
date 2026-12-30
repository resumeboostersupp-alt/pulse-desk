// cause1 (2026-12-30-cause1-news-archive-and-its-clock): the days the first back-fill asks for, drawn by lot before any past
// headline is read: jumps, falls, two like stocks and two ordinary days for each. Reads the kept board and round 7's list
// only; no request; nothing after a day is read. Writes names and days, no price and no size.
//   node --max-old-space-size=2600 --experimental-strip-types scripts/cause1-picks.mjs <list dir> <rise7 rows-main.jsonl> <picks.ts> <counts.json>
import { createReadStream, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import * as L from "../src/lib/rise/like.ts";
import * as R from "../src/lib/rise/rises.ts";
import { pickLine, pickUnits } from "../src/lib/cause/units.ts";
import { sampleKey } from "../src/lib/tiingo-research.ts";
import { readBoard } from "./rise2-list.mjs";

export const SEED = "cause1 sample 2026-12-30";
export const STRATA = [["2026 from 04-29 to 12-24", "2026-04-29", "2026-12-24", 300], ...["2019", "2020", "2021", "2022", "2025"].map((y) => [y, `${y}-01-01`, `${y}-12-31`, 60]), ["2026 to 04-28", "2026-01-01", "2026-04-28", 60]];
const LINE = R.LINE[1], APART = 20, SPLITS = [1 / 2, 1 / 3, 1 / 4, 1 / 5, 1 / 10, 2 / 3];
export const plainSplit = (g) => SPLITS.some((s) => Math.abs(g / s - 1) <= 0.03);
/** The stratum a move belongs to: its whole window, the day after too, lies in it. */
export const stratumOf = (from, to) => STRATA.findIndex(([, a, b]) => from >= a && to <= b);

/** The whole lot: `most` turns a stratum's number into how many of each kind are taken (cause3 takes them all, by the same lot). */
export async function draw(dir, rowsFile, most = (want) => want) {
  const b = readBoard(dir), at = new Map(b.days.map((d, i) => [d, i])), row = new Map(b.syms.map((s, i) => [s, i])), T = b.days.length;
  const over = (i, t) => (b.C[i][t] > 0 && b.C[i][t - 1] > 0 && b.spy[t] > 0 && b.spy[t - 1] > 0 ? b.C[i][t] / b.C[i][t - 1] / (b.spy[t] / b.spy[t - 1]) - 1 : Number.NaN);
  const first = b.days.findIndex((d) => d >= "2019-01-01"), big = b.syms.map(() => []), moves = [];
  for await (const l of createInterface({ input: createReadStream(rowsFile) })) {
    if (!l) continue;
    const r = JSON.parse(l);
    if (r.w === 1 && r.held && !r.early && r.to >= "2019-01-01") moves.push({ kind: "J", i: row.get(r.s), a: at.get(r.from), t: at.get(r.to) });
  }
  let splits = 0, notUnderMiddle = 0;
  for (let t = first; t < T; t++) {
    const main = [];
    for (let i = 0; i < b.syms.length; i++) { const g = over(i, t); if (Math.abs(g) >= LINE) big[i].push(t); if (g === g && L.tradeable(b, i, t - 1)) main.push([i, g]); }
    const m = R.middle(Float64Array.from(main, (x) => x[1]).sort());
    for (const [i, g] of main) if (g <= -LINE) {
      if ((1 + g) / (1 + m) - 1 > -LINE) { notUnderMiddle++; continue; }
      if (plainSplit(b.C[i][t] / b.C[i][t - 1])) { splits++; continue; }
      if (!R.touchesHeldBack(b.days[t - 1], b.days[t])) moves.push({ kind: "F", i, a: t - 1, t });
    }
  }
  const picks = [], said = {};
  STRATA.forEach(([name, , , few], k) => {
    const want = most(few);
    const lot = (x) => sampleKey(`${x.kind}|${b.syms[x.i]}|${b.days[x.t]}`, SEED), mine = {};
    for (const kind of ["J", "F"]) {
      const all = moves.filter((x) => x.kind === kind && stratumOf(b.days[x.a], b.days[x.t]) === k).sort((p, q) => lot(p) - lot(q));
      mine[kind] = all.slice(0, want);
      said[name] = { ...said[name], [kind === "J" ? "jumps" : "falls"]: { held: all.length, drawn: mine[kind].length } };
    }
    // a jump, a fall, a jump: any part from the front holds both
    for (let n = 0; n < Math.max(mine.J.length, mine.F.length); n++) for (const kind of ["J", "F"]) {
      const x = mine[kind][n];
      if (!x) continue;
      const sign = kind === "J" ? 1 : -1, like = L.likeAt(b, x.i, x.a, (j) => sign * over(j, x.t) < LINE / 2);
      const days = [];
      for (let t = first + 1; t < T; t++) if (stratumOf(b.days[t - 1], b.days[t]) === k && L.tradeable(b, x.i, t - 1) && b.C[x.i][t] > 0 && !big[x.i].some((u) => Math.abs(u - t) < APART)) days.push(t);
      const ordinary = days.map((t) => [sampleKey(`ordinary|${b.syms[x.i]}|${b.days[t]}|${b.days[x.t]}`, SEED), t]).sort((p, q) => p[0] - q[0]).slice(0, 2).map(([, t]) => [b.days[t - 1], b.days[t]]);
      const s = said[name]; s.withLikeStocks = (s.withLikeStocks ?? 0) + (like ? 1 : 0); s.withTwoOrdinaryDays = (s.withTwoOrdinaryDays ?? 0) + (ordinary.length === 2 ? 1 : 0);
      picks.push({ kind, s: b.syms[x.i], from: b.days[x.a], to: b.days[x.t], like: (like?.ids ?? []).slice(0, 2).map((j) => b.syms[j]), ordinary });
    }
  });
  return { b, picks, said, leftOut: { leftOutAsPlainSplits: splits, leftOutNotUnderTheMiddleStock: notUnderMiddle } };
}
async function main([dir, rowsFile, out, counts]) {
  const { picks, said, leftOut } = await draw(dir, rowsFile), units = pickUnits(picks);
  for (const [name, a, z] of STRATA) said[name].windows = units.filter((u) => { const d = u.id.slice(2, 12); return d >= a && d <= z; }).length;
  writeFileSync(out, `// Written by scripts/cause1-picks.mjs (seed "${SEED}"); do not edit. Names and days drawn by lot before any past headline\n// was read (2026-12-30-cause1-news-archive-and-its-clock). No price, no size. See units.ts for the form of a line.\nexport const PICKS = \`${picks.map(pickLine).join("\n")}\n\`;\n`);
  writeFileSync(counts, `${JSON.stringify({ registerId: "2026-12-30-cause1-news-archive-and-its-clock", note: "Counts of names and days only. Nothing after a day was read.", strata: said, moves: picks.length, windows: units.length, stockWindows: units.reduce((n, u) => n + u.symbols.length, 0), falls: leftOut }, null, 1)}\n`);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main(process.argv.slice(2));
