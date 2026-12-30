// cause5 (2026-12-30-cause5-what-the-results-said): of all results days since 2019, does what the results said tell a rise of 15%
// from a fall of 15%, does it move the average, and is anything left from the next open?
//   node --max-old-space-size=2600 --experimental-strip-types scripts/cause5-content.mjs rows <list dir> <extras.json> <short reports dir> <papers dir> <part> <parts> <rows-N.bin>
//   node --experimental-strip-types scripts/cause5-content.mjs counts <out.json> <board.json> <rows-*.bin ...>     days behind each side; big moves by side together, never which way
//   node ... scripts/cause5-content.mjs score <out.json> <board.json> <rows-*.bin ...>                             the registered run
//   node ... scripts/cause5-content.mjs list <src/lib/cause/content-days.ts> <board.json> <rows-*.bin ...>           what the results of each big day said, for the stock pages
//   node ... scripts/cause5-content.mjs dump <none|sign|left> <seed> <dir>                                         a made-up market with made-up papers, in files for both programs
//   node ... scripts/cause5-content.mjs try <out.json> <board.json> <rows ...>                                     the scoring on it, no register
// The papers dir holds what the site's own exports gave: fl-* (?filings=export), fh-* (?filings=history&sales=1), rg-* (?revgrowth=rows).
// Rows and papers stay outside the repository. No request.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import * as C from "../src/lib/cause/content.ts";
import * as J from "../src/lib/cause/content-judge.ts";
import * as S from "../src/lib/cause/state.ts";
import * as F from "../src/lib/rise/before.ts";
import * as A from "../src/lib/rise/after.ts";
import * as L from "../src/lib/rise/like.ts";
import * as R from "../src/lib/rise/rises.ts";
import { splitsOf } from "../src/lib/rise/accounts.ts";
import { cleanHistory } from "../src/lib/filings/history.ts";
import { nyToUtc } from "../src/lib/halts.ts";
import { bhAdjust } from "../src/lib/multiple-testing.ts";
import { madeUp, shutOut, world } from "./cause9-state.mjs";

export const ID = "2026-12-30-cause5-what-the-results-said";
const sym = (s) => String(s ?? "").toUpperCase().replace(/[-/]/g, "."), num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const round = (_k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toFixed(5)) : v);

/** Every company's papers, releases, sales and figures, by stock of the board. A company without a paper in the filings export has none. */
export function companies(dir, syms, split) {
  const at = new Map(syms.map((s, i) => [s, i])), out = syms.map((_, i) => ({ papers: [], releases: [], sales: [], figures: [], split: split(i) })), of = new Map(), files = (p) => readdirSync(dir).filter((f) => f.startsWith(p) && f.endsWith(".gz")).sort().map((f) => gunzipSync(readFileSync(`${dir}/${f}`)).toString("utf8"));
  for (const t of files("fl-")) for (const l of t.split("\n")) {
    if (!l) continue; const r = JSON.parse(l), i = at.get(sym(r.symbol)), ms = Date.parse(r.accepted_at ?? ""); if (i == null || !Number.isFinite(ms)) continue; of.set(String(r.cik), i);
    if (r.kind === "pr") out[i].releases.push({ at: ms, guidance: r.f.guidance ?? "NONE", tone: num(r.f.pr_net_tone) });
    else if (r.kind === "periodic" && /^10-[KQ]$/.test(r.form)) out[i].papers.push({ at: ms, filed: r.filed, end: r.f.xbrl_end ?? r.report_date ?? "", up: num(r.f.sue_xbrl) == null ? null : Math.sign(r.f.sue_xbrl), accruals: num(r.f.accruals), debt: num(r.f.debt_assets), shares: num(r.f.shares_out), sharesOn: r.f.shares_at ?? null });
  }
  for (const t of files("fh-")) for (const l of t.split("\n")) { if (!l) continue; const j = JSON.parse(l), i = at.get(sym(j.symbol)), rows = cleanHistory(j.rows); if (i != null && rows) out[i].figures = rows; }
  // the SEC's quarterly data sets write New York time
  for (const t of files("rg-")) for (const c of JSON.parse(t)) { const i = of.get(String(c[1])); if (i == null) continue; for (const r of c[3]) { const ok = r[1] === "ok", x = r[3]; out[i].sales.push({ at: Date.parse(nyToUtc(r[0].slice(0, 10), r[0].slice(11, 19))), grow: ok ? num(r[4]) : null, now: ok && x ? num(x[0]) : null, before: ok && x && x[2] !== x[0] ? num(x[2]) : null }); } }
  return out;
}

/** One row a results day: stock, session, the base's five readings, the ten values, past growth, the session's move over SPY and its part by the open, then over SPY and over like stocks from the next open for 1, 5 and 21 sessions, and a round trip's cost. */
export const AFTER = [1, 5, 21], AT = { base: 2, v: 7, past: 17, move: 18, open: 19, after: 20, cost: 26 }, COLS = 27;
export function rowsOf(w, known, part = 0, parts = 1) {
  const out = [], left = {}, no = (y) => { left[y] = (left[y] ?? 0) + 1; }, news = w.known.map((k) => new Set(k.papers)), clock = (d, t) => Date.parse(nyToUtc(d, t)), jobs = [], told = new Map();
  for (let i = part; i < w.C.length; i += parts) { const r = S.newsOf(w.by[i], w.calendar[i], no).results; told.set(i, r.map((x) => x.e)); for (const x of r) { const y = shutOut(w, i, x.e); if (y) no(y); else jobs.push([x.e, i]); } }
  jobs.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  for (const [e, i] of jobs) {
    const a = e - 1, c = w.C[i], x = F.baseAt(c, w.P[i], w.D[i], a); if (!x) { no("the base cannot be read"); continue; }
    const over = (s) => c[s] / c[s - 1] / (w.spy[s] / w.spy[s - 1]) - 1, lo = a >= w.open ? w.open : 0, last = told.get(i).filter((r) => r < e).pop();
    const { v, pastGrowth } = C.valuesAt(known[i], { before: clock(w.days[a], "16:00:00"), open: clock(w.days[e], "09:30:00"), close: clock(w.days[e], "16:00:00"), lo: lo ? clock(w.days[w.open], "00:00:00") : 0 }, last != null && last - 1 >= lo && e - last <= C.CONTENT.resultsTo ? over(last) : Number.NaN);
    const m = over(e), big = Math.abs(m) >= C.CONTENT.move, row = [i, e, ...x, ...v, pastGrowth, m, big ? Math.log(w.O[i][e] / c[a] / (w.spyO[e] / w.spy[a])) / Math.log(1 + m) : Number.NaN];
    const like = L.likeAt(w, i, a, (j) => !news[j].has(e) && !news[j].has(a)), gain = (O, z, h) => z[e + h] / O[e + 1] - 1;
    for (const h of AFTER) {
      const t = e + h; let s = Number.NaN, l = Number.NaN;
      if (t <= w.last && !R.touchesHeldBack(w.days[a], w.days[t]) && !w.doubtAt[i].some((q) => q > e && q <= t + 1)) {
        const r = gain(w.O[i], c, h), g = (like?.ids ?? []).filter((j) => !w.doubtAt[j].some((q) => q >= a && q <= t + 1)).map((j) => gain(w.O[j], w.C[j], h)).filter(Number.isFinite);
        s = r - gain(w.spyO, w.spy, h); if (g.length >= L.LIKE.least) l = r - g.reduce((p, q) => p + q, 0) / g.length;
      }
      row.push(s, l);
    }
    out.push(...row, A.costOf({ price: w.P[i][a], dollars: w.D[i][a] }));
  }
  return { rows: Float64Array.from(out), left };
}
/** The parts as rows, by session, then stock. */
export function load(files) {
  const rows = files.flatMap((f) => { const b = readFileSync(f), x = new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); return Array.from({ length: x.length / COLS }, (_, r) => x.subarray(r * COLS, (r + 1) * COLS)); });
  return rows.sort((p, q) => p[1] - q[1] || p[0] - q[0]);
}
/** What the judge reads of a row. */
export function eventsOf(rows, days) {
  const open = days.findIndex((d) => d > R.HELD_BACK.to), month = days.map((d) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1);
  return rows.map((x) => { const s = C.sidesOf(x.subarray(AT.v, AT.past)); return { stock: x[0], month: month[x[1]], season: Math.floor(month[x[1]] / 3), late: x[1] >= open, base: Array.from(x.subarray(AT.base, AT.v)), past: x[AT.past], side: [...s, ...J.PAIRS.map(([a, b]) => C.pairOf(s[C.IDS.indexOf(a)], s[C.IDS.indexOf(b)]))], move: x[AT.move], open: x[AT.open], spy: AFTER.map((_, k) => x[AT.after + 2 * k]), like: AFTER.map((_, k) => x[AT.after + 2 * k + 1]), cost: x[AT.cost], year: days[x[1]].slice(0, 4) }; });
}

function counts(ev) {
  const big = (x) => Math.abs(x.move) >= C.CONTENT.move, out = { registerId: ID, what: "results days behind each side of each feature; big moves by side are counted together, never which way they went", all: { days: ev.length, stocks: new Set(ev.map((x) => x.stock)).size, big: ev.filter(big).length }, features: {} };
  J.NAMES.forEach((n, k) => {
    const known = ev.filter((x) => !Number.isNaN(x.side[k])), years = {}; for (const x of known) years[x.year] = (years[x.year] ?? 0) + 1;
    const g = known.filter((x) => x.side[k] === 1), b = known.filter((x) => x.side[k] === -1), G = g.filter(big).length, B = b.filter(big).length;
    out.features[n] = { known: known.length, stocks: new Set(known.map((x) => x.stock)).size, months: new Set(known.map((x) => x.month)).size, years, better: g.length, worse: b.length, bigBetter: G, bigWorse: B, bigBetterByStretch: [false, true].map((l) => g.filter((x) => big(x) && x.late === l).length), bigWorseByStretch: [false, true].map((l) => b.filter((x) => big(x) && x.late === l).length), ...J.power(G, B, g.length, b.length) };
  });
  out.bigWithNoneOfTen = ev.filter((x) => big(x) && x.side.slice(0, C.IDS.length).every((s) => !(Math.abs(s) === 1))).length;
  return out;
}

/** cause9's made-up market with made-up papers. `sign`: profit went the way of the move more often than not. `left`: a raised forecast is followed by a slow gain. */
function dump(hidden, seed, dir) {
  const w = madeUp({ hidden: "none", seed }), T = w.days.length, buf = (rows, K) => Buffer.concat(rows.map((x) => Buffer.from(K.from(x).buffer))); let s = (seed * 7919) >>> 0;
  const u = () => { s = (s + 0x6d2b79f5) >>> 0; let r = Math.imul(s ^ (s >>> 15), 1 | s); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }, z = () => Math.sqrt(-2 * Math.log(u() + 1e-300)) * Math.cos(2 * Math.PI * u());
  mkdirSync(`${dir}/short`, { recursive: true }); mkdirSync(`${dir}/papers`, { recursive: true });
  const fl = [], fh = [], rg = [], iso = (d, t) => nyToUtc(d, t).replace(/\.\d+Z$/, "Z"), day = (d, n) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);
  w.syms.forEach((sy, i) => {
    let g = 0.1 + 0.2 * z(), g1 = g, debt = 0.3 * u(), acc = -0.03, tone = 0, shares = 1e7, ni = 5e6; const rows = [], sales = [], cik = String(1000 + i);
    for (const e of w.by[i][0]) {
      if (e < 2) continue; const d = w.days[e - 1], end = day(d, -30), late = u() < 0.4, m = w.C[i][e] / w.C[i][e - 1] / (w.spy[e] / w.spy[e - 1]) - 1, up = hidden === "sign" ? (u() < 0.5 + 0.2 * Math.tanh(20 * m) ? 1 : -1) : u() < 0.6 ? 1 : -1;
      g1 = g; g = 0.7 * g + 0.03 + 0.12 * z(); debt = Math.max(0, debt + 0.02 * z()); acc += 0.012 * z() - 0.3 * (acc + 0.03); tone += 0.15 * z() - 0.5 * tone; shares *= u() < 0.1 ? 1.05 : u() < 0.3 ? 0.985 : 1.001; ni += 1.5e6 * z();
      const filed = late ? w.days[Math.min(T - 1, e + 4)] : d, raised = u() < 0.2;
      if (hidden === "left" && raised) for (let t = e + 1; t < T; t++) { const k = Math.exp(0.004 * Math.min(21, t - e)); w.C[i][t] *= k; w.O[i][t] *= t === e + 1 ? 1 : k; }
      fl.push({ accession: `${cik}-${e}-r`, cik, symbol: sy, form: "8-K", kind: "pr", filed: d, accepted_at: iso(d, "16:05:00"), report_date: d, f: { guidance: raised ? "RAISED" : u() < 0.1 ? "CUT" : "NONE", pr_net_tone: tone } });
      fl.push({ accession: `${cik}-${e}-q`, cik, symbol: sy, form: "10-Q", kind: "periodic", filed, accepted_at: iso(filed, "16:20:00"), report_date: end, f: { xbrl_end: end, sue_xbrl: up * (0.1 + Math.abs(z())), accruals: acc, debt_assets: debt, shares_out: Math.round(shares), shares_at: day(filed, -5) } });
      if (u() < 0.5 && (!rows.length || rows.at(-1)[0] < filed)) rows.push([filed, end, day(filed, -5), [0, acc, null, null, null, null, null, debt, Math.round(shares), Math.round(ni), null, 1e8, null], {}]);
      sales.push([`${filed}T16:20:00Z`, "ok", 0, [g, 0, g1, 0, 0, 0, 0, 0, 0, 0, 0, 0], Math.exp(g) - 1, 1, "mixed", null, null, null, null, null, 0, null, null, null]);
    }
    if (rows.length) fh.push({ cik, symbol: sy, v: "fh1", rows }); rg.push([i, cik, 0, sales]);
  });
  const gz = (f, x) => writeFileSync(`${dir}/papers/${f}`, gzipSync(x)); gz("fl-0000.jsonl.gz", fl.map((x) => JSON.stringify(x)).join("\n")); gz("fh-0000.jsonl.gz", fh.map((x) => JSON.stringify(x)).join("\n")); gz("rg-0000.json.gz", JSON.stringify(rg));
  writeFileSync(`${dir}/board.json`, JSON.stringify({ days: w.days, spy: [...w.spy], syms: w.syms, sector: w.sector, from: w.syms.map(() => w.days[0]) })); writeFileSync(`${dir}/board.bin`, Buffer.concat([buf(w.C, Float64Array), buf(w.P, Float32Array), buf(w.D, Float32Array)]));
  writeFileSync(`${dir}/opens.json`, JSON.stringify({ spy: [...w.spyO], doubts: {} })); writeFileSync(`${dir}/opens.bin`, buf(w.O, Float64Array));
  writeFileSync(`${dir}/events.json`, JSON.stringify({ events: Object.fromEntries(w.syms.map((q, i) => [q, Object.fromEntries(S.KINDS.map((k, j) => [k, w.by[i][j]]))])), filings: Object.fromEntries(w.syms.map((q) => [q, 0])) })); writeFileSync(`${dir}/extras.json`, JSON.stringify({ shares: {} }));
}
function say(r) {
  console.log(JSON.stringify(r.all, round));
  for (const [k, c] of Object.entries(r.features)) console.log(k.padEnd(14), "big", c.big.better.n, c.big.worse.n, "rose", c.big.better.rose.toFixed(1), c.big.worse.rose.toFixed(1), "adj", c.big.gap.toFixed(1), "p", c.big.p.toExponential(1), "q", c.big.q.toFixed(3), c.big.parts.map((x) => x.toFixed(0)).join("/"), c.big.word, "| mean", c.day.better.mean.toFixed(2), c.day.worse.mean.toFixed(2), "adj", c.day.gap.toFixed(2), "p", c.day.p.toExponential(1), c.day.parts.map((x) => x.toFixed(1)).join("/"), c.day.word, "| left", c.left.map((x) => `${x.h}:${x.n}:${x.overLike.toFixed(2)}-${x.cost.toFixed(2)} ${x.word ?? "not asked"}`).join(" "));
  console.log("rule", JSON.stringify(r.rule, round));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, ...a] = process.argv.slice(2), t0 = Date.now(), days = (f) => JSON.parse(readFileSync(f, "utf8")).days;
  if (mode === "rows") { const w = world(a[0], a[1], a[2]), known = companies(a[3], w.syms, (i) => splitsOf(w.days, w.C[i], w.P[i])), { rows, left } = rowsOf(w, known, Number(a[4]), Number(a[5])); writeFileSync(a[6], Buffer.from(rows.buffer)); writeFileSync(`${a[6]}.left.json`, JSON.stringify(left)); console.log(a[4], rows.length / COLS, "rows"); }
  else if (mode === "counts") { const o = counts(eventsOf(load(a.slice(2)), days(a[1]))); o.leftOut = {}; for (const f of a.slice(2)) for (const [k, v] of Object.entries(JSON.parse(readFileSync(`${f}.left.json`, "utf8")))) o.leftOut[k] = (o.leftOut[k] ?? 0) + v; writeFileSync(a[0], `${JSON.stringify(o, round, 1)}\n`); console.log(JSON.stringify(o.all), JSON.stringify(o.leftOut)); console.table(Object.fromEntries(Object.entries(o.features).map(([k, { years, bigBetterByStretch: x, bigWorseByStretch: y, ...f }]) => [k, { ...f, early: `${x[0]}/${y[0]}`, late: `${x[1]}/${y[1]}`, years: Object.values(years).join(" ") }]))); }
  else if (mode === "score") {
    const entries = JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries; if (!entries.some((e) => e.id === ID)) throw new Error("not registered");
    const { registerPs } = await import("./sig21.mjs"), X = await import("../src/lib/sig21/study.ts"), others = [...(await registerPs(entries.filter((e) => e.id !== ID))), ...new Array(X.MANY[X.BATCH_ID]).fill(1)];
    if (process.env.OTHERS) writeFileSync(process.env.OTHERS, JSON.stringify(others));
    const r = J.reckon(eventsOf(load(a.slice(2)), days(a[1])), others, bhAdjust); writeFileSync(a[0], `${JSON.stringify({ registerId: ID, lines: J.LINES, ...r }, round, 1)}\n`); say(r);
  } else if (mode === "list") {
    const { syms, days: d } = JSON.parse(readFileSync(a[1], "utf8")), { TOLD, LETTERS } = await import("../src/lib/cause/content-words.ts"), { DAY0 } = await import("../src/lib/rise/beside-words.ts"), by = new Map();
    for (const x of load(a.slice(2))) {
      if (!(Math.abs(x[AT.move]) >= C.CONTENT.move)) continue; const side = C.sidesOf(x.subarray(AT.v, AT.past)), y = syms[x[0]], said = TOLD.map((n, k) => { const v = side[C.IDS.indexOf(n)]; return v === 1 ? LETTERS[k].toUpperCase() : v === -1 ? LETTERS[k] : ""; }).join("");
      if (said) by.set(y, [...(by.get(y) ?? []), `${Math.round((Date.parse(d[x[1]]) - Date.parse(DAY0)) / 86_400_000).toString(36).padStart(3, "0")}${x[AT.move] > 0 ? "+" : "-"}${said}`]);
    }
    const body = [...by].sort((p, q) => (p[0] < q[0] ? -1 : 1)).map(([y, v]) => `${y}:${v.join(",")}`).join("\n");
    writeFileSync(a[0], `// cause5: what the results of each big results day said, as the study read it. Made by scripts/cause5-content.mjs list; read only on the server.\n// A ticker, then per day: days since DAY0 in base 36, + a rise or - a fall of 15% or more over SPY, a letter a feature (capital: the better side).\nexport const CONTENT_DAYS = \`${body}\`;\n`); console.log(by.size, "stocks");
  } else if (mode === "dump") dump(a[0], Number(a[1]), a[2]);
  else if (mode === "try") { const r = J.reckon(eventsOf(load(a.slice(2)), days(a[1])), new Array(1000).fill(1), bhAdjust); writeFileSync(a[0], JSON.stringify(r, round, 1)); say(r); }
  else { console.error("usage: cause5-content.mjs rows|counts|score|list|dump|try"); process.exit(2); }
  console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s, ${Math.round(process.memoryUsage().rss / 1e6)} MB`);
}
