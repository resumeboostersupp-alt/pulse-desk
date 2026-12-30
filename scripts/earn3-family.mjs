// earn3 (2026-12-30-earn3-company-news-right-clock): the two re-runs' 252 cells corrected as one family, beside the first
// runs' figures and the control on the late days of the same store. The scripts that made the files correct each part on
// its own; the words given here are the entry's. No request.
//   node --experimental-strip-types scripts/earn3-family.mjs <out.json> <results right> <news right> [<results late> <news late>]
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { judge } from "../src/lib/rise/after.ts";
import * as S from "../src/lib/sig21/study.ts";
import { registerPs } from "./sig21.mjs";

export const ID = "2026-12-30-earn3-company-news-right-clock", CELLS = 126;
const key = (c) => `${c.kind ?? "results"} ${c.group} ${c.h}`;
/** One family out of both files. Their own corrected p's and words are left behind. */
export function family(results, news, others) {
  for (const r of [results, news]) if (r.registerId !== ID) throw new Error(`a file of ${r.registerId}`);
  const cells = [...results.cells, ...news.cells].map(({ buy: _, avoid: __, word: ___, ...c }) => c);
  if (cells.length !== CELLS || new Set(cells.map(key)).size !== CELLS) throw new Error(`${cells.length} cells`);
  return judge(cells, others);
}
/** The entry's 2% line on the method: events with like stocks, the late days of today's store against the first runs. */
export const sameMethod = (late, first) => first.filter((c) => c.h === 21 && (c.group === "all" || c.group === "alone")).map((c) => { const l = late.find((x) => key(x) === key(c)); return { what: c.kind ?? "results", first: c.n, late: l?.n ?? 0, within: l != null && Math.abs(l.n / c.n - 1) <= 0.02 }; });

async function main([out, results, news, resultsLate, newsLate]) {
  const read = (f) => JSON.parse(readFileSync(f, "utf8")), repo = (f) => read(new URL(`../research/${f}`, import.meta.url));
  const others = [...(await registerPs(repo("register.json").entries.filter((e) => e.id !== ID))), ...new Array(S.MANY[S.BATCH_ID]).fill(1)];
  const first = [...repo("rise/round3-results.json").cells, ...repo("rise/round4-results.json").cells], late = resultsLate ? [...read(resultsLate).cells, ...read(newsLate).cells] : [];
  const brief = (c) => c && { n: c.n, overLike: c.overLike, overSpy: c.overSpy, t: c.tAvoid };
  const cells = family(read(results), read(news), others).map((c) => ({ ...c, lateSameStore: brief(late.find((x) => key(x) === key(c))) ?? null, firstRun: brief(first.find((x) => key(x) === key(c))) ?? null }));
  const method = late.length ? sameMethod(late, first) : null;
  writeFileSync(out, `${JSON.stringify({ registerId: ID, family: { own: 2 * cells.length, others: others.length }, method, cells }, null, 1)}\n`);
  if (method) console.table(method);
  for (const c of cells) if (c.n && (["all", "alone"].includes(c.group) || !["did not hold up", "too few to tell"].includes(c.word))) console.log(key(c).padEnd(26), String(c.n).padStart(6), (100 * c.overLike).toFixed(2), "late", c.lateSameStore ? (100 * c.lateSameStore.overLike).toFixed(2) : "-", "first", (100 * c.firstRun.overLike).toFixed(2), "p", c.buy.toFixed(3), c.avoid.toFixed(3), c.word);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main(process.argv.slice(2));
