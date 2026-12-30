// strat2: the bond batch (2026-12-30-strat2-bond-batch).
//   PULSE_CACHE=<cache folder> node --experimental-strip-types scripts/strat2-batch.mjs power <file>    before the entry: counts, costs, and errors with the decisions moved by lot; no lead, sign or t of a rule
//   PULSE_CACHE=<cache folder> node --experimental-strip-types scripts/strat2-batch.mjs score <file>    the registered run, once
//   PULSE_CACHE=<cache folder> node --experimental-strip-types scripts/strat2-batch.mjs fund4 <file>    question 4 on its fund once more, interest spread over the month (audit.md, the slip found after scoring)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as B from "../src/lib/strat2/batch.ts";
import { runCloses } from "../src/lib/buytest/closes.ts";
import { lots } from "../src/lib/buytest/worlds.ts";
import { bhAdjust, normCdf } from "../src/lib/multiple-testing.ts";
import { closesDifferences, secondCloses } from "./strat1-lib.mjs";
import { apart, chart, spreadInterest, readLines, second } from "./strat2-lib.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url)), tidy = (_k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toPrecision(6)) : v);
export function bonds() { const r = readLines(); return { ...r, bills: chart("history-us-yahoo-IRX-from1927.json", false) }; }
export function funds(b) {
  const at = new Map(b.lines.days.map((d, i) => [d, i])), of = (p) => chart(p).flatMap(([d, v]) => (at.has(d) ? [[at.get(d), v]] : [])), X = (s) => of(`xasset-yahoo-${s}.json`), shy = of("entry-oc-yahoo-SHY.json"), ief = X("IEF");
  return { Q1: { 10: ief }, Q2: { 2: shy, 5: X("VFITX"), 10: ief, long: X("TLT") }, Q3: { 2: shy, 10: ief }, Q4: { long: X("VUSTX") } };
}
/** The same decisions on other months: names stay in their order, moved round the calendar by lot, so runs stay runs. */
function moved(b, q, s, r) {
  const M = B.monthEnds(b.lines.days), first = s.asked.decisions[0].a, all = q === "Q4" ? s.asked.decisions : M.slice(0, -1).map((a, i) => ({ a, hold: M[i + 1] - a })).filter((x) => x.a >= (s.asked.span?.[0] ?? first) && b.lines.days[x.a].slice(0, 7) <= B.SET.lastDecision);
  const by = new Map(s.asked.decisions.map((d) => [d.a, d.name])), n = all.length, k = 12 + r.int(n - 24);
  if (q === "Q4") return all.map((d) => ({ ...d, a: d.a - 5 - r.int(11) }));
  return all.flatMap((x, i) => { const name = by.get(all[(i + k) % n].a); return name ? [{ ...x, name }] : []; });
}
const middle = (x) => x.slice().sort((a, b) => a - b)[x.length >> 1];
async function main([what, file]) {
  if (!["power", "score", "fund4"].includes(what) || !file) throw new Error("power, score or fund4, and a file");
  if (existsSync(file)) throw new Error("run once already");
  const b = bonds(), real = funds(b), stages = Object.fromEntries(B.QUESTIONS.map((q) => [q, B.stage(b, q)])), realStages = Object.fromEntries(B.QUESTIONS.map((q) => [q, B.stage(b, q, real[q])]));
  if (what === "fund4") {
    const at = new Map(b.lines.days.map((d, i) => [d, i])), rows = spreadInterest("xasset-yahoo-VUSTX.json").flatMap(([d, v]) => (at.has(d) ? [[at.get(d), v]] : [])), r = B.readOf(b, "Q4", B.stage(b, "Q4", { long: rows }));
    writeFileSync(file, `${JSON.stringify({ registerId: B.BATCH_ID, what: "question 4 on VUSTX, interest spread over the days it was earned", ...r }, tidy, 1)}\n`);
    console.log(r.parts.map((p) => `${p.over} before ${(100 * p.before.mean).toFixed(3)} after ${(100 * p.after.mean).toFixed(3)} t ${p.after.t?.toFixed(2)} halves ${p.halves.map((h) => (100 * h).toFixed(3))}`).join("; ")); return;
  }
  if (what === "power") {
    const out = {};
    for (const q of B.QUESTIONS) {
      const s = stages[q], d = s.asked.decisions, names = {}; for (const x of d) names[x.name] = (names[x.name] ?? 0) + 1;
      const o = { decisions: d.length, from: b.lines.days[d[0].a], to: b.lines.days[d.at(-1).a], names, trips: s.asked.trips, costACall: s.world.names[d[0].name].cost, onFunds: { decisions: realStages[q].asked.decisions.length, from: b.lines.days[realStages[q].asked.decisions[0].a] }, against: {} };
      if (s.asked.amounts) o.amount = { least: Math.min(...s.asked.amounts), middle: middle(s.asked.amounts), most: Math.max(...s.asked.amounts) };
      const draws = q === "Q3" ? 1 : 200, r = lots(20271000), e = {}, yes = {};
      for (let i = 0; i < draws; i++) {
        const w = runCloses(s.world, B.callsOf(s.world, q === "Q3" ? d : moved(b, q, s, r), s.asked.span)).whole;
        for (const v of B.JUDGES[q]) { (e[v] ??= []).push(w[v].before.error); yes[v] = (yes[v] ?? 0) + (w[v].before.p < 0.05); }
      }
      for (const v of B.JUDGES[q]) {
        const err = middle(e[v]), see = (points, t) => Number((1 - normCdf(t - points / 100 / 12 / err)).toFixed(3));
        o.against[v] = { error: err, ...(draws > 1 && v !== "cash" ? { saidYesToNothing: yes[v] / draws } : {}), smallestSeen: { "at twice its error, 80 in 100, points a year held": 1200 * 2.84 * err, "at the corrected line (3.93 errors), points a year held": 1200 * 4.77 * err }, chanceToSee: Object.fromEntries([1, 2, 4].map((p) => [`${p} a year`, [see(p, 2), see(p, 3.93)]])) };
      }
      out[q] = o;
    }
    writeFileSync(file, `${JSON.stringify(out, tidy, 1)}\n`); console.log(JSON.stringify(out, tidy, 1)); return;
  }
  const entries = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries;
  if (!entries.some((e) => e.id === B.BATCH_ID)) throw new Error("the batch is not in the register: nothing is scored");
  const { registerPs } = await import("./sig21.mjs"), others = await registerPs(entries.filter((e) => e.id !== B.BATCH_ID));
  const read = B.QUESTIONS.map((q) => B.readOf(b, q, stages[q])), onFunds = B.QUESTIONS.map((q) => B.readOf(b, q, realStages[q])), adjusted = bhAdjust([...read.map((r) => r.p), ...others]), alone = bhAdjust(read.map((r) => r.p));
  // the second programs: the decisions and lines from the rules page alone, and the bench's own second program on the same worlds
  const two = second("batch"), decided = (s) => ({ decisions: s.asked.decisions.map((d) => [d.a, d.name, d.hold]), cost: s.world.names[s.calls[0].name].cost, ...(s.asked.amounts ? { amounts: s.asked.amounts, level: s.world.names.short.rows } : {}) });
  const differ = [...apart(Object.fromEntries(B.QUESTIONS.map((q) => [q, decided(stages[q])])), two.line, "line"), ...apart(Object.fromEntries(B.QUESTIONS.map((q) => [q, decided(realStages[q])])), two.funds, "funds")];
  const all = [...B.QUESTIONS.map((q) => stages[q]), ...B.QUESTIONS.map((q) => realStages[q])], bench = secondCloses(all.map((s) => ({ ...s.world, calls: s.calls }))).flatMap((o, i) => closesDifferences(runCloses(all[i].world, all[i].calls), o));
  // shown, not judged
  const free = (() => { const g = (n) => b.lines.gain[n], s = B.askShort(b, g(2), g(10), 0), w = B.worldOf(b.lines.days, stages.Q3.world.cash, { short: s.level }, stages.Q3.world.names.short.cost); return B.readOf(b, "Q3", { world: w, asked: s, calls: B.callsOf(w, s.decisions) }).parts[0]; })();
  const out = { registerId: B.BATCH_ID, tests: read.length + others.length, programs: { decisionsApart: differ.length, benchApart: bench.length, first: [...differ, ...bench].slice(0, 20) }, cells: read.map((r, i) => ({ ...r, adjusted: adjusted[i], adjustedInBatch: alone[i], ...B.judge(r, onFunds[i], adjusted[i]), funds: onFunds[i] })), shortWithoutTheHalfPoint: free };
  writeFileSync(file, `${JSON.stringify(out, tidy, 1)}\n`);
  for (const c of out.cells) console.log(c.id, c.verdict, c.calls, c.parts.map((p) => `${p.over} ${(100 * p.after.mean).toFixed(3)} t ${p.after.t?.toFixed(2)}`).join("; "), c.fails.join("; "));
  console.log("programs apart:", differ.length, bench.length);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main(process.argv.slice(2));
