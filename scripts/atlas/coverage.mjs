// Anchor coverage over every market in the archive, before any trade or outcome is read:
// per exchange x category, how many markets get an anchor, why the rest drop, and how many
// anchored markets each horizon applies to. Counts only. Eligibility (fills around T) is a
// stage-A step and is not computed here.
//
// Usage: node scripts/atlas/coverage.mjs [out.json]
import { readdirSync, writeFileSync } from "node:fs";
import { KALSHI as KDIR, POLY, readRows, ms, nyDate } from "./archive-io.mjs";
import { classifyKalshiSeries, atlasCategory } from "./kalshi-classify.mjs";
import { classify } from "./polymarket-classify.mjs";
import { kalshiAnchor, polymarketAnchor, kalshiSeriesTable } from "./anchors.mjs";
import { horizonsFor, polymarketCategory, KALSHI } from "./cells.mjs";

const out = { kalshi: {}, polymarket: {} };
const cell = (ex, cat) => (out[ex][cat] ??= { markets: 0, excluded: {}, anchored: 0, drops: {}, rules: {}, horizons: {} });
const bump = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };
const table = kalshiSeriesTable();
const catCache = new Map();

for (const f of readdirSync(KDIR + "markets/").filter((x) => x.endsWith(".parquet")).sort()) {
  for (const [tk, ev, title, ot, cl, st] of await readRows(KDIR + "markets/" + f, ["ticker", "event_ticker", "title", "open_time", "close_time", "status"])) {
    const series = String(ev ?? "").split("-")[0];
    let cat = catCache.get(series);
    if (cat === undefined) { cat = atlasCategory(classifyKalshiSeries(series, table[series]?.title0 ?? title)); catCache.set(series, cat); }
    const C = cell("kalshi", cat); C.markets++;
    const close = ms(cl);
    if (KALSHI.excludeSeriesPrefix.test(series)) { bump(C.excluded, "parlay (KXMVE)"); continue; }
    if (close > KALSHI.closeAfterExcluded) { bump(C.excluded, "close_time after 2025-11-25 22:00Z"); continue; }
    if (KALSHI.excludeStatus.has(st)) { bump(C.excluded, `status ${st}`); continue; }
    const a = kalshiAnchor({ ticker: tk, event_ticker: ev, title, open_time: ms(ot), close_time: close });
    if (a.drop) { bump(C.drops, a.drop); continue; }
    C.anchored++; bump(C.rules, a.rule);
    for (const h of horizonsFor("kalshi", a)) bump(C.horizons, h);
  }
}
for (const f of readdirSync(POLY + "markets/").filter((x) => x.endsWith(".parquet")).sort()) {
  for (const [slug, q, outs, end, cr] of await readRows(POLY + "markets/" + f, ["slug", "question", "outcomes", "end_date", "created_at"])) {
    let o = []; try { o = JSON.parse(outs || "[]"); } catch { /* ignored */ }
    const [c0, sub] = classify(q, slug, o); const cat = polymarketCategory(c0, sub);
    const C = cell("polymarket", cat); C.markets++;
    if (o.length !== 2) { bump(C.excluded, o.length >= 3 && o.length <= 7 ? "3-7 outcomes" : `outcomes ${o.length}`); continue; }
    const e = ms(end);
    if (!Number.isFinite(e)) { bump(C.excluded, "null end_date"); continue; }
    const a = polymarketAnchor({ slug, question: q, end: e, created: ms(cr), cat: c0, sub });
    if (a.drop) { bump(C.drops, a.drop); continue; }
    if (nyDate(a.anchor) > "2025-12-19") { bump(C.excluded, "anchor after 2025-12-19"); continue; }
    C.anchored++; bump(C.rules, a.rule);
    if (a.qChanged) bump(C, "questionDateUsed");
    for (const h of horizonsFor("polymarket", a)) bump(C.horizons, h);
  }
}
const totals = {};
for (const ex of ["kalshi", "polymarket"]) {
  const T = (totals[ex] = { markets: 0, excluded: 0, anchored: 0, dropped: 0 });
  for (const c of Object.values(out[ex])) { T.markets += c.markets; T.anchored += c.anchored; for (const v of Object.values(c.excluded)) T.excluded += v; for (const v of Object.values(c.drops)) T.dropped += v; }
}
const res = { totals, ...out };
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(res, null, 1));
console.log(JSON.stringify(totals));
for (const ex of ["kalshi", "polymarket"]) for (const [k, c] of Object.entries(out[ex]).sort()) {
  const d = Object.values(c.drops).reduce((a, b) => a + b, 0), x = Object.values(c.excluded).reduce((a, b) => a + b, 0);
  console.log(`${ex.padEnd(10)} ${k.slice(0, 46).padEnd(46)} markets ${String(c.markets).padStart(8)} excl ${String(x).padStart(7)} anchored ${String(c.anchored).padStart(8)} dropped ${String(d).padStart(7)} ${JSON.stringify(c.horizons)}`);
}
