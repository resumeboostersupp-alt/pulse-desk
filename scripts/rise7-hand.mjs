// rise7: the left-over rises. The sheet one reader labels from, and what the left-overs share with one another.
//   node --max-old-space-size=2600 --experimental-strip-types scripts/rise7-hand.mjs sheet <list dir> <extras.json> <rows main> <counts.json> <closes dir> <yahoo cache dir> <sheet.txt> <draw.json>
//   node ... scripts/rise7-hand.mjs share <list dir> <extras.json> <rows main> <counts.json> <out.json>
//   node ... scripts/rise7-hand.mjs labels <rows main> <counts.json> <draw.json> <labels.json> <out.json>
// The sheet holds prices and stays outside the repository; the labels hold none. No request.
import { readFileSync, writeFileSync } from "node:fs";
import * as L from "../src/lib/rise/like.ts";
import * as Z from "../src/lib/rise/causes.ts";
import * as R from "../src/lib/rise/rises.ts";
import { sampleKey } from "../src/lib/tiingo-research.ts";
import { universe } from "../src/lib/universe-data.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";
import { readMarket } from "./rise3-after.mjs";
import { siteStocks } from "./rise1-list.mjs";
import { seriesOf, symbols, yahooKept } from "./rise2-list.mjs";
import { held } from "./rise7-causes.mjs";

export const SEED = "rise7 hand check 2026-12-30", DRAW = 160;
const jsonl = (f) => readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)), read = (f) => JSON.parse(readFileSync(f, "utf8"));
const pct = (x, k = 0) => (Number.isFinite(x) ? `${(100 * x).toFixed(k)}%` : "-");
/** One-session main-list rises since 2019 with no news and none of the joins that earned their place. */
export const leftOver = (rows, counts) => { const got = counts.main.windows["1"].joined; return rows.filter((r) => r.w === 1 && !r.early && r.held && !r.news.length && !got.some((k) => r.joins.includes(k))); };
export const drawn = (left) => left.map((r) => [sampleKey(`${r.s}|${r.w}|${r.to}`, SEED), r]).sort((a, b) => a[0] - b[0]).slice(0, DRAW).map((x) => x[1]);

function sheet([dir, extras, rowsFile, countsFile, closes, cache, out, drawFile]) {
  const { b, h } = held(dir, extras), left = leftOver(jsonl(rowsFile), read(countsFile)), draw = drawn(left), m = readMarket(dir), name = new Map(), at = new Map(b.days.map((d, i) => [d, i])), row = new Map(b.syms.map((s, i) => [s, i]));
  for (const x of [...universe.markets, ...cheapUniverse.markets]) { const s = x.s.toUpperCase().replace(/[-/]/g, "."); if (!name.has(s)) name.set(s, x.n ?? x.name ?? ""); }
  const need = new Set(draw.map((r) => r.s)), vol = new Map(), stocks = siteStocks();
  for (const x of symbols(closes, new Map([...need].filter((s) => stocks.has(s)).map((s) => [s, 1])))) if (need.has(x.s)) vol.set(x.s, { s: seriesOf(x), y: yahooKept(cache, x.s) });
  const lines = draw.map((r, k) => {
    const i = row.get(r.s), a = at.get(r.from), t = at.get(r.to), c = b.C[i], v = vol.get(r.s), q = v?.s.d.indexOf(r.to) ?? -1, usual = q > 0 ? v.s.vol.slice(Math.max(0, q - 20), q).filter((z) => z > 0).sort((p, z) => p - z) : [], y = v?.y;
    const near = []; for (const [kind, s] of h.events[i] ?? []) for (const e of s) if (e >= a - 10 && e <= t + 10) near.push(`${kind}${e - t >= 0 ? "+" : ""}${e - t}`);
    const g = r.industry ? Z.groupMove(b.C, b.spy, h.peers.get(r.industry) ?? [], i, a, t) : null;
    return `${k + 1}. ${r.s} | ${name.get(r.s)} | ${r.industry} | ${r.to} | ${pct(c[t] / c[a] - 1)} (SPY ${pct(b.spy[t] / b.spy[a] - 1, 1)}, industry ${g == null ? "-" : pct(g, 1)}, others jumping ${h.crowd[t] - 1}) | open ${pct(m.O[i][t] / c[a] - 1)} | shares ${usual.length && v.s.vol[q] ? `${(v.s.vol[q] / usual[usual.length >> 1]).toFixed(1)}x` : "-"} | Yahoo ${y?.close.has(r.to) && y.close.has(r.from) ? pct(y.close.get(r.to) / y.close.get(r.from) - 1) : "none"} | price then ${r.price.toPrecision(3)}, $${(r.dollars / 1e6).toFixed(1)}M a day | 21 before ${pct(c[a] / c[a - 21] - 1)}, day before ${pct(c[a] / c[a - 1] - 1)} | near: ${near.join(" ") || "nothing"} | also: ${r.joins.join(" ") || "-"}`;
  });
  writeFileSync(out, `${lines.join("\n")}\n`);
  writeFileSync(drawFile, `${JSON.stringify({ seed: SEED, from: left.length, drawn: draw.map((r) => `${r.s} ${r.to}`) }, null, 1)}\n`);
  console.log(draw.length, "of", left.length);
}

const mean = (a) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null), sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((p, q) => p + (q - m) ** 2, 0) / Math.max(1, a.length - 1)); }, mid = (a) => R.middle([...a].sort((p, q) => p - q));
function share([dir, extras, rowsFile, countsFile, out]) {
  const { b, h, extras: x } = held(dir, extras), m = readMarket(dir), rows = jsonl(rowsFile), left = leftOver(rows, read(countsFile)), at = new Map(b.days.map((d, i) => [d, i])), row = new Map(b.syms.map((s, i) => [s, i]));
  const results = b.syms.map((_, i) => [...(h.events[i]?.get("results") ?? []), ...(h.events[i]?.get("results-calendar") ?? [])].sort((p, q) => p - q));
  const gain = (n) => (i, a) => (a >= n ? Z.over(b.C[i], b.spy, a - n, a) : NaN);
  const FACTS = [
    ["price", "Price, dollars", (i, a) => b.P[i][a], Math.log], ["dollars", "Dollars traded a day, millions", (i, a) => b.D[i][a] / 1e6, Math.log], ["swing", "Usual daily swing", (i, a) => L.swingAt(b.C[i], a), Math.log],
    ["g21", "Gain over SPY, 21 sessions before", gain(21)], ["g63", "Gain over SPY, 63 sessions before", gain(63)], ["g252", "Gain over SPY, 252 sessions before", gain(252)],
    ["under", "Distance under the year's highest close", (i, a) => { let hi = 0; for (let t = Math.max(0, a - 251); t <= a; t++) if (b.C[i][t] > hi) hi = b.C[i][t]; return b.C[i][a] / hi - 1; }],
    ["results", "Sessions since the last results", (i, a) => { let v = NaN; for (const e of results[i]) if (e <= a) v = a - e; return v <= 130 ? v : NaN; }],
    ["fresh", "New to the market (60 sessions)", (i, a) => (a - h.first[i] < Z.CAUSE.fresh ? 1 : 0)], ["home", "Files no quarterly report we hold", (i) => (h.reports[i]?.length ? 0 : 1)],
    ["value", "Company value then, millions", (i, a) => (Z.valueThen(x.shares[b.syms[i]], b.C[i], b.P[i], a) ?? NaN) / 1e6, Math.log],
  ];
  const use = left.filter((r) => r.like.length >= 3), res = { leftOver: left.length, withLikeStocks: use.length, facts: {} };
  for (const [id, what, f, scale = (v) => v] of FACTS) {
    const p = [], q = [], raw = [], rawLike = [];
    for (const r of use) { const a = at.get(r.from), v = f(row.get(r.s), a), z = r.like.map((l) => f(row.get(l.s), a)).filter(Number.isFinite); if (!Number.isFinite(v) || !z.length) continue; p.push(scale(v)); q.push(mean(z.map(scale))); raw.push(v); rawLike.push(...z); }
    res.facts[id] = { what, n: p.length, mean: mean(raw), middle: mid(raw), likeMean: mean(rawLike), likeMiddle: mid(rawLike), apart: (mean(p) - mean(q)) / Math.sqrt((sd(p) ** 2 + sd(q) ** 2) / 2) };
  }
  // how much of the day's rise was there at the open: the left-overs beside the rises with company news
  const opens = (list) => { const o = list.map((r) => { const i = row.get(r.s), a = at.get(r.from), t = at.get(r.to), c = b.C[i]; return m.O[i][t] > 0 ? Math.log(m.O[i][t] / c[a]) / Math.log(c[t] / c[a]) : NaN; }).filter(Number.isFinite); return { n: o.length, middle: mid(o), underQuarter: mean(o.map((v) => (v < 0.25 ? 1 : 0))), overThreeQuarters: mean(o.map((v) => (v > 0.75 ? 1 : 0))) }; };
  res.thereAtTheOpen = { leftOver: opens(left), withNews: opens(rows.filter((r) => r.w === 1 && !r.early && r.held && r.news.length)) };
  // the same stocks again and again?
  const by = {}; for (const r of left) by[r.s] = (by[r.s] ?? 0) + 1; const n = Object.values(by).sort((p, q) => q - p);
  res.stocks = { different: n.length, once: n.filter((k) => k === 1).length, fiveOrMore: n.filter((k) => k >= 5).length, risesOfThose: n.filter((k) => k >= 5).reduce((p, q) => p + q, 0) };
  writeFileSync(out, `${JSON.stringify(res, (k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toPrecision(5)) : v), 1)}\n`);
  for (const f of Object.values(res.facts)) console.log(f.what.padEnd(44), f.n, f.middle?.toPrecision(3), f.likeMiddle?.toPrecision(3), f.apart.toFixed(2)); console.log(JSON.stringify(res.thereAtTheOpen), JSON.stringify(res.stocks));
}

function labels([rowsFile, countsFile, drawFile, labelsFile, out]) {
  const draw = drawn(leftOver(jsonl(rowsFile), read(countsFile))), kept = read(drawFile).drawn, l = read(labelsFile).labels;
  if (draw.length !== DRAW || draw.some((r, k) => `${r.s} ${r.to}` !== kept[k]) || l.length !== DRAW || l.some((x, k) => x.rise !== kept[k])) throw new Error("the labels are not of this draw");
  const tally = (f, use = l) => Object.fromEntries(Object.entries(Object.groupBy(use, f)).map(([k, v]) => [k, v.length]).sort((p, q) => q[1] - p[1]));
  const res = { drawn: DRAW, move: tally((x) => x.move), likely: tally((x) => x.likely), basis: tally((x) => x.basis), likelyWhereRemembered: tally((x) => x.likely, l.filter((x) => x.basis === "remembered")) };
  writeFileSync(out, `${JSON.stringify(res, null, 1)}\n`); console.log(res);
}
const [mode, ...rest] = process.argv.slice(2), run = { sheet, share, labels }[mode];
if (run) run(rest); else if (/rise7-hand/.test(process.argv[1] ?? "")) { console.error("usage: rise7-hand.mjs sheet|share|labels"); process.exit(2); }
