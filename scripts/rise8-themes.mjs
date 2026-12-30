// rise8 (2026-12-30-rise8-stocks-that-moved-with-it): beside each big one-day rise where round 7 found nothing, had the 20
// stocks that usually move like it risen too; and the same on its ordinary days, for like stocks, and for 20 stocks by lot.
//   node --max-old-space-size=2600 --experimental-strip-types scripts/rise8-themes.mjs mark <list dir> <counts7.json> <rows.jsonl of rise7> <part> <parts> <out.jsonl>
//   node --experimental-strip-types scripts/rise8-themes.mjs count <counts7.json> <out.json> <main parts ...> -- <small parts ...>
//   node --max-old-space-size=2600 --experimental-strip-types scripts/rise8-themes.mjs page <list dir> <main and small parts ...>      writes src/lib/rise/moved-days.ts
//   node --max-old-space-size=2600 --experimental-strip-types scripts/rise8-themes.mjs weekly <list dir> <from> <to> <out.json> <main parts ...>
//   node --experimental-strip-types scripts/rise8-themes.mjs labels <labels.json> <out.json> <main parts ...>
// Rows stay outside the repository. Prices choose and measure; nothing after the day is read. No request.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as M from "../src/lib/rise/themes.ts";
import * as E from "../src/lib/rise/events.ts";
import * as L from "../src/lib/rise/like.ts";
import * as R from "../src/lib/rise/rises.ts";
import * as Z from "../src/lib/rise/causes.ts";
import { lots } from "../src/lib/buytest/worlds.ts";
import { universe } from "../src/lib/universe-data.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";
import { readBoard } from "./rise2-list.mjs";
import { industries } from "./rise5-waves.mjs";

export const ID = "2026-12-30-rise8-stocks-that-moved-with-it";
export const jsonl = (f) => readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)), read = (f) => JSON.parse(readFileSync(f, "utf8"));
const round = (k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toFixed(5)) : v);

/** The kept board, every stock's moves made ready. */
export function market(dir) {
  const b = readBoard(dir), ind = industries(), name = new Map();
  for (const m of [...universe.markets, ...cheapUniverse.markets]) { const s = m.s.toUpperCase().replace(/[-/]/g, "."); if (!name.has(s)) name.set(s, m.n ?? s); }
  const x = M.movesOf({ C: b.C, spy: b.spy, may: (j, a) => L.tradeable(b, j, a), shut: (t) => t < 1 || R.touchesHeldBack(b.days[t - 1], b.days[t]), company: b.syms.map((s) => M.companyOf(name.get(s) ?? s) || s), industry: b.syms.map((s) => ind.get(s) ?? null) });
  return { b, x, name };
}
/** Nothing found by round 7: no news and none of the joins that earned their place. */
export const bare = (joined) => (z) => !z.news.length && !joined.some((k) => z.joins.includes(k));

function mark([dir, counts, rowsFile, part, parts, out]) {
  if (!read(new URL("../research/register.json", import.meta.url)).entries.some((e) => e.id === ID)) throw new Error("not registered");
  const { b, x } = market(dir), none = bare(read(counts).main.windows["1"].joined), at = new Map(b.days.map((d, i) => [d, i])), row = new Map(b.syms.map((s, i) => [s, i])), lines = [];
  const all = jsonl(rowsFile).filter((r) => r.w === 1 && !r.early && r.held).map((r, k) => ({ r, k }));
  for (const { r, k } of all) {
    if (k % Number(parts) !== Number(part)) continue;
    const i = row.get(r.s), t = at.get(r.to);
    if (at.get(r.from) !== t - 1 || R.touchesHeldBack(r.from, r.to)) throw new Error("not a one-session rise of the open years");
    const see = (j, u, n) => { const l = M.look(x, j, u, lots(M.THEME.seed + k * 64 + n).u); return l && { theme: l.theme, over: l.over, clear: l.clear, kin: l.kin, alike: l.alike, outside: l.outside, lot: l.lot }; };
    const me = M.look(x, i, t, lots(M.THEME.seed + k * 64).u);
    lines.push({ k, s: r.s, to: r.to, over: r.over, price: r.price, value: r.value, dollars: r.dollars, sector: r.sector, home: r.home, bare: none(r), jumped: null, me: me && { ...me, ids: me.ids.map((j) => b.syms[j]) }, ordinary: r.ordinary.map((o, n) => ({ d: o.d, bare: none(o), look: none(o) ? see(i, at.get(o.d), 1 + n) : null })), like: (none(r) ? r.like ?? [] : []).map((o, n) => (none(o) ? { s: o.s, look: see(row.get(o.s), t, 11 + n) } : null)).filter(Boolean) });
  }
  // how lively each day was: main-list stocks up 15% over SPY
  const lively = new Map();
  for (const l of lines) { const t = at.get(l.to); if (!lively.has(t)) { let n = 0; for (let i = 0; i < b.C.length; i++) if (L.tradeable(b, i, t - 1) && Z.over(b.C[i], b.spy, t - 1, t) >= Z.CAUSE.crowdMove) n++; lively.set(t, n); } l.jumped = lively.get(t); }
  writeFileSync(out, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  console.log(part, lines.length, "of", all.length, "rises, nothing found beside", lines.filter((l) => l.bare).length, "measured", lines.filter((l) => l.me).length, `${Math.round(process.memoryUsage().rss / 1e6)} MB`);
}

const mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;
/** A share beside rises, against others of the same rise, with the months' range. */
function pair(list, f, others) {
  const use = list.map((r) => ({ month: r.to.slice(0, 7), x: f(r.me), y: others(r).filter((v) => v != null) })).filter((r) => r.x != null && r.y.length);
  return use.length < 30 ? { n: use.length } : { n: use.length, ...E.monthRange(use.map((r) => ({ month: r.month, x: r.x ? 1 : 0, y: mean(r.y.map((v) => (v ? 1 : 0))) }))) };
}
const ordinary = (f) => (r) => r.ordinary.map((o) => o.look && f(o.look)), like = (f) => (r) => r.like.map((o) => o.look && f(o.look));
export const liveBand = (n) => (n < 5 ? "0 to 4 stocks jumped" : n < 10 ? "5 to 9" : n < 20 ? "10 to 19" : "20 or more");

function count([counts7, out, ...files]) {
  const cut = files.indexOf("--"), c7 = read(counts7), res = { registerId: ID, rule: M.THEME };
  for (const [list, own] of [["main", files.slice(0, cut)], ["small", files.slice(cut + 1)]]) {
    const every = own.flatMap(jsonl).sort((p, q) => p.k - q.k), all = every.filter((r) => r.bare), use = all.filter((r) => r.me), th = (l) => l.theme, ks = new Set(all.map((r) => r.k));
    if (every.some((r, k) => r.k !== k) || every.length !== c7[list].windows["1"].rises || ks.size !== all.length || all.length !== c7[list].windows["1"].noneCount) throw new Error(`${list}: ${all.length} rows, round 7 left ${c7[list].windows["1"].noneCount}`);
    const z = (res[list] = { leftOver: all.length, measured: use.length, notMeasured: Object.fromEntries(Object.entries(Object.groupBy(all.filter((r) => !r.me), (r) => r.to.slice(0, 4))).map(([y, v]) => [y, v.length])), group: use.filter((r) => r.me.theme).length });
    z.lines = { ordinary: pair(use, th, ordinary(th)), lot: pair(use, th, (r) => [r.me.lot]), outside: pair(use, (l) => l.outside, ordinary((l) => l.outside)), like: pair(use, th, like(th)) };
    if (list === "main") z.earns = { ordinary: M.clears(z.lines.ordinary), lot: M.clears(z.lines.lot), outside: M.clears(z.lines.outside), like: z.lines.like.from >= 0.01 };
    // what taking off like swing did: the same 20, the line over SPY alone
    z.overSpyAlone = { rises: mean(use.map((r) => (r.me.over >= M.THEME.line ? 1 : 0))), ...(({ x, y }) => ({ pairedRises: x, ordinary: y }))(pair(use, (l) => l.over >= M.THEME.line, ordinary((l) => l.over >= M.THEME.line))) };
    const firing = use.filter((r) => r.me.theme);
    z.kin = { ofTwentyWhereGroup: mean(firing.map((r) => r.me.kin)), ofTwentyElsewhere: mean(use.filter((r) => !r.me.theme).map((r) => r.me.kin)), groupsMostlyOwnIndustry: firing.filter((r) => r.me.kin >= 10).length };
    const by = (key) => Object.fromEntries(Object.entries(Object.groupBy(use, key)).sort().map(([k, v]) => [k, { measured: v.length, group: v.filter((r) => r.me.theme).length, ordinary: pair(v, th, ordinary(th)), lot: pair(v, th, (r) => [r.me.lot]), like: pair(v, th, like(th)) }]));
    z.byLively = by((r) => liveBand(r.jumped)); z.byAlike = by((r) => (r.me.alike < 0.15 ? "under 0.15" : r.me.alike < 0.3 ? "0.15 to 0.3" : r.me.alike < 0.45 ? "0.3 to 0.45" : "0.45 or more"));
    z.byYear = by((r) => r.to.slice(0, 4)); z.bySize = by((r) => Z.riseBand(r.over, R.LINE[1])); z.byPrice = by((r) => Z.priceBand(r.price)); z.byValue = by((r) => Z.valueBand(r.value)); z.bySector = by((r) => r.sector ?? "not stated"); z.byHome = by((r) => (r.home ? "files quarterly and yearly reports" : "files none we hold"));
    // round 7's count made again, before and after, for rises and ordinary days that can be measured
    if (Object.values(res.main.earns).every(Boolean)) {
      const again = (v) => { const p = (f) => E.monthRange(v.filter((r) => r.me && r.ordinary.some((o) => !o.bare || o.look)).map((r) => ({ month: r.to.slice(0, 7), x: f(r.bare, r.me), y: mean(r.ordinary.filter((o) => !o.bare || o.look).map((o) => f(o.bare, o.look))) }))); return { rises: v.length, measured: v.filter((r) => r.me).length, before: p((b0) => (b0 ? 1 : 0)), after: p((b0, l) => (b0 && !l.theme ? 1 : 0)) }; };
      // as a page says it: a rise or a day that could not be looked at counts as nothing found
      const said = every.filter((r) => r.ordinary.length);
      z.nothingFound = { asShown: { rises: every.length, none: every.filter((r) => r.bare && !r.me?.theme).length, usual: mean(said.map((r) => mean(r.ordinary.map((o) => (o.bare && !o.look?.theme ? 1 : 0))))) }, noneBefore: all.length, noneAfter: all.length - z.group, all: again(every), byYear: Object.fromEntries(Object.entries(Object.groupBy(every, (r) => r.to.slice(0, 4))).filter(([, v]) => v.some((r) => r.me)).map(([y, v]) => [y, again(v)])), byHome: Object.fromEntries(Object.entries(Object.groupBy(every, (r) => (r.home ? "files quarterly and yearly reports" : "files none we hold"))).map(([y, v]) => [y, again(v)])) };
    }
  }
  writeFileSync(out, `${JSON.stringify(res, round, 1)}\n`);
  for (const l of ["main", "small"]) console.log(l, JSON.stringify({ n: res[l].measured, group: res[l].group, lines: res[l].lines, earns: res[l].earns, alone: res[l].overSpyAlone, kin: res[l].kin, now: res[l].nothingFound?.all }, round));
}

/** For the stock pages: each rise with a group, how many of the 20 rose and the six most alike of those. No price, no size of a move. */
function page([dir, ...files]) {
  const { b, x } = market(dir), at = new Map(b.days.map((d, i) => [d, i])), row = new Map(b.syms.map((s, i) => [s, i])), by = new Map(), zero = Date.parse("2019-01-01");
  for (const r of files.flatMap(jsonl)) {
    if (!r.me?.theme) continue;
    const t = at.get(r.to), up = r.me.ids.filter((s) => { const c = x.C[row.get(s)]; return c[t] > 0 && c[t - 1] > 0 && c[t] / c[t - 1] / (x.spy[t] / x.spy[t - 1]) - 1 >= M.THEME.line; });
    by.set(r.s, [...(by.get(r.s) ?? []), `${Math.round((Date.parse(r.to) - zero) / 86_400_000).toString(36).padStart(3, "0")}${up.length.toString(36)}+${up.slice(0, M.THEME.shown).join("+")}`]);
  }
  const lines = [...by].sort((p, q) => (p[0] < q[0] ? -1 : 1)).map(([s, v]) => `${s}:${v.sort().join(",")}`);
  writeFileSync(new URL("../src/lib/rise/moved-days.ts", import.meta.url), `// rise8: made by scripts/rise8-themes.mjs page from the study of ${b.days.at(-1)} (${ID}). A ticker, then its big one-day
// rises on which the 20 stocks that usually move like it rose as a group: the day (days since 2019-01-01, base 36), how many of
// the 20 rose 3% or more over SPY (base 36), and the six most alike of those. Read on the server only. No price is here.
export const MOVED = \`
${lines.join("\n")}
\`;
`);
  console.log(lines.length, "stocks,", [...by.values()].flat().length, "rises");
}

/** The site makes its list once a week and tells the wildness fifths once a list: how often does that say the same as the study? */
async function weekly([dir, from, to, out, ...files]) {
  const { listOf, listed, together } = await import("../src/lib/rise/movers.server.ts"), { b } = market(dir), names = await listed(), at = new Map(b.days.map((d, i) => [d, i])), n = 312, weeks = new Map(), c = { bothGroup: 0, neither: 0, onlyStudy: 0, onlyWeekly: 0, notKnown: 0 };
  for (const r of files.flatMap(jsonl)) if (r.me && r.to >= from && r.to <= to) { const t = at.get(r.to), e = Math.floor((t - 1) / 5) * 5; weeks.set(e, [...(weeks.get(e) ?? []), [r, t]]); }
  for (const [e, l] of weeks) {
    const T = e + 1, body = listOf(b.syms.map((s, i) => { const p = b.C[i].slice(T - n, T); return { s, c: p, v: Float64Array.from(p, (q, k) => b.D[i][T - n + k] / q) }; }), b.spy.slice(T - n, T), names);
    for (const [r, t] of l) { const q = together(body, r.s, b.syms.map((s, i) => ({ symbol: s, g: b.C[i][t] / b.C[i][t - 1] - 1 })).filter((m) => Number.isFinite(m.g)), b.spy[t] / b.spy[t - 1] - 1); c[!q ? "notKnown" : q.up ? (r.me.theme ? "bothGroup" : "onlyWeekly") : r.me.theme ? "onlyStudy" : "neither"]++; }
  }
  writeFileSync(out, `${JSON.stringify({ registerId: ID, what: "one-day rises of the main list; the study's daily answer beside the site's, whose list is made every five sessions", from, to, lists: weeks.size, rises: Object.values(c).reduce((p, q) => p + q, 0), ...c }, null, 1)}\n`); console.log(c, weeks.size);
}

/** The 160 labels of round 7, once, after the count is committed. */
function labels([labelsFile, out, ...files]) {
  const by = new Map(files.flatMap(jsonl).filter((r) => r.bare).map((r) => [`${r.s} ${r.to}`, r])), l = read(labelsFile).labels.map((x) => { const r = by.get(x.rise); if (!r) throw new Error(x.rise); return { ...x, me: r.me }; });
  const tally = (use) => ({ labels: use.length, measured: use.filter((x) => x.me).length, group: use.filter((x) => x.me?.theme).length, overSpyAlone: use.filter((x) => x.me && x.me.over >= M.THEME.line).length }), theme = (x) => x.likely === "an industry or theme moving";
  const res = { registerId: ID, theme: tally(l.filter(theme)), themeRemembered: tally(l.filter((x) => theme(x) && x.basis === "remembered")), others: tally(l.filter((x) => !theme(x))), byLabel: Object.fromEntries(Object.entries(Object.groupBy(l, (x) => x.likely)).map(([k, v]) => [k, tally(v)])) };
  writeFileSync(out, `${JSON.stringify(res, round, 1)}\n`); console.log(JSON.stringify(res, null, 1));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, ...rest] = process.argv.slice(2), run = { mark, count, page, weekly, labels }[mode];
  if (run) run(rest); else { console.error("usage: rise8-themes.mjs mark|count|page|weekly|labels"); process.exit(2); }
}
