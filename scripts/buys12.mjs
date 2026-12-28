// buys12 (accurate BUY ratings, round 12): the league table of every judged stock and fund idea, pulled back for the
// number of ideas tried, and what each stock call the site shows has done against SPY. Registers
// 2026-12-28-buys12-stock-idea-league-table and 2026-12-28-buys12-shown-calls-against-spy (both descriptive).
//
//   node --experimental-strip-types scripts/buys12.mjs   (writes src/lib/buys12/results.ts and research/buys12/)
//
// No network, no prices, no clock: committed results files only, so the same commit always writes the same bytes.
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as S from "../src/lib/buys12/shrink.ts";
import { ENTRIES, IDEAS, LEFT_OUT, cellsOf } from "./buys12-map.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url)).replace(/\/$/, "");
export const LEAGUE = "2026-12-28-buys12-stock-idea-league-table", CALLS = "2026-12-28-buys12-shown-calls-against-spy";
const r6 = (x) => (x == null ? null : Math.round(x * 1e6) / 1e6), r4 = (x) => (x == null ? null : Math.round(x * 1e4) / 1e4);

export async function league(root = ROOT) {
  const all = [];
  for (const e of ENTRIES) all.push(...(await cellsOf(root, e)));
  const dropped = all.filter((c) => c.dropped), cells = all.filter((c) => !c.dropped);
  for (const c of cells) {
    c.stretches = c.blocks ?? S.stretchesOf(c.n, c.span, c.h);
    c.z = S.zOfT(c.t, c.stretches);
    c.p = S.tTail(c.t, Math.max(1, c.stretches - 1));
  }
  const { buys5FilingDay } = await import(`${root}/src/lib/buys5/words.ts`);
  const m = buys5FilingDay.family.m;
  S.adjusted(cells.map((c) => c.p), m).forEach((p, i) => (cells[i].adjusted = p));
  const priors = {};
  for (const cmp of ["spy", "others"]) {
    const mine = cells.filter((c) => c.cmp === cmp), z = mine.map((c) => c.z), ideas = mine.map((c) => c.idea);
    const fitted = S.fitPrior(z, ideas, "fitted"), zero = S.fitPrior(z, ideas, "zero");
    for (const c of mine) {
      const a = S.shrink(c.z, fitted), b = S.shrink(c.z, zero);
      Object.assign(c, { shrunkZ: a.z, shrunk: a.z * c.se, shrunkSd: a.sd * c.se, above: a.above, zeroShrunk: b.z * c.se, zeroAbove: b.above });
    }
    const own = mine.filter((c) => c.side === "own");
    priors[cmp] = { fitted, zero, cells: mine.length, ideas: fitted.ideas, aboveZeroRaw: mine.filter((c) => c.eff > 0).length, aboveZeroShrunk: mine.filter((c) => c.shrunk > 0).length, ownCells: own.length };
  }
  for (const c of cells) {
    c.per20 = (c.eff * 20) / c.per; c.shrunk20 = (c.shrunk * 20) / c.per;
    c.finds = S.smallestFound(c.se); c.halfPoint = S.chanceOfHalfPoint(c.se, c.per);
    const why = [];
    if (c.cost !== "after") why.push("before costs");
    if (c.seen !== "unseen") why.push("read on dates already used");
    if (c.stretches < 8) why.push("under 8 stretches");
    if (!(c.shrunk > 0 && c.above >= 0.95)) why.push(`chance above zero ${Math.round(c.above * 100)}%, not 95%`);
    if (c.fragile) why.push("later found fragile");
    c.fails = why; c.bar = why.length === 0;
  }
  const survivors = cells.filter((c) => c.bar && c.cmp === "spy"), leads = cells.filter((c) => c.bar && c.cmp === "others");
  const separate = [];
  for (const c of survivors) if (!separate.some((x) => x.idea === c.idea || x.kind === c.kind)) separate.push(c);
  const follows = separate.length >= 2 && survivors.some((c) => c.side === "own");
  return { cells, dropped, priors, m, survivors, leads, separate, follows };
}

/** Item 4. Every figure by path from a stored file. */
export async function shownCalls(root = ROOT) {
  const imp = async (f, k) => (await import(`${root}/src/lib/${f}.ts`))[k];
  const strict = (await imp("buys1/words", "buys1Strict")).confirmation, bad = await imp("buys11/results", "buys11Results"), swing = await imp("swing-results", "swingHistory");
  const formula = await imp("learn/learn8-arms", "learn8Ties"), attack = await imp("buys1/words", "buys1Attack"), ex = await imp("explosive4-results", "explosive4Stocks"), cheap = await imp("m7-vol-matched-results", "m7VolMatchedResults");
  const days = (a, b) => ((Date.parse(b) - Date.parse(a)) / 86400000) * (252 / 365.25);
  const row = (id, call, x) => ({ id, call, net: null, t: null, stretches: null, held: null, from: null, to: null, first: null, firstKind: null, note: null, ...x, sure: S.sureness(x.t ?? null, x.stretches ?? null) });
  const f20 = formula.horizons.find((h) => h.h === 20), old = attack.otherYears.formula, hit = ex.groups[0].primary;
  return [
    row("buy-test", "Stock BUY, in its test on later dates", { net: strict.spy.mean, t: strict.spy.t, stretches: S.stretchesOf(strict.dates, strict.dates * 5, 20), held: 20, from: "2020-04-01", to: "2026-12-01", first: "2028-01-31", firstKind: "first look" }),
    row("buy-all", "Stock BUY, every session since December 2012", { net: bad.bad.all.mean, held: 20, from: bad.bad.data.from, to: bad.bad.data.to, first: "2028-01-31", firstKind: "first look", note: `behind in ${bad.bad.byYear.filter((y) => y.value < 0).length} of ${bad.bad.byYear.length} calendar years; the stored reading gives no error for this figure` }),
    ...swing.families.map((f) => row(`swing-${f.id}`, `Swing setup: ${f.name}`, { net: f.full.meanExcess, t: f.full.nw.t, stretches: S.stretchesOf(f.full.weeks, f.full.weeks * 5, f.hold), held: f.hold, from: swing.data.from, to: swing.data.cutoff, first: "2027-12-31", firstKind: "judged by" })),
    row("value", "Value score (Undervalued)", { first: "2028-06-30", firstKind: "judged by", note: "too few companies have dated past filings stored" }),
    row("best-buys", "Best buys, the list", { first: "2027-06-30", firstKind: "judged by", note: "its readings (value, insiders) have no dated past" }),
    row("best-formula", "Best buys, the formula's top ten, on the year it was tested", { net: f20.mean, t: f20.t, stretches: S.stretchesOf(f20.dates, days(formula.report.from, formula.report.to) + 20, 20), held: 20, from: formula.report.from, to: formula.report.to, first: "2027-09-30", firstKind: "judged by", note: "one year only, and a later check marked it fragile: see the next line" }),
    row("best-formula-earlier", "Best buys, the formula's top ten, on earlier dates it had not seen", { net: old.mean, t: old.t, stretches: S.stretchesOf(old.n, old.n * 5, 20), held: 20, from: attack.otherYears.formula.byYear?.[0]?.year ?? "2016", to: "2024", first: "2027-09-30", firstKind: "judged by" }),
    row("explosive", "Explosive list", { from: hit.judge.from, to: hit.judge.to, note: `tested on finding big moves, not on money against SPY: of its 20 highest chances, ${Math.round(hit.arms.model.p20 * 100)} in 100 moved 25% or more within 10 sessions against ${Math.round(hit.judge.rate * 100)} in 100 of all stocks; of all such moves ${Math.round(hit.judge.up * 100)}% were up and ${Math.round(hit.judge.down * 100)}% down` }),
    ...cheap.arms.map((a) => row(`under10-${a.id}`, `Under $10: ${a.label.toLowerCase()}`, { first: "2027-12-31", firstKind: "judged by", note: `never measured against SPY; against stocks as volatile it was ${a.whole.mean.r1 >= 0 ? "ahead" : "behind"} by ${Math.abs(a.whole.mean.r1 * 100).toFixed(2)}% over 20 sessions after costs (t ${a.whole.z.r1.toFixed(1)}), which its test did not pass` })),
  ].map((x) => ({ ...x, net: r6(x.net), t: x.t == null ? null : Math.round(x.t * 100) / 100 }));
}

const pc = (x, d = 2) => `${x < 0 ? "-" : "+"}${Math.abs(x * 100).toFixed(d)}%`;
const cellRow = (c) => `| ${c.idea} | ${c.label.replace(/\|/g, "/").replace(/\.$/, "")} (${c.per} sessions) | ${c.side} | ${pc(c.eff)}${c.cost === "after" ? "" : " before costs"} | ${pc(c.eff - 1.96 * c.se)} to ${pc(c.eff + 1.96 * c.se)} | ${c.stretches} | ${c.seen === "unseen" ? "yes" : "no"} | ${pc(c.finds)} | ${Math.round(c.halfPoint * 100)}% | ${pc(c.shrunk)} | ${Math.round(c.above * 100)}% | ${Math.round(c.zeroAbove * 100)}% | ${c.adjusted >= 0.9995 ? "1" : c.adjusted.toFixed(3)} |`;
const HEAD = "| Idea | What was held | Side | Gain | 95% range | Separate stretches | New dates? | Smallest gain it could find | Chance to find half a point per 20 | Pulled back | Chance above zero | The same, centre held at zero | Adjusted p |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|";

export function markdown(L) {
  const part = (cmp, title) => `## ${title}\n\n${HEAD}\n${L.cells.filter((c) => c.cmp === cmp).sort((a, b) => b.above - a.above || b.shrunk20 - a.shrunk20).map(cellRow).join("\n")}\n`;
  return `# Every judged stock and fund idea, after costs\n\nWritten by scripts/buys12.mjs from stored results files; the rules are in the register entry ${LEAGUE}. One line a cell, never only an idea's best one. "Side": own it, stay out of it (avoid) or sell it short; for the last two, above zero means the idea worked. "Pulled back": the gain after allowing for how many ideas were tried. Today's listings only: companies that failed are missing.\n\n${part("spy", "Against SPY or the whole market")}\n${part("others", "Against other stocks, or the same fund on other days")}\n## Cells with no usable figure\n\n${L.dropped.map((d) => `- ${d.key}: ${d.dropped}`).join("\n")}\n\n## Judged entries left out\n\n${Object.entries(LEFT_OUT).map(([why, ids]) => `- ${why[0].toUpperCase()}${why.slice(1)} (${ids.length}): ${ids.join(", ")}`).join("\n")}\n`;
}

/** Years a forward test of a list as jumpy as the BUY needs to find a true gain of `gain` every 20 sessions, four times in five. */
function years(L, gain) {
  const c = L.cells.find((x) => x.idea === "stricter BUY" && x.cmp === "spy");
  return Math.round((((S.smallestFound(c.se * Math.sqrt(c.stretches)) / gain) ** 2 * 20) / 252) * 10) / 10;
}

export async function build(root = ROOT) {
  const L = await league(root);
  const short = (c) => ({ entry: c.entry, idea: c.idea, kind: c.kind, label: c.label, side: c.side, cmp: c.cmp, h: c.h, per: c.per, eff: r6(c.eff), se: r6(c.se), t: r4(c.t), stretches: c.stretches, cost: c.cost, seen: c.seen, finds: r6(c.finds), halfPoint: r4(c.halfPoint), shrunk: r6(c.shrunk), above: r4(c.above), zeroShrunk: r6(c.zeroShrunk), zeroAbove: r4(c.zeroAbove), adjusted: r4(c.adjusted), fails: c.fails });
  const rank = (cmp) => L.cells.filter((c) => c.cmp === cmp).sort((a, b) => b.above - a.above || b.shrunk20 - a.shrunk20);
  const prior = (p) => ({ centre: r4(p.centre), spread2: r4(p.spread2) });
  const side = (k) => { const p = L.priors[k]; return { cells: p.cells, ideas: p.ideas, fitted: prior(p.fitted), zero: prior(p.zero), aboveZeroRaw: p.aboveZeroRaw, aboveZeroShrunk: p.aboveZeroShrunk, medianFinds20: r6([...L.cells.filter((c) => c.cmp === k)].map((c) => (c.finds * 20) / c.per).sort((a, b) => a - b)[Math.floor(p.cells / 2)]), canFindHalfPoint: L.cells.filter((c) => c.cmp === k && c.halfPoint >= 0.8).length, top: rank(k).slice(0, 10).map(short) }; };
  const results = {
    league: { registerId: LEAGUE, yearsToTell: { half: years(L, 0.005), one: years(L, 0.01) }, entries: ENTRIES.length, leftOut: Object.values(LEFT_OUT).flat().length, ideas: Object.keys(IDEAS).length, cells: L.cells.length, dropped: L.dropped.length, m: L.m, smallestAdjusted: r4(Math.min(...L.cells.map((c) => c.adjusted))), againstSpy: side("spy"), againstOthers: side("others"), survivors: L.survivors.map(short), rankingLeads: L.leads.map(short), separateSurvivors: L.separate.length, combinedCallFollows: L.follows },
    calls: { registerId: CALLS, rows: await shownCalls(root) },
  };
  return { results, md: markdown(L), full: L.cells.map((c) => ({ ...short(c), path: c.path })) };
}
export const tsOf = (results) => `// Generated by scripts/buys12.mjs (registers ${LEAGUE}, ${CALLS}). Do not edit by hand.\nimport type { Buys12 } from "./types.ts";\n\nexport const buys12Results: Buys12 = ${JSON.stringify(results, null, 1)};\n`;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const b = await build();
  mkdirSync(`${ROOT}/research/buys12`, { recursive: true });
  writeFileSync(`${ROOT}/src/lib/buys12/results.ts`, tsOf(b.results));
  writeFileSync(`${ROOT}/research/buys12/league-table.md`, b.md);
  writeFileSync(`${ROOT}/research/buys12/league-cells.json`, `[\n${b.full.map((c) => JSON.stringify(c)).join(",\n")}\n]\n`);
  const l = b.results.league;
  console.log(JSON.stringify({ ...l, againstSpy: { ...l.againstSpy, top: undefined }, againstOthers: { ...l.againstOthers, top: undefined } }, null, 1));
  for (const k of ["againstSpy", "againstOthers"]) console.table(l[k].top.map((c) => ({ idea: c.idea, label: c.label.slice(0, 40), side: c.side, eff: c.eff, t: c.t, n: c.stretches, shrunk: c.shrunk, above: c.above, z0: c.zeroAbove, adj: c.adjusted, fails: c.fails.join("; ").slice(0, 60) })));
  console.table(b.results.calls.rows.map(({ id, net, t, stretches, sure }) => ({ id, net, t, stretches, sure })));
}
