// The edge ledger (edge audit 2026-12-08) stays true to the files it reads: every board signal has a row, every row
// names real register entries and carries the ledger's current verdict, no row is a pick without passing every check,
// and the independent recomputations and the multiple-testing helpers do what they say on made-up data.
//   node --experimental-strip-types --test src/lib/edge-ledger.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { edgeLedger } from "./edge-ledger-results.ts";
import { EDGE_VERDICTS, edgeForSignal, isPick, splitByEdge, type EdgeRow } from "./edge-ledger.ts";
import { SIGNALS } from "./board.ts";
import { LEDGER, type RegisterEntry } from "./test-ledger.ts";
import { optionsLeanResults } from "./options-lean-results.ts";
import { h9MakerTaker } from "./h9-maker-taker-results.ts";
import { ruleSweepResults } from "./rule-sweep-results.ts";
type Half = { n: number; mean: number; se: number; t: number };
// The research script is plain .mjs; read through a string URL so the type check does not walk into it.
const S = (await import(String(new URL("../../scripts/edge-ledger.mjs", import.meta.url)))) as {
  bh: (ps: Array<number | null>) => number[];
  holm: (ps: Array<number | null>) => number[];
  pOfWeakest: (zs: Array<number | null>) => number | null;
  deflatedSharpe: (series: number[], trials: number) => { sr: number; sr0: number; dsr: number };
  recomputeRuleSweep: (data: Record<string, Array<[string, number]>>) => Record<string, { months: number; registered: { first: Half; second: Half } }>;
  recomputePreHoliday: (bars: Array<[string, number]>, isSession: (d: string) => boolean, from?: string) => { pre: number; d: number };
};
const { bh, deflatedSharpe, holm, pOfWeakest, recomputePreHoliday, recomputeRuleSweep } = S;

const root = fileURLToPath(new URL("../../", import.meta.url));
const register = (JSON.parse(readFileSync(`${root}research/register.json`, "utf8")) as { entries: RegisterEntry[] }).entries.filter((e) => typeof e?.id === "string");
const ids = new Set(register.map((e) => e.id));

test("every board signal has exactly one edge row, and every row names real register entries", () => {
  for (const s of SIGNALS) assert.equal(edgeLedger.rows.filter((r) => r.boardIds.includes(s.id)).length, 1, `board signal ${s.id}`);
  for (const r of edgeLedger.rows) {
    assert.ok(EDGE_VERDICTS.includes(r.verdict), `${r.id}: ${r.verdict}`);
    assert.ok(r.registerIds.length > 0, r.id);
    for (const id of r.registerIds) assert.ok(ids.has(id), `${r.id} names ${id}, not in the register`);
    assert.ok(r.line.length > 20 && !/undefined|NaN/.test(r.line), `${r.id} line: ${r.line}`);
  }
  assert.equal(new Set(edgeLedger.rows.map((r) => r.id)).size, edgeLedger.rows.length, "row ids are unique");
});

test("each row carries the ledger's current verdict for its first register entry (regenerate when a verdict moves)", async () => {
  for (const r of edgeLedger.rows) {
    const v = (await LEDGER[r.registerIds[0]].read(register)).verdict;
    assert.equal(r.verdictRegistered, v, `${r.id}: file says ${r.verdictRegistered}, ledger says ${v}; run scripts/edge-ledger.mjs`);
  }
});

test("a pick needs every check: after costs, the register-wide false-discovery check, and a passed registered test", () => {
  for (const r of edgeLedger.rows) {
    if (r.verdict !== "real edge after costs") continue;
    assert.equal(r.survivesCosts, true, r.id);
    assert.equal(r.survivesMultiple, true, r.id);
    assert.ok(r.verdictRegistered === "passed" || r.verdictRegistered === "passed in part", r.id);
  }
});

test("the board rows agree with their results files", () => {
  const opt = edgeForSignal(edgeLedger, "options-calls-top-fifth")!;
  const cell = optionsLeanResults.cells.find((c) => c.id === "calls-20")!;
  assert.equal(opt.survivesCosts, cell.afterCost!.pass, "the after-cost flag is the file's own");
  assert.equal(opt.verdict === "real edge after costs", false);
  const k = edgeForSignal(edgeLedger, "kalshi-maker-dear")!;
  const all = h9MakerTaker.cells.find((c) => c.label === "Maker buying at 91-99¢")!.halves.all;
  assert.ok(k.line.includes(`t ${all.t}`), "the whole-archive t is quoted from the file");
  const rs = edgeForSignal(edgeLedger, "rule-sweep-buy")!;
  const passed = ruleSweepResults.rules.filter((u) => u.verdict === "PASS").map((u) => u.id);
  assert.deepEqual((rs.parts as Array<{ id: string }>).map((p) => p.id), passed);
});

test("the independent rule-sweep recompute matched the registered figures when it ran", () => {
  const re = edgeLedger.recompute.ruleSweep as Record<string, { regFirst: number; regSecond: number }> | null;
  if (!re) return; // the cache was not on the machine that generated the file; the notes say so
  for (const u of ruleSweepResults.rules.filter((x) => x.verdict === "PASS")) {
    assert.ok(Math.abs(re[u.id].regFirst - u.gap.first!) <= 0.0002, `${u.id} first half ${re[u.id].regFirst} vs ${u.gap.first}`);
    assert.ok(Math.abs(re[u.id].regSecond - u.gap.second!) <= 0.0002, `${u.id} second half ${re[u.id].regSecond} vs ${u.gap.second}`);
  }
});

test("splitByEdge: only a real edge after costs is a pick; a signal with no row is context", () => {
  const rows = [{ id: "a", boardIds: ["A"], verdict: "real edge after costs" }, { id: "b", boardIds: ["B"], verdict: "edge before costs only" }] as unknown as EdgeRow[];
  const { picks, context } = splitByEdge([{ id: "A" }, { id: "B" }, { id: "C" }], { rows });
  assert.deepEqual(picks.map((s) => s.id), ["A"]);
  assert.deepEqual(context.map((s) => [s.id, s.edge?.id ?? null]), [["B", "b"], ["C", null]]);
  assert.equal(isPick("no edge"), false);
  assert.equal(isPick(undefined), false);
});

test("Benjamini-Hochberg and Holm on a known set", () => {
  const ps = [0.01, 0.04, 0.03, 0.005, null];
  // BH: sorted 0.005, 0.01, 0.03, 0.04, 1 (m = 5) -> 0.025, 0.025, 0.05, 0.05, 1.
  assert.deepEqual(bh(ps).map((x) => Math.round(x * 1e6) / 1e6), [0.025, 0.05, 0.05, 0.025, 1]);
  // Holm: 0.005*5 = 0.025, 0.01*4 = 0.04, 0.03*3 = 0.09, 0.04*2 = 0.08 -> monotone 0.09, 1*1 = 1.
  assert.deepEqual(holm(ps).map((x) => Math.round(x * 1e6) / 1e6), [0.04, 0.09, 0.09, 0.025, 1]);
  assert.equal(pOfWeakest([3, null]), null);
  assert.ok(Math.abs(pOfWeakest([3, 1.96])! - 0.025) < 1e-3);
});

test("deflated Sharpe: the best of many tries needs more than its own Sharpe", () => {
  const series = Array.from({ length: 240 }, (_, i) => (i % 2 ? 0.03 : -0.02));
  const one = deflatedSharpe(series, 2);
  const many = deflatedSharpe(series, 100);
  assert.ok(many.sr0 > one.sr0 && many.dsr < one.dsr, JSON.stringify({ one, many }));
});

test("rule recompute on made-up closes: a rule whose stocks gain 5% more each month shows that gap", () => {
  // 100 stocks over 80 months; stocks 0-9 have wild prices (alternating +/-30%) and gain an extra 5% in each month
  // they are flagged, everyone else drifts 1% a month.
  const data: Record<string, Array<[string, number]>> = {};
  const month = (i: number) => `${2001 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
  for (let k = 0; k < 100; k++) {
    let c = 100;
    data[`S${k}`] = [];
    for (let i = 0; i < 81; i++) {
      data[`S${k}`].push([month(i), c]);
      c *= k < 10 ? (i % 2 ? 0.7 : 1.3) * 1.05 : 1.01;
    }
  }
  const out = recomputeRuleSweep(data);
  // B12 (wildest tenth) is exactly stocks 0-9; their next-month return averages above the rest.
  assert.ok(out.B12.months > 10);
  assert.ok(out.B12.registered.first.mean > 0.03, JSON.stringify(out.B12.registered));
});

test("pre-holiday recompute flags the session before Independence Day and before Christmas", () => {
  const bars: Array<[string, number]> = [];
  let c = 100;
  for (let d = Date.parse("2025-06-02T12:00:00Z"); d <= Date.parse("2025-12-31T12:00:00Z"); d += 86400_000) {
    const day = new Date(d).toISOString().slice(0, 10);
    const wd = new Date(d).getUTCDay();
    if (wd === 0 || wd === 6 || day === "2025-06-19" || day === "2025-07-04" || day === "2025-09-01" || day === "2025-11-27" || day === "2025-12-25") continue;
    const pre = ["2025-06-18", "2025-07-03", "2025-08-29", "2025-11-26", "2025-12-24"].includes(day);
    c *= pre ? 1.01 : 1;
    bars.push([day, c]);
  }
  const isSession = (d: string) => !["2025-06-19", "2025-07-04", "2025-09-01", "2025-11-27", "2025-12-25"].includes(d) && ![0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay());
  const r = recomputePreHoliday(bars, isSession, "2025-06-03");
  assert.equal(r.pre, 5);
  assert.ok(Math.abs(r.d - 0.01) < 1e-9);
});
