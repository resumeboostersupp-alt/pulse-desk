// Asks whether the twelve-month-winners list can be narrowed to a better one.
//
//   npm run compare:plays      (needs the saved history from `npm run backtest:factors`)
//
// Each idea below was written down before it was scored. Every one starts from
// the same top tenth of twelve-month winners and keeps part of it. The
// yardstick is the plain top tenth itself, not the average stock: a narrower
// list earns its place only by beating the list it came from by two standard
// errors in both halves of history. Writes src/lib/plays-compare.ts.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p) => new URL(p, import.meta.url).href;
const { FACTORS, topTenth } = await import(at("../src/lib/factors.ts"));
const { curveOf } = await import(at("../src/lib/trend.ts"));

const cacheFile = fileURLToPath(new URL("../data/cache/monthly.json", import.meta.url));
if (!existsSync(cacheFile)) throw new Error("Run `npm run backtest:factors` first: it saves the monthly history this reads.");
const raw = new Map();
const months = new Set();
for (const [symbol, entries] of Object.entries(JSON.parse(readFileSync(cacheFile, "utf8")))) {
  raw.set(symbol, new Map(entries));
  for (const [m] of entries) months.add(m);
}
const calendar = [...months].sort().filter((m) => m >= "2000-01").slice(0, -1);
const series = new Map([...raw].map(([symbol, byMonth]) => [symbol, calendar.map((m) => byMonth.get(m) ?? null)]));

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
const byId = (id) => FACTORS.find((f) => f.id === id);
const momentum = byId("momentum");
const six = byId("momentum6");
const nearHigh = byId("nearhigh");
const lowVol = byId("lowvol");

/** Keeps the half of `picks` with the higher `value`. */
const betterHalf = (picks, value) => {
  const scored = picks.map((p) => ({ p, v: value(p.symbol) })).filter((x) => x.v != null && Number.isFinite(x.v));
  scored.sort((a, b) => b.v - a.v);
  return scored.slice(0, Math.ceil(scored.length / 2)).map((x) => x.p);
};

const IDEAS = [
  {
    id: "pullback",
    label: "Winners that dipped last month",
    blurb: "The half of the list with the weaker latest month: a strong year, bought on a soft patch.",
    keep: (picks, i) => betterHalf(picks, (s) => -(series.get(s)[i] / series.get(s)[i - 1] - 1)),
  },
  {
    id: "still-rising",
    label: "Winners still rising last month",
    blurb: "The half of the list with the stronger latest month.",
    keep: (picks, i) => betterHalf(picks, (s) => series.get(s)[i] / series.get(s)[i - 1] - 1),
  },
  {
    id: "both-spans",
    label: "Winners on both six and twelve months",
    blurb: "Only the stocks that are also in the top tenth over six months.",
    keep: (picks, i) => {
      const also = new Set(topTenth(six, series, i).map((p) => p.symbol));
      return picks.filter((p) => also.has(p.symbol));
    },
  },
  {
    id: "near-high",
    label: "Winners near their one-year high",
    blurb: "The half of the list closest to its highest month-end close of the year.",
    keep: (picks, i) => betterHalf(picks, (s) => nearHigh.score(series.get(s), i)),
  },
  {
    id: "steadier",
    label: "The steadier winners",
    blurb: "The half of the list with the smaller month-to-month swings.",
    keep: (picks, i) => betterHalf(picks, (s) => lowVol.score(series.get(s), i)),
  },
  {
    id: "top-of-list",
    label: "The very top of the list",
    blurb: "The half of the list with the biggest twelve-month gain, which is the top twentieth of all stocks.",
    keep: (picks) => picks.slice(0, Math.ceil(picks.length / 2)),
  },
];

const half = (cases) => {
  const gaps = cases.map((c) => c.kept - c.list);
  const gap = mean(gaps);
  const variance = gaps.reduce((a, b) => a + (b - gap) ** 2, 0) / Math.max(1, gaps.length - 1);
  const se = Math.sqrt(variance / Math.max(1, gaps.length));
  return { months: cases.length, kept: mean(cases.map((c) => c.kept)), list: mean(cases.map((c) => c.list)), gap, t: se > 0 ? gap / se : 0 };
};

const rows = [];
for (const idea of IDEAS) {
  const cases = [];
  for (let i = 12; i + 1 < calendar.length; i++) {
    const next = (symbol) => {
      const closes = series.get(symbol);
      return closes[i] != null && closes[i + 1] != null ? closes[i + 1] / closes[i] - 1 : null;
    };
    const picks = topTenth(momentum, series, i);
    const listReturns = picks.map((p) => next(p.symbol)).filter((r) => r != null);
    const keptReturns = idea.keep(picks, i).map((p) => next(p.symbol)).filter((r) => r != null);
    if (listReturns.length < 20 || keptReturns.length < 10) continue;
    cases.push({ kept: mean(keptReturns), list: mean(listReturns), size: keptReturns.length });
  }
  const cut = Math.floor(cases.length / 2);
  const first = half(cases.slice(0, cut));
  const second = half(cases.slice(cut));
  const kept = curveOf(cases.map((c) => c.kept));
  const list = curveOf(cases.map((c) => c.list));
  const verdict = first.t >= 2 && second.t >= 2 ? "better in both halves" : first.t <= -2 && second.t <= -2 ? "worse in both halves" : "no better";
  rows.push({
    id: idea.id,
    label: idea.label,
    blurb: idea.blurb,
    months: cases.length,
    size: Math.round(mean(cases.map((c) => c.size))),
    first,
    second,
    kept: { yearly: kept.yearly, swing: kept.swing, worstFall: kept.worstFall },
    list: { yearly: list.yearly, swing: list.swing, worstFall: list.worstFall },
    winMonths: cases.filter((c) => c.kept > c.list).length / Math.max(1, cases.length),
    verdict,
  });
}

const out = { generatedAt: new Date().toISOString(), stocks: series.size, from: calendar[13], to: calendar.at(-1), rows };
const header = `// Generated by \`npm run compare:plays\` (scripts/compare-plays.mjs). Do not edit by hand.
export type PlaysCompareHalf = { months: number; kept: number; list: number; gap: number; t: number };
export type PlaysCompareRow = { id: string; label: string; blurb: string; months: number; size: number; first: PlaysCompareHalf; second: PlaysCompareHalf; kept: { yearly: number; swing: number; worstFall: number }; list: { yearly: number; swing: number; worstFall: number }; winMonths: number; verdict: "better in both halves" | "worse in both halves" | "no better" };

export const playsCompare: { generatedAt: string; stocks: number; from: string; to: string; rows: PlaysCompareRow[] } = `;
const target = fileURLToPath(new URL("../src/lib/plays-compare.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(out)};\n`);

const pc = (x) => `${(100 * x).toFixed(2)}%`.padStart(7);
console.log(`${series.size} stocks, ${out.from} to ${out.to}. Each idea against the plain list of twelve-month winners.\n`);
for (const r of rows) {
  console.log(`${r.id.padEnd(13)} ~${String(r.size).padStart(3)} stocks  kept-minus-list/mo: 1st ${pc(r.first.gap)} (t ${r.first.t.toFixed(1)})  2nd ${pc(r.second.gap)} (t ${r.second.t.toFixed(1)})  | kept ${pc(r.kept.yearly)}/yr swing ${pc(r.kept.swing)} fall ${pc(r.kept.worstFall)}  list ${pc(r.list.yearly)}/yr swing ${pc(r.list.swing)} fall ${pc(r.list.worstFall)}  ${r.verdict}`);
}
console.log(`\nWrote ${target}`);
