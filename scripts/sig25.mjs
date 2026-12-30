// sig25 (2026-12-30-sig25-faulty-ones-again): old tests that were not a fair test, asked once more on stored prices.
//   node --max-old-space-size=3000 --experimental-strip-types scripts/sig25.mjs noise <list dir> <bars dir> <french dir> <cell> <out dir>   before the entry: counts, and the error with names drawn by lot; prints no result
//   node ... scripts/sig25.mjs score <list dir> <bars dir> <french dir> <cell> <out dir>                                                  the registered run, one cell at a time
//   node ... scripts/sig25.mjs judge <out dir> <results.json>                                                                              the correction and the verdicts
// Prices are read from folders outside the repository and stay there. No request is made.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import * as S from "../src/lib/sig25/batch.ts";
import { lots, stamps } from "../src/lib/buytest/worlds.ts";
import { bhAdjust } from "../src/lib/multiple-testing.ts";
import { readMarket } from "./rise3-after.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
/** Nothing after this day is laid out, so no rule or price can reach it. */
export const END = "2021-12-31";
/** The kept board (closes, opens, prices then, doubts) with the checked reader's highs and lows beside it. */
export function worldOf(listDir, barsDir) {
  const m = readMarket(listDir), all = m.days.findIndex((d) => d > END), T = all < 0 ? m.days.length : all, days = m.days.slice(0, T), at = new Map(days.map((d, i) => [d, i])), names = new Map(), nan = () => new Float64Array(T).fill(NaN), big = new Float64Array(T).fill(1e9);
  const place = (d) => { const k = at.get(d); if (k !== undefined) return k; const z = days.findIndex((x) => x >= d); return z < 0 ? T : z; };
  const base = { basis: "price", vol: big, dollars: big, divs: null, ended: false, takeover: null }, cut = (a) => Float64Array.from(a.subarray ? a.subarray(0, T) : a.slice(0, T));
  names.set("SPY", { ...base, kind: "fund", sector: null, o: cut(m.spyO), h: nan(), l: nan(), c: cut(m.spy), traded: cut(m.spy), doubts: [] });
  m.syms.forEach((s, i) => names.set(s, { ...base, kind: "stock", sector: m.sector[i] === "not stated" ? null : m.sector[i], o: cut(m.O[i]), h: nan(), l: nan(), c: cut(m.C[i]), traded: cut(m.P[i]), doubts: m.doubts[i].map((x) => [place(x.day), x.kind]).filter((x) => x[0] < T) }));
  let matched = 0, apart = 0;
  for (const f of readdirSync(barsDir).filter((x) => /^bars-\d+\.json\.gz$/.test(x)).sort()) for (const x of JSON.parse(gunzipSync(readFileSync(`${barsDir}/${f}`)).toString("utf8")).symbols) {
    const n = names.get(x.s); if (!n || x.s === "SPY") continue;
    x.d.forEach((q, j) => { const t = at.get(new Date(q * 86_400_000).toISOString().slice(0, 10)); if (t === undefined || !(n.c[t] > 0)) return; if (Math.abs(x.c[j] / n.c[t] - 1) > 1e-4) { apart++; return; } matched++; if (x.h[j] > 0) n.h[t] = x.h[j]; if (x.l[j] > 0) n.l[t] = x.l[j]; });
  }
  return { world: { ...stamps(days), asOf: T - 1, spy: "SPY", cash: null, names, sizesHeld: false }, matched, apart };
}
/** The three size groups' daily returns and the bill rate (Kenneth French's library, kept since earlier rounds). */
export function groups(dir) {
  const text = (z) => execFileSync("unzip", ["-p", `${dir}/${z}`], { maxBuffer: 1 << 27 }).toString("utf8").split(/\r?\n/);
  const rf = new Map(); for (const l of text("history-us-french-F-F_Research_Data_Factors_daily.zip")) { const x = l.split(","); if (/^\s*\d{8}$/.test(x[0]) && x.length >= 5) rf.set(x[0].trim(), Number(x[4]) / 100); }
  const d = [], r = { VMS: [], VMM: [], VML: [] }, cash = []; let on = false;
  for (const l of text("history-us-french-Portfolios_Formed_on_ME_daily.zip")) {
    if (/Value Weighted Returns -- Daily/.test(l)) { on = true; continue; } if (/Equal Weighted Returns/.test(l)) break; if (!on) continue;
    const x = l.split(",").map((z) => z.trim()); if (!/^\d{8}$/.test(x[0]) || !rf.has(x[0])) continue;
    const v = [x[2], x[3], x[4]].map(Number); if (v.some((z) => z <= -99)) continue;
    d.push(x[0]); r.VMS.push(v[0] / 100); r.VMM.push(v[1] / 100); r.VML.push(v[2] / 100); cash.push(rf.get(x[0]));
  }
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, S.groupOf(d, v, cash)]));
}
const drawn = (seed) => { const r = lots(seed); return (_t, all, n) => { const a = [...all]; const out = []; for (let k = 0; k < n && a.length; k++) out.push(a.splice(r.int(a.length), 1)[0]); return out.sort((p, q) => p - q); }; };
const stirred = (seed) => { const r = lots(seed); return (past) => { const n = past.length - 1; if (n < 1) return past; return [...past.slice(0, n), past[r.int(n)]]; }; };
const run = (id, g, G, by = null) => id === "VM1" ? S.readOwnCalm(g, by && stirred(by)) : id.startsWith("VM") ? S.readGroupCalm(id, G[id], by && stirred(by)) : id === "MAX" ? S.readMax(g, by && drawn(by)) : id === "STOP" || id === "BRACKET" ? S.readExit(g, id, by && drawn(by)) : id === "BOUNCE" ? S.readBounce(g, by && drawn(by)) : id === "STRONG" ? S.readStrong(g, by && drawn(by)) : S.readAge(g, by && drawn(by));

async function main([what, ...a]) {
  if (what === "judge") {
    const [dir, out] = a, { registerPs } = await import("./sig21.mjs"), entries = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries;
    const read = S.CELLS.map((c) => JSON.parse(readFileSync(`${dir}/score-${c}.json`, "utf8"))), others = (await registerPs(entries.filter((e) => e.id !== S.BATCH_ID))), own = read.map((r) => S.pOf(r) ?? 1), adj = bhAdjust([...own, ...others]), alone = bhAdjust(own);
    const cells = read.map((r, i) => ({ ...S.judge(r, adj[i]), adjustedInBatch: alone[i] }));
    writeFileSync(out, `${JSON.stringify({ registerId: S.BATCH_ID, family: { m: own.length + others.length, batch: own.length, register: others.length }, days: read[0].span, cells }, (_k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toPrecision(6)) : v), 1)}\n`);
    // Two slips in AGE were found by the second program after its first scoring; both earlier readings stay on file.
    const again = ["first-AGE", "second-AGE"].map((f) => JSON.parse(readFileSync(`${dir}/${f}.json`, "utf8")).judged).map((j) => ({ mean: Number(j.mean.toPrecision(6)), t: Number(j.t.toPrecision(6)), days: j.days }));
    const small = cells.map((c) => ({ id: c.id, verdict: c.verdict, calls: c.calls, days: c.judged.days, lead: Number(c.judged.mean.toPrecision(6)), low: Number(c.low.toPrecision(6)), high: Number(c.high.toPrecision(6)), t: Number(c.judged.t.toPrecision(6)), more: Object.fromEntries(Object.entries(c.more).map(([k, v]) => [k, Number(v.toPrecision(6))])) }));
    writeFileSync(here("../src/lib/sig25/results.ts"), `// Generated from the stored scoring of register ${S.BATCH_ID} (scripts/sig25.mjs judge). Do not edit by hand.\nexport type Sig25Cell = { id: string; verdict: "passed" | "did not pass" | "cannot tell"; calls: number; days: number; lead: number; low: number; high: number; t: number; more: Record<string, number> };\nexport const sig25: { registerId: string; from: string; to: string; tests: number; ageScoredBefore: { mean: number; t: number; days: number }[]; cells: Sig25Cell[] } = ${JSON.stringify({ registerId: S.BATCH_ID, from: read.find((r) => r.id === "STOP").span[0], to: read.find((r) => r.id === "STOP").span[1], tests: own.length + others.length, ageScoredBefore: again, cells: small }, null, 1)};\n`);
    for (const c of cells) console.log(c.id, c.verdict, (100 * (c.judged?.mean ?? NaN)).toFixed(2), `t ${c.judged?.t?.toFixed(2)}`, c.fails.join("; "));
    return;
  }
  const [list, bars, french, id, out] = a; mkdirSync(out, { recursive: true });
  if (!S.CELLS.includes(id)) throw new Error("no such cell");
  if (what === "score") {
    if (!JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.some((e) => e.id === S.BATCH_ID)) throw new Error("the batch is not in the register: nothing is scored");
    if (existsSync(`${out}/score-${id}.json`)) throw new Error("scored once already");
  }
  const grouped = id.startsWith("VM") && id !== "VM1", w = grouped ? null : worldOf(list, bars), g = w && S.ground(w.world), G = grouped ? groups(french) : null;
  if (w) console.log(JSON.stringify({ names: g.N.length, sessions: g.T, matched: w.matched, apart: w.apart, months: g.monthEnds.filter((t) => t >= g.first).length, eligibleFirst: S.eligible(g, g.first).length, eligibleLast: S.eligible(g, g.monthEnds.filter((t) => t <= g.last).at(-1)).length }));
  if (what === "noise") {
    const draws = id === "BOUNCE" || id === "VM1" || id === "AGE" ? 5 : id === "STRONG" || grouped ? 20 : 5, e = []; let r;
    for (let k = 1; k <= draws; k++) { r = run(id, g, G, S.SET.seed + k); e.push(r.judged?.error ?? null); }
    // errors and counts only: no mean, no t, no sign
    const x = { id, draws, calls: r.calls, days: r.judged?.days, callsHalf: r.callsHalf, degrees: r.judged?.degrees, errors: e };
    writeFileSync(`${out}/noise-${id}.json`, JSON.stringify(x)); console.log(JSON.stringify(x)); return;
  }
  if (what !== "score") throw new Error("noise, score or judge");
  const r = run(id, g, G), span = g ? [g.w.days[g.first], g.w.days[g.last]] : [G[id].month[0], G[id].month.at(-1)], cut = r.halfAt == null ? null : g ? g.w.days[r.halfAt] : G[id].month[r.halfAt];
  writeFileSync(`${out}/score-${id}.json`, `${JSON.stringify({ ...r, span, cut })}\n`); console.log(id, "written");
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main(process.argv.slice(2));
