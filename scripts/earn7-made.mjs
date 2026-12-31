// earn7: a made-up market with made-up company figures, where the answer is known, in the files the real ones come in. For the
// two programs of 2026-12-31-earn7-do-turns-pay. No request.
//   none: nothing follows a turn. good: the 63 sessions after a good turn bring 8% more. bad: after a bad one 8% less.
//   late: all of it is there at the entry's open, so nothing is left. both: good and bad.
import { mkdirSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import * as T from "../src/lib/trends/after-turn.ts";
import { quartersFromHistory, quartersFromMeasures } from "../src/lib/trends/readings.ts";
import { isSession } from "../src/lib/nyse-calendar.ts";

const DAY = 86_400_000, iso = (t) => new Date(t).toISOString().slice(0, 10), NI = 9;
export function madeMarket({ hidden = "none", seed = 7, stocks = 360, from = "2013-01-02" } = {}) {
  let s = seed >>> 0; const u = () => { s = (s + 0x6d2b79f5) >>> 0; let r = Math.imul(s ^ (s >>> 15), 1 | s); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }, z = () => Math.sqrt(-2 * Math.log(u() + 1e-300)) * Math.cos(2 * Math.PI * u());
  const days = []; for (let t = Date.parse(from); t <= Date.parse("2026-12-24"); t += DAY) if (isSession(iso(t))) days.push(iso(t));
  const N = days.length, next = (d) => { const k = days.findIndex((x) => x > d); return k; }, spy = new Float64Array(N), spyO = new Float64Array(N); let m = 100;
  for (let t = 0; t < N; t++) { spyO[t] = m * Math.exp(0.004 * z()); spy[t] = m *= Math.exp(0.0003 + 0.009 * z()); }
  const w = { days, spy, spyO, syms: [], sector: [], C: [], P: [], D: [], O: [], doubts: {}, fh: [], fl: [] };
  const wave = (mid, size, noise) => { const p = 10 + 12 * u(), a = 2 * Math.PI * u(); return (q) => mid + size * Math.sin((2 * Math.PI * q) / p + a) + noise * z(); };
  for (let i = 0; i < stocks; i++) {
    const sym = i % 40 === 7 ? `B${i}.A` : `S${String(i).padStart(4, "0")}`, cik = String(1000 + i), g = wave(0.1, 0.12, 0.01), mg = wave(0.08, 0.05, 0.005), sh = wave(0.04, 0.03, 0.004), sales = [], rows = [], reports = [], begin = Math.floor(40 * u() ** 3);
    for (let q = 0; q < 67; q++) {
      const end = iso(Date.UTC(2010, 3 + 3 * q, 0)), filed = iso(Date.parse(end) + (u() < 0.01 ? 150 : 28 + Math.floor(20 * u())) * DAY), sale = q < 4 ? 5e7 * Math.exp(2 * u()) : sales[q - 4] * (1 + g(q)); sales.push(sale);
      if (q < begin || filed > "2026-12-20" || u() < 0.01) continue;
      const v = Array(13).fill(null); v[NI] = Math.round(sale * mg(q)); rows.push([filed, end, null, v, { Revenues: Math.round(sale) }]);
      reports.push({ accession: `made-${i}-${q}`, cik, symbol: sym, form: "10-Q", kind: "periodic", filed, f: { xbrl_end: end, share_chg_12m: Number(Math.log(1 + sh(q)).toFixed(6)) } });
    }
    const quarters = new Map(); for (const x of [...quartersFromHistory(rows, NI), ...quartersFromMeasures(reports.map((r) => ({ filed: r.filed, end: r.f.xbrl_end, share_chg_12m: r.f.share_chg_12m })))]) quarters.set(x.end, { ...quarters.get(x.end), ...x });
    const events = T.eventsOf(i, T.turnsOf([...quarters.values()].sort((a, b) => (a.end < b.end ? -1 : 1))), next), push = new Float64Array(N), gap = new Float64Array(N), move = Math.log(1.08);
    for (const e of events) { if (!e.side || e.entry < 0) continue; const on = hidden === "both" || (hidden === "good" && e.side > 0) || (hidden === "bad" && e.side < 0); if (on) for (let k = 0; k < 63 && e.entry + k < N; k++) push[e.entry + k] += (e.side * move) / 63; if (hidden === "late") gap[e.entry] += e.side * move; }
    const swing = 0.012 + 0.02 * u() ** 2, c = new Float64Array(N), o = new Float64Array(N), D = new Float64Array(N); let p = 6 + 60 * u(), usual = 1.2e6 * Math.exp(4 * u()); const listed = u() < 0.2 ? Math.floor(1500 * u()) : 0;
    for (let t = 0; t < N; t++) { p *= Math.exp(gap[t]); o[t] = p * Math.exp(0.003 * z()); p *= Math.exp(Math.log(spy[t] / (spy[t - 1] ?? spy[0])) + push[t] + swing * z()); if (p < 1) p = 1 + u(); c[t] = p; usual *= Math.exp(0.01 * z()); D[t] = usual; if (t < listed || u() < 0.001) c[t] = o[t] = NaN; }
    w.syms.push(sym); w.sector.push(i % 50 === 3 ? null : `T${i % 6}`); w.C.push(c); w.O.push(o); w.P.push(c); w.D.push(D);
    if (u() < 0.1) w.doubts[sym] = [{ day: days[Math.floor(N * u())], kind: "hole" }];
    w.fh.push({ cik, symbol: sym.replace(".", "-"), rows }); w.fl.push(...reports.map((r) => ({ ...r, symbol: r.symbol.replace(".", "-") })));
  }
  return w;
}
export function write(dir, hidden, seed, more = {}) {
  mkdirSync(dir, { recursive: true }); const w = madeMarket({ hidden, seed, ...more }), buf = (rows, X) => Buffer.concat(rows.map((x) => Buffer.from(X.from(x).buffer))), z = (name, rows) => writeFileSync(`${dir}/${name}-0000.jsonl.gz`, gzipSync(`${rows.map((r) => JSON.stringify(r)).join("\n")}\n`));
  writeFileSync(`${dir}/board.json`, JSON.stringify({ days: w.days, spy: [...w.spy], syms: w.syms, sector: w.sector, from: w.syms.map(() => w.days[0]) })); writeFileSync(`${dir}/board.bin`, Buffer.concat([buf(w.C, Float64Array), buf(w.P, Float32Array), buf(w.D, Float32Array)]));
  writeFileSync(`${dir}/opens.json`, JSON.stringify({ spy: [...w.spyO], doubts: w.doubts })); writeFileSync(`${dir}/opens.bin`, buf(w.O, Float64Array)); z("fh", w.fh); z("fl", w.fl);
}
