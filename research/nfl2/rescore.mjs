// nfl2 item 5 (2026-12-20): the projection model's season scoring (nfl-model.ts scoreSeason, each week scored from
// earlier weeks only) on the nflverse-built season, split so the change from the data source and the change from the
// added weeks 13-15 can be told apart. A description, not a test. No request.
//   node --experimental-strip-types research/nfl2/rescore.mjs
import { readFileSync } from "node:fs";
const { scoreSeason } = await import(new URL("../../src/lib/nfl-model.ts", import.meta.url).href);
const text = readFileSync(new URL("../../src/lib/nfl-season.ts", import.meta.url), "utf8");
const mark = "export const nflSeason: NflSeason = ";
const s = JSON.parse(text.slice(text.indexOf(mark) + mark.length).trim().replace(/;$/, ""));
const row = (label, sc) => {
  console.log(`${label}: weeks ${sc.fromWeek}-${sc.toWeek}, best ${sc.best}; random RB ${(100 * sc.random1.RB).toFixed(1)}% WR ${(100 * sc.random1.WR).toFixed(1)}% TE ${(100 * sc.random1.TE).toFixed(1)}%`);
  for (const v of sc.variants) console.log(`  ${v.variant.padEnd(29)} miss ${v.miss.toFixed(3)} n ${v.cases}  RB ${v.top1.RB.hits}/${v.top1.RB.n}  WR ${v.top1.WR.hits}/${v.top1.WR.n}  TE ${v.top1.TE.hits}/${v.top1.TE.n}`);
};
row("nflverse, weeks 5-12 only", scoreSeason(s.games.filter((g) => g.week <= 12), s.pos));
row("nflverse, weeks 13-15 only", (() => { const all = scoreSeason(s.games, s.pos); const early = scoreSeason(s.games.filter((g) => g.week <= 12), s.pos); return { ...all, fromWeek: 13, variants: all.variants.map((v) => { const e = early.variants.find((x) => x.variant === v.variant); const d = (k) => ({ hits: v.top1[k].hits - e.top1[k].hits, n: v.top1[k].n - e.top1[k].n }); return { ...v, cases: v.cases - e.cases, miss: (v.miss * v.cases - e.miss * e.cases) / (v.cases - e.cases), top1: { RB: d("RB"), WR: d("WR"), TE: d("TE") } }; }) }; })());
row("nflverse, weeks 5-15", scoreSeason(s.games, s.pos));
