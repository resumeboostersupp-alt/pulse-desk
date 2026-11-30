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

// Membership of the list month by month, for the ideas and hold rules that need its past.
const memberAt = new Map();
const membersOf = (i) => {
  if (!memberAt.has(i)) memberAt.set(i, new Set(topTenth(momentum, series, i).map((p) => p.symbol)));
  return memberAt.get(i);
};
IDEAS.push(
  {
    id: "new-entrant",
    label: "Names new to the list",
    blurb: "On the list this month and not on it last month.",
    keep: (picks, i) => (i < 13 ? [] : picks.filter((p) => !membersOf(i - 1).has(p.symbol))),
  },
  {
    id: "veteran",
    label: "Names on the list three months running",
    blurb: "On the list this month and each of the two before it.",
    keep: (picks, i) => (i < 14 ? [] : picks.filter((p) => membersOf(i - 1).has(p.symbol) && membersOf(i - 2).has(p.symbol))),
  },
);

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
    // The latest years alone, where the fewest failed companies are missing.
    recent: [60, 36].map((span) => ({ span, ...half(cases.slice(-span)) })),
  });
}

// A second question, also written down first: how long does a name stay worth
// its place? The list formed at one month-end is followed for the first,
// second, third, sixth and twelfth month after, each against the average
// stock over the same month. It says how stale a list can get.
const LAGS = [1, 2, 3, 6, 12];
const againstAll = (cases) => {
  const gaps = cases.map((c) => c.top - c.all);
  const gap = mean(gaps);
  const variance = gaps.reduce((a, b) => a + (b - gap) ** 2, 0) / Math.max(1, gaps.length - 1);
  const se = Math.sqrt(variance / Math.max(1, gaps.length));
  return { months: cases.length, gap, t: se > 0 ? gap / se : 0 };
};
const decay = [];
for (const lag of LAGS) {
  const cases = [];
  // Every lag is scored over the same formation months, so they can be compared.
  for (let i = 12; i + 12 < calendar.length; i++) {
    const move = (symbol) => {
      const closes = series.get(symbol);
      return closes[i + lag - 1] != null && closes[i + lag] != null ? closes[i + lag] / closes[i + lag - 1] - 1 : null;
    };
    const top = topTenth(momentum, series, i).map((p) => move(p.symbol)).filter((r) => r != null);
    const all = [...series.keys()].map(move).filter((r) => r != null);
    if (top.length < 20 || all.length < 200) continue;
    cases.push({ top: mean(top), all: mean(all) });
  }
  const cut = Math.floor(cases.length / 2);
  const first = againstAll(cases.slice(0, cut));
  const second = againstAll(cases.slice(cut));
  decay.push({ lag, months: cases.length, first, second, holds: first.t >= 2 && second.t >= 2 });
}
// How much of one month's list is still on the next month's.
let kept = 0;
let seen = 0;
for (let i = 13; i < calendar.length; i++) {
  const before = new Set(topTenth(momentum, series, i - 1).map((p) => p.symbol));
  const now = topTenth(momentum, series, i);
  if (!before.size || !now.length) continue;
  kept += now.filter((p) => before.has(p.symbol)).length / now.length;
  seen += 1;
}
const carried = seen ? kept / seen : 0;

// A third question: once a name is bought off the list, when should it be let
// go? Each rule buys a stock the month it enters the top tenth and keeps it
// until the stated exit. Written down before scoring. Scored against the
// average stock, like the list itself, with how long a name was typically held.
const scoreAll = (i) => {
  const scored = [];
  for (const [symbol, closes] of series) {
    let whole = true;
    for (let k = Math.max(0, i - 12); k <= i; k++) if (closes[k] == null) whole = false;
    if (!whole) continue;
    const score = momentum.score(closes, i);
    if (score != null && Number.isFinite(score)) scored.push({ symbol, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored;
};
const HOLDS = [
  { id: "monthly", label: "Sell when it leaves the top tenth", blurb: "The list as it stands: checked once a month, sold the month it drops off.", stay: (rankShare) => rankShare < 0.1 },
  { id: "top-fifth", label: "Sell when it leaves the top fifth", blurb: "Bought in the top tenth, kept while still in the top fifth, so a small slip does not force a sale.", stay: (rankShare) => rankShare < 0.2 },
  { id: "top-third", label: "Sell when it leaves the top third", blurb: "Bought in the top tenth, kept while still in the top third.", stay: (rankShare) => rankShare < 1 / 3 },
  { id: "top-half", label: "Sell when it leaves the top half", blurb: "Bought in the top tenth, kept until it is no better than the middle stock.", stay: (rankShare) => rankShare < 0.5 },
  { id: "one-year", label: "Hold for twelve months regardless", blurb: "Bought in the top tenth and sold a year later whatever happened.", fixed: 12 },
];
const holds = [];
for (const rule of HOLDS) {
  let held = new Map(); // symbol -> months held so far
  const cases = [];
  const stays = [];
  let size = 0;
  for (let i = 12; i + 1 < calendar.length; i++) {
    const scored = scoreAll(i);
    const share = new Map(scored.map((row, k) => [row.symbol, k / scored.length]));
    const next = new Map();
    for (const [symbol, age] of held) {
      const rankShare = share.get(symbol);
      const keep = rule.fixed ? age < rule.fixed : rankShare != null && rule.stay(rankShare);
      if (keep) next.set(symbol, age + 1);
      else stays.push(age);
    }
    for (const row of scored.slice(0, Math.max(1, Math.floor(scored.length * 0.1)))) if (!next.has(row.symbol)) next.set(row.symbol, 1);
    held = next;
    const move = (symbol) => {
      const closes = series.get(symbol);
      return closes[i] != null && closes[i + 1] != null ? closes[i + 1] / closes[i] - 1 : null;
    };
    const top = [...held.keys()].map(move).filter((r) => r != null);
    const all = [...series.keys()].map(move).filter((r) => r != null);
    if (top.length < 20 || all.length < 200) continue;
    cases.push({ top: mean(top), all: mean(all) });
    size += top.length;
  }
  const cut = Math.floor(cases.length / 2);
  const first = againstAll(cases.slice(0, cut));
  const second = againstAll(cases.slice(cut));
  const curve = curveOf(cases.map((c) => c.top));
  stays.sort((a, b) => a - b);
  holds.push({
    id: rule.id,
    label: rule.label,
    blurb: rule.blurb,
    months: cases.length,
    first,
    second,
    holds: first.t >= 2 && second.t >= 2,
    yearly: curve.yearly,
    swing: curve.swing,
    worstFall: curve.worstFall,
    size: Math.round(size / Math.max(1, cases.length)),
    // How long a name was kept, in months: the middle case and the mean.
    medianStay: stays.length ? stays[Math.floor(stays.length / 2)] : 0,
    meanStay: mean(stays),
    recent: againstAll(cases.slice(-60)),
  });
}

// A fourth question, for the Holdings page: what happened next to the stocks
// the page speaks about that are not on the list? Each group is held for the
// following month against the average stock. Written down before scoring.
//   left     on last month's list, not on this one (the page's "exit")
//   weakest  the bottom tenth by the same twelve-month measure
//   middle   everything between the top and bottom tenths
const GROUPS = [
  { id: "left", label: "Just dropped off the list", blurb: "On last month's winners list and not on this month's." },
  { id: "weakest", label: "The past year's weakest tenth", blurb: "The bottom tenth by the same twelve-month measure the list uses." },
  { id: "middle", label: "Everything in between", blurb: "Neither in the top tenth nor the bottom tenth." },
];
const groupCases = Object.fromEntries(GROUPS.map((g) => [g.id, []]));
for (let i = 13; i + 1 < calendar.length; i++) {
  const scored = scoreAll(i);
  if (scored.length < 200) continue;
  const tenth = Math.max(1, Math.floor(scored.length * 0.1));
  const top = new Set(scored.slice(0, tenth).map((r) => r.symbol));
  const move = (symbol) => {
    const closes = series.get(symbol);
    return closes[i] != null && closes[i + 1] != null ? closes[i + 1] / closes[i] - 1 : null;
  };
  const of = (symbols) => symbols.map(move).filter((r) => r != null);
  const all = of([...series.keys()]);
  if (all.length < 200) continue;
  const sets = {
    left: [...membersOf(i - 1)].filter((symbol) => !top.has(symbol)),
    weakest: scored.slice(-tenth).map((r) => r.symbol),
    middle: scored.slice(tenth, -tenth).map((r) => r.symbol),
  };
  for (const g of GROUPS) {
    const returns = of(sets[g.id]);
    if (returns.length >= 10) groupCases[g.id].push({ top: mean(returns), all: mean(all), size: returns.length });
  }
}
const groups = GROUPS.map((g) => {
  const cases = groupCases[g.id];
  const cut = Math.floor(cases.length / 2);
  const first = againstAll(cases.slice(0, cut));
  const second = againstAll(cases.slice(cut));
  const curve = curveOf(cases.map((c) => c.top));
  // A group lags when it trailed the average stock by two standard errors in both halves; it leads on the mirror of that.
  const verdict = first.t <= -2 && second.t <= -2 ? "lags in both halves" : first.t >= 2 && second.t >= 2 ? "leads in both halves" : "no different";
  return { ...g, months: cases.length, size: Math.round(mean(cases.map((c) => c.size))), first, second, recent: againstAll(cases.slice(-60)), yearly: curve.yearly, worstFall: curve.worstFall, verdict };
});

const out = { generatedAt: new Date().toISOString(), stocks: series.size, from: calendar[13], to: calendar.at(-1), rows, decay, carried, holds, groups };
const header = `// Generated by \`npm run compare:plays\` (scripts/compare-plays.mjs). Do not edit by hand.
export type PlaysCompareHalf = { months: number; kept: number; list: number; gap: number; t: number };
export type PlaysCompareRow = { id: string; label: string; blurb: string; months: number; size: number; first: PlaysCompareHalf; second: PlaysCompareHalf; kept: { yearly: number; swing: number; worstFall: number }; list: { yearly: number; swing: number; worstFall: number }; winMonths: number; verdict: "better in both halves" | "worse in both halves" | "no better"; recent: Array<PlaysCompareHalf & { span: number }> };

export type PlaysHoldRow = { id: string; label: string; blurb: string; months: number; first: { months: number; gap: number; t: number }; second: { months: number; gap: number; t: number }; holds: boolean; yearly: number; swing: number; worstFall: number; size: number; medianStay: number; meanStay: number; recent: { months: number; gap: number; t: number } };
export type PlaysGroupRow = { id: string; label: string; blurb: string; months: number; size: number; first: { months: number; gap: number; t: number }; second: { months: number; gap: number; t: number }; recent: { months: number; gap: number; t: number }; yearly: number; worstFall: number; verdict: "lags in both halves" | "leads in both halves" | "no different" };
export type PlaysDecayRow = { lag: number; months: number; first: { months: number; gap: number; t: number }; second: { months: number; gap: number; t: number }; holds: boolean };

export const playsCompare: { generatedAt: string; stocks: number; from: string; to: string; rows: PlaysCompareRow[]; decay: PlaysDecayRow[]; carried: number; holds: PlaysHoldRow[]; groups: PlaysGroupRow[] } = `;
const target = fileURLToPath(new URL("../src/lib/plays-compare.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(out)};\n`);

const pc = (x) => `${(100 * x).toFixed(2)}%`.padStart(7);
console.log(`${series.size} stocks, ${out.from} to ${out.to}. Each idea against the plain list of twelve-month winners.\n`);
for (const r of rows) {
  console.log(`${r.id.padEnd(13)} ~${String(r.size).padStart(3)} stocks  kept-minus-list/mo: 1st ${pc(r.first.gap)} (t ${r.first.t.toFixed(1)})  2nd ${pc(r.second.gap)} (t ${r.second.t.toFixed(1)})  | kept ${pc(r.kept.yearly)}/yr swing ${pc(r.kept.swing)} fall ${pc(r.kept.worstFall)}  list ${pc(r.list.yearly)}/yr swing ${pc(r.list.swing)} fall ${pc(r.list.worstFall)}  ${r.verdict}`);
}
console.log("\nLatest years only:");
for (const r of rows) console.log(`  ${r.id.padEnd(13)} ${r.recent.map((w) => `last ${w.span} months ${pc(w.gap)} (t ${w.t.toFixed(1)})`).join("   ")}`);
console.log(`\nHow long the list stays good (top tenth minus the average stock, in the Nth month after it was formed). ${(100 * carried).toFixed(0)}% of a list carries over to the next month.`);
for (const d of decay) console.log(`  month ${String(d.lag).padStart(2)}  1st ${pc(d.first.gap)} (t ${d.first.t.toFixed(1)})  2nd ${pc(d.second.gap)} (t ${d.second.t.toFixed(1)})  ${d.holds ? "holds" : "does not hold"}`);
console.log("\nWhen to let a name go (held group minus the average stock):");
for (const h of holds) console.log(`  ${h.id.padEnd(10)} ~${String(h.size).padStart(3)} held  1st ${pc(h.first.gap)} (t ${h.first.t.toFixed(1)})  2nd ${pc(h.second.gap)} (t ${h.second.t.toFixed(1)})  last 5y ${pc(h.recent.gap)} (t ${h.recent.t.toFixed(1)})  ${pc(h.yearly)}/yr swing ${pc(h.swing)} fall ${pc(h.worstFall)}  stay median ${h.medianStay} mean ${h.meanStay.toFixed(1)} months  ${h.holds ? "holds" : "does not hold"}`);
console.log("\nStocks off the list, next month against the average stock:");
for (const g of groups) console.log(`  ${g.id.padEnd(8)} ~${String(g.size).padStart(4)}  1st ${pc(g.first.gap)} (t ${g.first.t.toFixed(1)})  2nd ${pc(g.second.gap)} (t ${g.second.t.toFixed(1)})  last 5y ${pc(g.recent.gap)} (t ${g.recent.t.toFixed(1)})  ${pc(g.yearly)}/yr fall ${pc(g.worstFall)}  ${g.verdict}`);
console.log(`\nWrote ${target}`);
