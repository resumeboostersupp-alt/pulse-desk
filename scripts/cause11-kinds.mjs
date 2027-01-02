// cause11: description beside the one scoring of 2026-12-30-cause2-what-was-left (research/cause/round11.json). Written after the
// score, judged by nothing: the registered cells after the open split by the paper that was out by that minute, and how much of
// the day's move the first price already held. No size, time, cost or exit is added. Reads files outside the repository only.
//   node --max-old-space-size=1500 --experimental-strip-types scripts/cause11-kinds.mjs <parts dir> <rows.jsonl> <out.json>
import { writeFileSync } from "node:fs";
import { bySession, casesOf, cellsOf, describe, load, val } from "./cause2-study.mjs";

const AT = { open: (r) => val(r, "openX"), "+5": () => 575, "+15": () => 585, "+60": () => 630 }, LEAST = 30;
/** The company's paper the SEC had taken in before that minute, results first. */
export const outBy = (r, T) => (val(r, "resultsX") !== null && val(r, "resultsX") < T ? "results" : val(r, "newsX") !== null && val(r, "newsX") < T ? "other news paper" : "no paper");
const four = (v) => (v === null ? null : Number(v.toFixed(5))), mean = (v) => v.reduce((p, q) => p + q, 0) / v.length;
export function kindsOf(rows) {
  return cellsOf(1).filter((c) => c.cols[0].startsWith("in@")).map((c) => {
    const k = c.cols[0].slice(3), by = {};
    for (const kind of ["results", "other news paper", "no paper"]) {
      const mine = rows.filter((q) => q.r && val(q.r, "status") === 0 && outBy(q.r, AT[k](q.r)) === kind), { cases } = casesOf(mine, c), b = bySession(cases, (x) => x.before), a = bySession(cases, (x) => x.after);
      by[kind] = cases.length < LEAST ? { stockDays: cases.length } : { stockDays: cases.length, sessions: b.sessions, before: four(b.mean), after: four(a.mean) };
    }
    return { cell: c.name, by };
  });
}
/** Stocks up 5% or more at the first price: what that price held, and what the rest of the day added from there, in logs. */
export function gapOf(rows) {
  const up = rows.filter((q) => q.lot === "open" && q.what === "up" && q.r && val(q.r, "status") === 0 && Math.exp(val(q.r, "g@open") / 1e4) - 1 >= 0.05 - 1e-12), part = (v) => ({ stockDays: v.length, firstPrice: four(mean(v.map((q) => val(q.r, "g@open") / 1e4))), wholeDay: four(mean(v.map((q) => val(q.r, "g") / 1e4))) });
  return { all: part(up), endedUp15: part(up.filter((q) => Math.exp(val(q.r, "g") / 1e4) - 1 >= 0.15)) };
}
/** Looking back, as the entry asks: of days known to have ended as jumps or falls of 15%, the share of the move still to come at each time. */
export function lookingBack(rows) {
  const g = describe(rows).groups, left = (x) => ({ stockDays: x.stockDays, stillToCome: Object.fromEntries(Object.entries(x.shares).map(([k, v]) => [k, four(1 - v.share)])) });
  return Object.fromEntries(["jump", "fall"].map((k) => [k, { all: left(g[k].all), results: left(g[k].byKind.results), "other news paper": left(g[k].byKind.news), "no paper": left(g[k].byKind.none), minutesAfterThePaper: Object.fromEntries(Object.entries(g[k].stillToComeAfterThePaper).map(([p, v]) => [p, Object.fromEntries(Object.entries(v).map(([n, x]) => [n, four(x)]))])) }]));
}
if (process.argv[1]?.endsWith("cause11-kinds.mjs")) {
  const [dir, rowsFile, out] = process.argv.slice(2), { rows } = load(dir, rowsFile);
  writeFileSync(out, `${JSON.stringify({ registerId: "2026-12-30-cause2-what-was-left", note: "Description, made after the scoring. Judged by nothing.", kinds: kindsOf(rows), gap: gapOf(rows), lookingBack: lookingBack(rows) }, null, 1)}\n`);
}
