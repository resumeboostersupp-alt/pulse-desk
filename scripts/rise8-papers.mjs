// rise8 (2026-12-30-rise8-papers-beside-rises): the stored papers no study had used, set beside round 7's rises by round 7's
// own line, and the count of "nothing found" made again with the like movers and the papers that earned a place.
//   SITE=... CRON_SECRET=... node scripts/rise1-fetch.mjs papers <papers dir>                     (first; database window)
//   node --max-old-space-size=2000 --experimental-strip-types scripts/rise8-papers.mjs <list dir> <papers dir> <counts7.json> <rows7 main> <rows7 small> <out.json> <rise8 main and small parts ...>
//   node ... scripts/rise8-papers.mjs page <list dir> <papers dir> <rows7 main> <rows7 small>      writes src/lib/rise/foreign-days.ts
// No request; no price is read.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import * as E from "../src/lib/rise/events.ts";
import { PAPERS, paperOf, papersOn } from "../src/lib/rise/papers-kinds.ts";
import { clears } from "../src/lib/rise/themes.ts";
import { bare, jsonl } from "./rise8-themes.mjs";

export const ID = "2026-12-30-rise8-papers-beside-rises";
const mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;
/** Each stock's papers as [session, kind], a paper on a day without trading moved to the next session. */
export function papersIn(dir, days) {
  const no = days.map((d) => Date.parse(`${d}T00:00:00Z`) / 86_400_000), on = (n) => { let lo = 0, hi = no.length; while (lo < hi) { const m = (lo + hi) >> 1; if (no[m] < n) lo = m + 1; else hi = m; } return lo; };
  const files = readdirSync(dir).filter((f) => /^papers-\d+\.json\.gz$/.test(f)).sort(), out = new Map(); let parts = 0;
  for (const f of files) { const j = JSON.parse(gunzipSync(readFileSync(`${dir}/${f}`)).toString("utf8")); if (j.clock !== "right") throw new Error(`${f}: another clock`); parts = j.parts; for (const x of j.symbols) out.set(x.s, x.papers.filter(([n]) => n >= no[0] && n <= no.at(-1)).map(([n, k]) => [on(n), paperOf(k)]).filter((z) => z[1])); }
  if (!files.length || files.length !== parts) throw new Error(`${files.length} of ${parts} parts`);
  return out;
}
/** Beside rises, and beside the others of each rise, with the months' range. */
export function pair(list, f, others) {
  const use = list.filter((r) => others(r).length);
  return use.length < 30 ? { n: use.length } : { n: use.length, ...E.monthRange(use.map((r) => ({ month: r.to.slice(0, 7), x: f(r.me) ? 1 : 0, y: mean(others(r).map((o) => (f(o) ? 1 : 0))) }))) };
}
/** Round 7's rows with their papers: one-session rises since 2019 with a filing list. */
export const withPapers = (rows, papers, at) => rows.filter((r) => r.w === 1 && !r.early && r.held).map((r) => ({ s: r.s, to: r.to, home: r.home, stored: (papers.get(r.s) ?? []).some((z) => z[1] === "foreign-news"), me: { news: r.news, joins: r.joins, p: papersOn(papers.get(r.s), at.get(r.to)) }, ordinary: r.ordinary.map((o) => ({ d: o.d, news: o.news, joins: o.joins, p: papersOn(papers.get(r.s), at.get(o.d)) })), like: (r.like ?? []).map((o) => ({ news: o.news, joins: o.joins, p: papersOn(papers.get(o.s), at.get(r.to)) })) }));

function main([dir, papersDir, counts7, main7, small7, out, ...parts]) {
  if (!JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries.some((e) => e.id === ID)) throw new Error("not registered");
  const { days, syms } = JSON.parse(readFileSync(`${dir}/board.json`, "utf8")), at = new Map(days.map((d, i) => [d, i])), papers = papersIn(papersDir, days), none7 = bare(JSON.parse(readFileSync(counts7, "utf8")).main.windows["1"].joined), res = { registerId: ID, stocksWithPapers: syms.filter((s) => papers.get(s)?.length).length, stored: {} };
  for (const s of syms) for (const [t, k] of papers.get(s) ?? []) { const z = (res.stored[k] ??= {}), y = days[t].slice(0, 4); z[y] = (z[y] ?? 0) + 1; }
  const group = new Map(parts.flatMap(jsonl).map((r) => [`${r.s}|${r.to}`, r]));
  for (const [list, file] of [["main", main7], ["small", small7]]) {
    const rows = withPapers(jsonl(file), papers, at), plain = rows.filter((r) => !r.me.news.length).map((r) => ({ ...r, ordinary: r.ordinary.filter((o) => !o.news.length), like: r.like.filter((o) => !o.news.length) })), table = (v) => Object.fromEntries(PAPERS.map(({ id, what }) => { const f = (o) => o.p.includes(id), p = pair(v, f, (r) => r.ordinary); return [id, { what, ...p, like: list === "main" ? pair(v, f, (r) => r.like) : null, earns: p.n >= 30 && clears(p) }]; }));
    const z = (res[list] = { risesWithoutNews: plain.length, kinds: table(plain), filesNoQuarterlyReport: { rises: plain.filter((r) => !r.home).length, withA6KStored: plain.filter((r) => !r.home && r.stored).length, kinds: table(plain.filter((r) => !r.home)) } });
    const got = PAPERS.map((p) => p.id).filter((k) => res.main.kinds[k].earns), left = (theme, o) => none7(o) && !theme && !o.p.some((k) => got.includes(k));
    const count = (v) => { const said = v.filter((r) => r.ordinary.length), me = (r) => left(group.get(`${r.s}|${r.to}`).me?.theme, r.me); return { rises: v.length, none: v.filter(me).length, usual: mean(said.map((r) => { const g = group.get(`${r.s}|${r.to}`).ordinary; return mean(r.ordinary.map((o, n) => { if (g[n].d !== o.d) throw new Error("rows differ"); return left(g[n].look?.theme, o) ? 1 : 0; })); })) }; };
    z.joined = got; z.asShown = count(rows); z.byHome = { files: count(rows.filter((r) => r.home)), filesNone: count(rows.filter((r) => !r.home)) };
  }
  writeFileSync(out, `${JSON.stringify(res, (k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toFixed(5)) : v), 1)}\n`);
  for (const l of ["main", "small"]) { console.log(l, res[l].risesWithoutNews, res[l].joined, JSON.stringify(res[l].asShown), JSON.stringify(res[l].byHome)); for (const [n, t] of [["all", res[l].kinds], ["no quarterly report", res[l].filesNoQuarterlyReport.kinds]]) for (const [k, v] of Object.entries(t)) console.log("  ", n, k, v.n, v.x, v.y, v.from, v.earns, "like", v.like?.y); }
}
/** For the stock pages: the big one-day rises since 2019 with a foreign company's 6-K beside them, as tickers and days. */
function page([dir, papersDir, ...rows7]) {
  const { days } = JSON.parse(readFileSync(`${dir}/board.json`, "utf8")), at = new Map(days.map((d, i) => [d, i])), papers = papersIn(papersDir, days), by = new Map(), zero = Date.parse("2019-01-01");
  for (const r of rows7.flatMap((f) => withPapers(jsonl(f), papers, at))) if (r.me.p.includes("foreign-news")) by.set(r.s, [...(by.get(r.s) ?? []), Math.round((Date.parse(r.to) - zero) / 86_400_000)]);
  const lines = [...by].sort((p, q) => (p[0] < q[0] ? -1 : 1)).map(([s, v]) => `${s}:${v.sort((p, q) => p - q).map((n) => n.toString(36)).join(",")}`);
  writeFileSync(new URL("../src/lib/rise/foreign-days.ts", import.meta.url), `// rise8: made by scripts/rise8-papers.mjs page from the study of ${days.at(-1)} (${ID}). A ticker, then its big one-day rises
// with a foreign company's 6-K on the day or the session before (days since 2019-01-01, base 36). Read on the server only.
export const FOREIGN_DAYS = \`
${lines.join("\n")}
\`;
`);
  console.log(lines.length, "stocks,", [...by.values()].flat().length, "rises");
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) { const a = process.argv.slice(2); if (a[0] === "page") page(a.slice(1)); else main(a); }
