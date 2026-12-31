// earn8: the lot of 360 real company-quarters, the sheets for the readers, the seal and the one judging (register
// 2026-12-31-earn8-number-trends). Reads the site's own exports saved OUTSIDE the repository; no request, no price.
//   N="node --experimental-strip-types scripts/earn8-numbers.mjs"
//   $N lot   <exports dir> <dir>                    lot.json: 360 units by lot, a sixth of each group to work on
//   $N sheet <exports dir> <dir> <work|aside> <lines a sheet>   the figures with a number only: no name, industry or date
//   $N seal  <dir>                                  fingerprints of the lot, the finder's code and the labels
//   $N judge <exports dir> <dir> <work|aside> [out] lays the finder beside the labels; "aside" needs the seal and runs once
//   $N held  <exports dir>                          how many companies and quarter-ends hold each figure
// Labels: <dir>/labels/<reader>-<sheet>.txt, lines "W001 U N - D X" in the order sales, gross, profit, cash, shares.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import * as N from "../src/lib/trends/numbers.ts";
import { dice, shuffled } from "../src/lib/trends/rule.ts";
import { universe } from "../src/lib/universe-data.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";

export const SEED = 20261231, ENTRY = "2026-12-31-earn8-number-trends";
const plain = (s) => String(s ?? "").trim().toUpperCase().replace(/[-/]/g, ".");
const lines = function* (dir, kind) { for (const f of readdirSync(dir).filter((f) => f.startsWith(`${kind}-`) && f.endsWith(".jsonl.gz")).sort()) for (const l of gunzipSync(readFileSync(join(dir, f))).toString("utf8").split("\n")) if (l) yield JSON.parse(l); };
export function industries() { const out = new Map(); for (const m of [...universe.markets, ...cheapUniverse.markets]) if (!out.has(plain(m.s))) out.set(plain(m.s), m.ind?.trim() || null); return out; }

/** cik -> its quarter-ends, for the companies whose figures mean what the rules think they mean. */
export function companies(dir, industryOf) {
  const out = new Map(), raw = new Map();
  for (const o of lines(dir, "fh")) if (!N.leftOut(industryOf(plain(o.symbol)))) raw.set(String(o.cik), { rows: o.rows, months: [] });
  for (const o of lines(dir, "fl")) if (o.kind === "periodic") raw.get(String(o.cik))?.months.push({ filed: o.filed, end: o.f.xbrl_end ?? null, months: o.f.runway_months ?? null });
  for (const [cik, c] of raw) out.set(cik, N.quartersOf(c.rows, c.months));
  return out;
}

// ---------------------------------------------------------------- the draw: nets wider than the rules, worked out here and not by the finder
const crossing = (qs, t, k, s) => [0, 1, 2].some((i) => { const a = qs[t - i - 1]?.[k]?.[0], b = qs[t - i]?.[k]?.[0]; return a != null && b != null && s * a <= 0 && s * b > 0; });
const growthAt = (qs, t) => { const tag = N.heading(qs, t, 8); if (!tag) return null; const s = (i) => qs[t - i].sales[tag][0]; return s(4) > 0 && s(8) > 0 ? s(0) / s(4) - s(4) / s(8) : null; };
const over = (qs, t, k) => { const a = qs[t - 4]?.[k]?.[0], b = qs[t]?.[k]?.[0]; return a == null || b == null ? null : [a, b]; };
const near = (x, f) => x != null && f(x);
export const NETS = [
  ["profit-up", 40, (q, t) => crossing(q, t, "ni", 1)], ["profit-down", 40, (q, t) => crossing(q, t, "ni", -1)], ["cash-up", 40, (q, t) => crossing(q, t, "cfo", 1)],
  ["cash-low", 40, (q, t) => q[t].months != null && q[t].months[0] < 15 && (q[t - 4].months == null || q[t].months[0] < q[t - 4].months[0])],
  ["sales-up", 16, (q, t) => near(growthAt(q, t), (g) => g >= 0.03)], ["sales-down", 16, (q, t) => near(growthAt(q, t), (g) => g <= -0.03)],
  ["gross-up", 18, (q, t) => near(over(q, t, "gm"), ([a, b]) => b - a >= 0.01)], ["gross-down", 18, (q, t) => near(over(q, t, "gm"), ([a, b]) => b - a <= -0.01)],
  ["shares-up", 18, (q, t) => near(over(q, t, "shares"), ([a, b]) => b >= 1.03 * a)], ["shares-down", 18, (q, t) => near(over(q, t, "shares"), ([a, b]) => b <= 0.99 * a)],
  ["any", 96, () => true],
];
export function drawLot(cos, nets = NETS, seed = SEED) {
  const all = []; for (const [cik, qs] of [...cos].sort((a, b) => (a[0] < b[0] ? -1 : 1))) for (let t = 8; t < qs.length; t++) if (N.knownDay(qs, t)) all.push([cik, qs[t].end, qs, t]);
  const rand = dice(seed), used = new Set(), work = [], aside = [], pool = {};
  for (const [net, n, test] of nets) {
    const fits = all.filter((u) => !used.has(u[0]) && test(u[2], u[3])), got = []; pool[net] = fits.length;
    for (const u of shuffled(fits, rand)) { if (got.length >= n) break; if (used.has(u[0])) continue; used.add(u[0]); got.push({ net, cik: u[0], end: u[1] }); }
    const w = Math.floor(got.length / 6); work.push(...got.slice(0, w)); aside.push(...got.slice(w));
  }
  const number = (xs, letter) => shuffled(xs, rand).map((u, i) => ({ id: `${letter}${String(i + 1).padStart(3, "0")}`, ...u }));
  return { registerId: ENTRY, seed, units: all.length, companies: new Set(all.map((u) => u[0])).size, pool, work: number(work, "W"), aside: number(aside, "A") };
}

// ---------------------------------------------------------------- the sheet
const m = (x) => { if (x == null) return "-"; const v = x / 1e6, a = Math.abs(v); return a >= 1000 ? v.toFixed(0) : a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : v.toFixed(2); }, p = (x) => (x == null ? "-" : `${(100 * x).toFixed(1)}`);
export function sheetOf(id, qs, t) {
  const tag = N.heading(qs, t, 8), s = (i) => (tag ? qs[t - i].sales[tag][0] : null), out = [`## ${id}`];
  for (let i = 8; i >= 0; i--) {
    const q = qs[t - i], g = tag && i <= 4 && s(i + 4) > 0 ? s(i) / s(i + 4) - 1 : null, was = i <= 7 && tag && s(i + 1) != null && i <= 4 ? (s(i) - s(i + 1)) / (s(i + 4) / 4) : null;
    out.push([i ? `-${i}` : "now", m(s(i)), p(g), p(was), q.rev && q.rev[0] >= N.RULE.leastSales && q.gm ? p(q.gm[0]) : "-", m(q.ni?.[0]), m(q.cfo?.[0]), q.months ? q.months[0].toFixed(0) : "-", m(q.shares?.[0]), m(q.equity?.[0])].join(" | "));
  }
  const redone = Array.from({ length: 9 }, (_, i) => i).filter((i) => qs[t - i].corrected).map((i) => (i ? `-${i}` : "now"));
  if (redone.length) out.push(`later corrected: ${redone.join(", ")}`);
  return out.join("\n");
}
const place = (qs, end) => qs.findIndex((q) => q.end === end);
const sha = (x) => createHash("sha256").update(x).digest("hex"), here = fileURLToPath(new URL("..", import.meta.url));
export const CODE = ["src/lib/trends/numbers.ts", "scripts/earn8-numbers.mjs"];
export const PAIRS = [["sales", "sales-faster", "sales-slower"], ["gross", "gross-better", "gross-worse"], ["profit", "first-profit", "first-loss"], ["cash", "cash-turned", "cash-low"], ["shares", "shares-more", "shares-fewer"]];

/** Each unit's five answers: what two readers agree on, else what the third settles; "?" when all three differ. */
export function settle(dir) {
  const by = {}; for (const f of readdirSync(join(dir, "labels")).filter((f) => f.endsWith(".txt")).sort()) { const who = f[0]; for (const l of readFileSync(join(dir, "labels", f), "utf8").split("\n")) { const w = l.trim().split(/\s+/); if (!/^[WA]\d{3}$/.test(w[0] ?? "")) continue; if (w.length !== 6 || w.slice(1).some((x) => !/^[UDNX-]$/.test(x))) throw new Error(`${f}: a line that is no answer: ${l}`); (by[w[0]] ??= {})[who] = w.slice(1); } }
  return Object.fromEntries(Object.entries(by).map(([id, r]) => [id, PAIRS.map((_, i) => { const [a, b, c] = ["a", "b", "c"].map((k) => r[k]?.[i]); return a === b ? a : c && (c === a || c === b) ? c : c ? "?" : `${a}/${b}`; })]));
}
const low = (k, n) => { if (!n) return null; const z = 1.96, q = k / n; return (q + (z * z) / (2 * n) - z * Math.sqrt((q * (1 - q)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n); };
export const BAR = { right: 0.9, found: 0.7, least: 12 };
export function score(cos, lot, truth) {
  const out = {}, wrong = [], caught = {};
  for (const [name, up, down] of PAIRS) for (const k of [up, down]) out[k] = { taken: 0, right: 0, there: 0, found: 0, unclear: 0 };
  for (const u of lot) {
    const qs = cos.get(u.cik), r = N.readAt(qs, place(qs, u.end)), has = new Set(r.found.map((f) => f.kind)); for (const [k, why] of Object.entries(r.caught)) { (caught[k] ??= {})[why] = (caught[k][why] ?? 0) + 1; }
    PAIRS.forEach(([name, up, down], i) => { const a = truth[u.id]?.[i]; if (a == null) throw new Error(`${u.id} has no answer`); if (a.includes("/")) throw new Error(`${u.id} ${name}: the readers differ and nobody settled it`);
      for (const [k, sign] of [[up, "U"], [down, "D"]]) { const o = out[k], said = has.has(k); if (a === "?") { o.unclear++; continue; } if (said) o.taken++; if (a === sign) o.there++; if (said && a === sign) { o.right++; o.found++; } else if (said || a === sign) wrong.push([u.id, u.net, k, said ? "taken" : "missed", a, r.caught[k] ?? ""]); } });
  }
  for (const o of Object.values(out)) { o.rightShare = o.taken ? o.right / o.taken : null; o.foundShare = o.there ? o.found / o.there : null; o.rightLow = low(o.right, o.taken); o.answer = o.taken < BAR.least || o.there < BAR.least ? "too few to tell" : o.rightShare >= BAR.right && o.foundShare >= BAR.found ? "passed" : "did not pass"; }
  return { kinds: out, wrong, caught };
}

async function main([what, ...a]) {
  const ind = industries(), load = (d) => companies(d, (s) => ind.get(s) ?? null), read = (f) => JSON.parse(readFileSync(f, "utf8"));
  if (what === "held") {
    const cos = load(a[0]), n = {}; let ends = 0; for (const qs of cos.values()) for (const k of ["sales", ...N.LEVELS]) { const c = qs.filter((q) => (k === "sales" ? Object.keys(q.sales).length : q[k])).length; if (c) { (n[k] ??= [0, 0])[0]++; n[k][1] += c; } } for (const qs of cos.values()) ends += qs.length;
    console.log(JSON.stringify({ companies: cos.size, quarterEnds: ends, held: n }));
  } else if (what === "lot") {
    if (existsSync(join(a[1], "lot.json"))) throw new Error("the lot is drawn already and is never drawn again");
    const lot = drawLot(load(a[0])); mkdirSync(a[1], { recursive: true }); writeFileSync(join(a[1], "lot.json"), JSON.stringify(lot, null, 1));
    console.log(lot.units, "units of", lot.companies, "companies;", JSON.stringify(lot.pool), lot.work.length, "to work on,", lot.aside.length, "apart");
  } else if (what === "sheet") {
    const cos = load(a[0]), lot = read(join(a[1], "lot.json"))[a[2]], size = Number(a[3] ?? 80), dir = join(a[1], "sheets"); mkdirSync(dir, { recursive: true });
    for (let i = 0; i * size < lot.length; i++) writeFileSync(join(dir, `${a[2]}-${i + 1}.txt`), `${lot.slice(i * size, (i + 1) * size).map((u) => { const qs = cos.get(u.cik); return sheetOf(u.id, qs, place(qs, u.end)); }).join("\n\n")}\n`);
    console.log(Math.ceil(lot.length / size), "sheets");
  } else if (what === "seal") {
    const labels = readdirSync(join(a[0], "labels")).filter((f) => /aside/.test(f)).sort();
    console.log(JSON.stringify({ registerId: ENTRY, sealed: new Date().toISOString(), lot: sha(readFileSync(join(a[0], "lot.json"))), labels: Object.fromEntries(labels.map((f) => [f, sha(readFileSync(join(a[0], "labels", f)))])), code: Object.fromEntries(CODE.map((f) => [f, sha(readFileSync(join(here, f)))])) }, null, 1));
  } else if (what === "judge") {
    const lot = read(join(a[1], "lot.json")), out = a[3];
    if (a[2] === "aside") {
      const seal = read(join(here, "research/earn/round8-seals.json")); if (out && existsSync(out)) throw new Error("judged already: it runs once");
      if (seal.lot !== sha(readFileSync(join(a[1], "lot.json"))) || Object.entries(seal.labels).some(([f, h]) => sha(readFileSync(join(a[1], "labels", f))) !== h) || CODE.some((f) => seal.code[f] !== sha(readFileSync(join(here, f))))) throw new Error("something changed after the seal: nothing is judged");
    }
    const r = { registerId: ENTRY, part: a[2], units: lot[a[2]].length, ...score(load(a[0]), lot[a[2]], settle(a[1])) }; if (out) writeFileSync(out, JSON.stringify(r, null, 1));
    console.log(JSON.stringify(r.kinds, null, 0).replaceAll("},", "},\n")); console.log(JSON.stringify(r.caught)); if (a[2] === "work") console.log(r.wrong.map((w) => w.join(" ")).join("\n"));
  } else throw new Error("held | lot | sheet | seal | judge");
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main(process.argv.slice(2));
