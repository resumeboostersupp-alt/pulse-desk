// cause2: the tables of 2026-12-30-cause2-when-the-move-began and the one scoring of 2026-12-30-cause2-what-was-left, from the
// numbers the minute reader kept. Reads files outside the repository only; no request, no price.
//   node --max-old-space-size=2600 --experimental-strip-types scripts/cause2-study.mjs describe <parts dir> <rows.jsonl> <out.json> [middle lead,ninetieth lead]    the first entry, nothing judged
//   node ... scripts/cause2-study.mjs counts <parts dir> <rows.jsonl>                    how many stock-days and sessions stand behind each cell; no result
//   node ... scripts/cause2-study.mjs score <parts dir> <rows.jsonl> <out.json>          the registered scoring, once
//   node ... scripts/cause2-study.mjs try <parts dir> <rows.jsonl> <out.json> [others]   the same on a made-up store (scripts/cause2-made.mjs kept)
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { bhAdjust } from "../src/lib/multiple-testing.ts";
import { AFTER_PAPER, COLS, NONE, at, tooThin, unpack } from "../src/lib/cause/minute.ts";

export const ID = "2026-12-30-cause2-what-was-left", SIZES = [["5 to 10%", 0.05, 0.1], ["10 to 20%", 0.1, 0.2], ["20% or more", 0.2, Infinity]];
const TIMES = [["at the open", "open", "open"], ["5 minutes after it", "+5", "during"], ["15 minutes after it", "+15", "during"], ["60 minutes after it", "+60", "during"]], LEAST = { stockDays: 300, sessions: 150 }, HALF = "2023-01-01", FLOOR = 0.0005, Q = 0.05;
const round = (k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toFixed(5)) : v), sum = (v) => v.reduce((p, q) => p + q, 0), mean = (v) => (v.length ? sum(v) / v.length : NaN);
const mid = (v, q = 0.5) => { if (!v.length) return null; const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
export const val = (r, c) => { const v = r[at[c]]; if (v === undefined) throw new Error(`no column ${c}`); return v === NONE ? null : v; };
const chg = (r, c) => { const v = val(r, c); return v === null ? null : v / 10_000; };

/** Every stock-day kept, by "TICKER|day"; and the lots each belongs to. */
export function load(dir, rowsFile) {
  const kept = new Map(), aside = new Set();
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json.gz")).sort()) {
    const j = JSON.parse(gunzipSync(readFileSync(`${dir}/${f}`)).toString("utf8"));
    if (JSON.stringify(j.cols) !== JSON.stringify(COLS)) throw new Error(`${f}: numbers of another version`);
    for (const u of j.units) if (!u.body) for (const s of u.symbols) aside.add(`${s}|${u.to}`); else unpack(Buffer.from(u.body, "base64"), u.symbols.length).forEach((r, i) => kept.set(`${u.symbols[i]}|${u.to}`, r));
  }
  const rows = readFileSync(rowsFile, "utf8").trim().split("\n").map((l) => { const [lot, what, s, from, day, of, stored] = JSON.parse(l); return { lot, what, s, from, day, of, stored: stored ?? null, r: kept.get(`${s}|${day}`) ?? null, aside: aside.has(`${s}|${day}`) }; });
  return { kept, rows };
}

// ---------------------------------------------------------------- the second entry: what was left
/** One trade: in at the minute after, out at the day's last price. Null when nobody could act. */
export function tradeOf(r, inn, inX, inRange, spy) {
  const a = chg(r, inn), g = chg(r, "g"), x = val(r, inX);
  if (a === null || g === null || x === null || x >= val(r, "outX")) return null;
  const cost = (c) => Math.max(FLOOR, (val(r, c) ?? 0) / 20_000), before = Math.exp(g - a) - 1, s = chg(r, spy);
  return { before, after: ((1 + before) * (1 - cost("outRange"))) / (1 + cost(inRange)) - 1, spy: s === null ? null : Math.exp(s) - 1, move: Math.exp(g) - 1 };
}
/** The cells: name, lot, side, state and the four columns of the way in. Rises are judged; falls are the same turned round. */
export function cellsOf(side = 1) {
  const out = [];
  for (const [name, k, lot] of TIMES) for (const [size, lo, hi] of SIZES) out.push({ name: `${name}, ${side > 0 ? "up" : "down"} ${size}`, take: (q) => q.lot === lot && q.what === (side > 0 ? "up" : "down"), state: (r) => chg(r, `g@${k}`), lo, hi, side, cols: [`in@${k}`, `inX@${k}`, `inRange@${k}`, `spy@${k}`] });
  for (const p of ["results", "news"]) for (const k of AFTER_PAPER) out.push({ name: `${k} minute${k > 1 ? "s" : ""} after a ${p} paper, ${side > 0 ? "up" : "down"} 5% or more`, take: (q) => q.lot === "papers" && q.what === p, state: (r) => { const a = chg(r, `${p}G+${k}`), b = chg(r, `${p}Before`); return a === null || b === null ? null : a - b; }, lo: 0.05, hi: Infinity, side, cols: [`${p}In+${k}`, `${p}InX+${k}`, `${p}InRange+${k}`, `${p}Spy+${k}`] });
  return out;
}
export function casesOf(rows, c) {
  const out = []; let nobody = 0;
  for (const q of rows) {
    if (!c.take(q) || !q.r || val(q.r, "status") !== 0) continue;
    const z = c.state(q.r); if (z === null) continue;
    const v = Math.exp(z) - 1, up = c.side > 0 ? v : -v; if (!(up >= c.lo - 1e-12 && up < c.hi - 1e-12)) continue;
    const t = tradeOf(q.r, ...c.cols); if (!t) { nobody++; continue; }
    out.push({ day: q.day, s: q.s, ...t, move: c.side * t.move });
  }
  return { cases: out, nobody };
}
/** Upper tail of Student's t: the incomplete beta function by its continued fraction. */
export function tailT(t, df) {
  if (!Number.isFinite(t) || !(df > 0)) return 1;
  const lg = (z) => { const c = [76.18009172947, -86.50532032942, 24.01409824083, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5]; let y = z, s = 1.00000000019; for (const q of c) s += q / ++y; const w = z + 5.5; return -(w - (z + 0.5) * Math.log(w)) + Math.log((2.506628274631 * s) / z); };
  const cf = (x, a, b) => { let c = 1, d = 1 - ((a + b) * x) / (a + 1); d = 1 / (Math.abs(d) < 1e-300 ? 1e-300 : d); let h = d; for (let m = 1; m < 500; m++) { for (const q of [(m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)), (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1))]) { d = 1 + q * d; d = 1 / (Math.abs(d) < 1e-300 ? 1e-300 : d); c = 1 + q / c; if (Math.abs(c) < 1e-300) c = 1e-300; h *= d * c; } if (Math.abs(d * c - 1) < 1e-14) break; } return h; };
  const x = df / (df + t * t), a = df / 2, b = 0.5, front = Math.exp(lg(a + b) - lg(a) - lg(b) + a * Math.log(x) + b * Math.log(1 - x)), I = x < (a + 1) / (a + b + 2) ? (front * cf(x, a, b)) / a : 1 - (front * cf(1 - x, b, a)) / b, two = t === 0 ? 1 : I;
  return t >= 0 ? two / 2 : 1 - two / 2;
}
/** One session is one case. */
export function bySession(cases, f) {
  const by = new Map(); for (const c of cases) { const v = f(c); if (v === null) continue; (by.get(c.day) ?? by.set(c.day, []).get(c.day)).push(v); }
  const v = [...by.values()].map(mean), m = mean(v), sd = Math.sqrt(sum(v.map((x) => (x - m) ** 2)) / (v.length - 1)), se = sd / Math.sqrt(v.length);
  return { sessions: v.length, mean: v.length ? m : null, t: se > 0 ? m / se : null };
}
const HALVES = [["2019 to 2022", (c) => c.day < HALF], ["2025 and 2026", (c) => c.day >= HALF]];
function told({ cases, nobody }) {
  const before = bySession(cases, (c) => c.before), after = bySession(cases, (c) => c.after), spy = bySession(cases, (c) => c.spy), of = (f) => (cases.length ? cases.filter(f).length / cases.length : null);
  return { stockDays: cases.length, sessions: before.sessions, nobodyCouldAct: nobody, before: before.mean, after: after.mean, spy: spy.mean, tBefore: before.t, tAfter: after.t, pOn: after.t === null ? 1 : tailT(after.t, after.sessions - 1), pBack: before.t === null ? 1 : tailT(-before.t, before.sessions - 1), middle: mid(cases.map((c) => c.before)), worstTenth: mid(cases.map((c) => c.after), 0.1), endedHigher: of((c) => c.before > 0), endedUp15: of((c) => c.move >= 0.15), endedBelowTheCloseBefore: of((c) => c.move < 0) };
}
export function tableOf(rows, side = 1) {
  return cellsOf(side).map((c) => { const { cases, nobody } = casesOf(rows, c), all = told({ cases, nobody }); return { cell: c.name, ...all, halves: Object.fromEntries(HALVES.map(([n, f]) => { const h = told({ cases: cases.filter(f), nobody: 0 }); return [n, { stockDays: h.stockDays, sessions: h.sessions, before: h.before, after: h.after, spy: h.spy }]; })) }; });
}
/** The registered answers for the forty questions. */
export function judge(cells, others) {
  const ps = cells.flatMap((c) => [c.pOn, c.pBack]), adj = bhAdjust([...ps, ...others]).slice(0, ps.length);
  return cells.map((c, i) => {
    const h = Object.values(c.halves), few = h.some((x) => x.stockDays < LEAST.stockDays || x.sessions < LEAST.sessions), on = adj[2 * i] <= Q && h.every((x) => x.spy !== null && x.after > 0 && x.after > x.spy), back = adj[2 * i + 1] <= Q && h.every((x) => x.spy !== null && x.before < 0 && x.before < x.spy);
    return { ...c, correctedOn: adj[2 * i], correctedBack: adj[2 * i + 1], answer: few ? "too few to tell" : on ? "goes on" : back ? "gives back" : "did not hold up" };
  });
}

// ---------------------------------------------------------------- the first entry: shares, starts, papers
const kindOf = (r) => (val(r, "resultsX") !== null ? "results" : val(r, "newsX") !== null ? "news" : "none");
const CLOCK = ["20:00", "7:00", "8:00", "9:30", "open", "+1", "+5", "+15", "+30", "+60", "12:00"];
const lotOf = (seed, i) => { let a = (seed + Math.imul(i, 0x9e3779b1)) >>> 0; a = Math.imul(a ^ (a >>> 15), a | 1); a ^= a + Math.imul(a ^ (a >>> 7), a | 61); return ((a ^ (a >>> 14)) >>> 0) / 4294967296; };
/** The changes by each time added up over the whole moves added up; the 95% range from days drawn again. */
export function sharesOf(list, draws = 1000) {
  const days = [...new Set(list.map((q) => q.day))], no = new Map(days.map((d, i) => [d, i])), out = {};
  for (const k of CLOCK) {
    const top = new Float64Array(days.length), all = new Float64Array(days.length), each = [];
    for (const q of list) { const g = chg(q.r, "g"), v = chg(q.r, `g@${k}`), s = Math.sign(g), i = no.get(q.day); top[i] += s * v; all[i] += s * g; each.push(v / g); }
    const re = []; for (let b = 0; b < draws; b++) { let p = 0, q = 0; for (let j = 0; j < days.length; j++) { const i = Math.floor(lotOf(20261230, b * days.length + j) * days.length); p += top[i]; q += all[i]; } re.push(p / q); }
    out[k] = { share: sum([...top]) / sum([...all]), low: mid(re, 0.025), high: mid(re, 0.975), middle: mid(each), money: mean(list.flatMap((q) => { const v = val(q.r, `money@${k}`); return v === null ? [] : [v / 10_000]; })) };
  }
  return out;
}
export const WHEN = [["the evening before", -Infinity, 0], ["4:00 to 7:00", 0, 420], ["7:00 to 8:00", 420, 480], ["8:00 to the open", 480, 570], ["the first 5 minutes", 570, 575], ["to an hour after the open", 575, 630], ["to noon", 630, 720], ["after noon", 720, Infinity]];
const startOf = (q) => { const a = val(q.r, "lastStart"), b = val(q.r, "firstHold"); return tooThin(val(q.r, "regular") ?? 0, q.day) ? "too thin" : a === null || b === null ? "no start by both rules" : Math.abs(a - b) > 30 ? "unclear" : [a, b]; };
export function startsOf(list) {
  const out = Object.fromEntries([...WHEN.map((w) => w[0]), "unclear", "no start by both rules", "too thin"].map((k) => [k, 0]));
  for (const q of list) { const s = startOf(q); out[typeof s === "string" ? s : WHEN.find(([, a, z]) => s[0] >= a && s[0] < z)[0]]++; }
  return out;
}
/** A paper's minute moved back by the wire's lead; the closed hours are one place, 0. */
export const movedBack = (x, lead) => (x === 0 || !lead ? x : x > 0 && x - lead < 240 ? 0 : x - lead);
export function against(q, paper, lead = 0) {
  const x = val(q.r, `${paper}X`), s = startOf(q); if (x === null) return null;
  if (typeof s === "string") return "cannot be told";
  const p = movedBack(x, lead), d = s.map((v) => v - p);
  if (d.every((v) => v <= -6)) return "price first";
  if (d.every((v) => v >= 6)) return val(q.r, "beforeFirst") < p ? "paper first, no trade between" : "paper first";
  return d.every((v) => v >= -5 && v <= 5) ? "together" : "cannot be told";
}
const tally = (v) => { const o = {}; for (const k of v) if (k) o[k] = (o[k] ?? 0) + 1; return o; };
export function describe(rows, leads = [0, 0]) {
  const ok = rows.filter((q) => q.r && val(q.r, "status") === 0), big = new Map();
  for (const q of ok) { const g = Math.exp(chg(q.r, "g")) - 1, k = q.what === "jump" || q.what === "fall" ? q.what : q.what === "like" || q.what === "ordinary" ? (Math.abs(g) >= 0.05 - 1e-12 ? `${q.what} ${g > 0 ? "up" : "down"} 5% or more` : null) : null; if (!k) continue; if ((k === "jump" && g <= 0) || (k === "fall" && g >= 0)) continue; (big.get(k) ?? big.set(k, new Map()).get(k)).set(`${q.s}|${q.day}`, q); }
  const apart = (q) => q.stored !== null && Math.abs(Math.exp(chg(q.r, "g")) - 1 - q.stored) > 0.01, out = { stockDays: ok.length, notUsable: tally(rows.filter((q) => q.r && val(q.r, "status") !== 0).map((q) => String(val(q.r, "status")))), setAside: rows.filter((q) => !q.r && q.aside).length, notRead: rows.filter((q) => !q.r && !q.aside).length, moreThanAPointFromTheStoredMove: ok.filter(apart).length, groups: {} };
  for (const [k, m] of big) {
    const all = [...m.values()].filter((q) => !apart(q)), g = (out.groups[k] = { stockDays: all.length, leftOutAsApart: m.size - all.length, byKind: {} });
    const say = (v) => (v.length < 30 ? { stockDays: v.length } : { stockDays: v.length, shares: sharesOf(v), starts: startsOf(v) });
    g.all = say(all); for (const p of ["results", "news", "none"]) g.byKind[p] = say(all.filter((q) => kindOf(q.r) === p));
    g.byYear = Object.fromEntries([...new Set(all.map((q) => q.day.slice(0, 4)))].sort().map((y) => { const v = all.filter((q) => q.day.startsWith(y)); return [y, v.length < 30 ? { stockDays: v.length } : { stockDays: v.length, atTheOpen: sharesOf(v, 1).open.share, anHourLater: sharesOf(v, 1)["+60"].share }]; }));
    g.againstThePaper = Object.fromEntries(["results", "news"].map((p) => { const v = all.filter((q) => val(q.r, `${p}X`) !== null && (p === "results" || val(q.r, "resultsX") === null)); return [p, { asCounted: tally(v.map((q) => against(q, p))), movedBackByTheMiddleLead: tally(v.map((q) => against(q, p, leads[0]))), byTheNinetieth: tally(v.map((q) => against(q, p, leads[1]))) }]; }));
    // looking back: what of the move was still to come once the paper was out
    g.stillToComeAfterThePaper = Object.fromEntries(["results", "news"].map((p) => [p, Object.fromEntries(AFTER_PAPER.map((n) => { const v = all.filter((q) => val(q.r, `${p}G+${n}`) !== null), s = v.map((q) => Math.sign(chg(q.r, "g"))); return [n, v.length < 30 ? null : 1 - sum(v.map((q, i) => s[i] * chg(q.r, `${p}G+${n}`))) / sum(v.map((q, i) => s[i] * chg(q.r, "g")))]; }))]));
  }
  return out;
}

async function main([what, dir, rowsFile, outFile, more]) {
  const { rows } = load(dir, rowsFile);
  if (what === "describe") { writeFileSync(outFile, `${JSON.stringify({ registerId: "2026-12-30-cause2-when-the-move-began", ...describe(rows, (more ?? "0,0").split(",").map(Number)) }, round, 1)}\n`); return; }
  const cells = tableOf(rows);
  if (what === "counts") { for (const c of cells) console.log(c.cell, "|", Object.values(c.halves).map((h) => `${h.stockDays} stock-days, ${h.sessions} sessions`).join(" | "), "| nobody could act", c.nobodyCouldAct); return; }
  let others = new Array(Number(more ?? 0)).fill(1);
  if (what === "score") {
    if (rows.some((q) => ["open", "during", "papers"].includes(q.lot) && !q.r && !q.aside)) throw new Error("not every day of the three lots has been read or set aside: the scoring runs once, when they are all there");
    const entries = JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries, { registerPs } = await import("./sig21.mjs"), S = await import("../src/lib/sig21/study.ts");
    if (!entries.some((e) => e.id === ID)) throw new Error("not in the register");
    others = [...(await registerPs(entries.filter((e) => e.id !== ID))), ...new Array(S.MANY[S.BATCH_ID]).fill(1)];
  } else if (what !== "try") throw new Error("describe, counts, score or try");
  const out = { registerId: ID, others: others.length, cells: judge(cells, others), fallsNotJudged: tableOf(rows, -1) };
  writeFileSync(outFile, `${JSON.stringify(out, round, 1)}\n`); if (what === "score") writeFileSync(`${outFile}.others.json`, JSON.stringify(others));
  for (const c of out.cells) console.log(c.answer.padEnd(16), c.cell.padEnd(52), c.stockDays, c.sessions, (100 * c.before).toFixed(2), (100 * c.after).toFixed(2), c.correctedOn.toFixed(4), c.correctedBack.toFixed(4));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main(process.argv.slice(2));
