// algo3 (the learning engine, round 3 of 175, 2026-12-27): closing line value (register
// 2026-12-27-algo3-clv-leads-weather-forward and -props-forward), the skeptic gate (2026-12-27-algo3-skeptic-gate-read)
// and the edge labels (2026-12-27-algo3-edge-labels-read). An in-memory Postgres; no network; the clock is injected
// relative to the real one wherever the code reads one.
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { fitFamily, type Row } from "../algo1/scan.ts";
import { setAlgoEngine } from "../algo1/engine.server.ts";
import { runAlgoNightly } from "../algo2/nightly.server.ts";
import { agreement, clvOf, closes, clvTable, forwardAgreement, forwardCounts, historyAgreement, startOf, tickerDate, units, type ClvInputRow } from "./clv.ts";
import { pearson, signFlipP, skepticAll, skepticOne, type SkepticProposal } from "./skeptic.ts";
import { edgeLabels, edgeSummary, labelCell } from "./edge.ts";
import { selfNotes } from "./self.ts";
import { algo3Check, algo3Dry, readClvRows } from "./engine.server.ts";
import { algo3Params, clvRule, edgeRule, JUDGED, SERIES_STD_OFFSET, skepticRule } from "./params.ts";
import { FORWARD_STATIONS } from "../weather-forward.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const H = 3600_000;
const DAY = 86400_000;
const TODAY = Math.floor(Date.now() / DAY) * DAY;
const iso = (ms: number) => new Date(ms).toISOString();

// ------------------------------------------------------------------------------------------ the close (TR1)
test("the close per group: kickoff from any row of the game, else 14:00Z of the game date; station midnight; else due", () => {
  assert.equal(iso(tickerDate("26DEC03KCLAR")!), "2026-12-03T00:00:00.000Z");
  assert.equal(tickerDate("XYZ"), null);
  const due = Date.parse("2026-12-06T03:15:00Z");
  const kick = new Map([["26DEC03KCLAR", Date.parse("2026-12-04T01:15:00Z")]]);
  assert.deepEqual(startOf("Props", "KXNFLREC-26DEC03KCLAR-LARB-3", due, kick), { at: Date.parse("2026-12-04T01:15:00Z"), rule: "kickoff" });
  assert.deepEqual(startOf("Props", "KXNFLREC-26DEC03KCLAR-LARB-3", due, new Map()), { at: Date.parse("2026-12-03T14:00:00Z"), rule: "kickoff-fallback" });
  assert.deepEqual(startOf("Weather", "KXHIGHCHI-26DEC26-T41", Date.parse("2026-12-27T07:59:00Z"), new Map()), { at: Date.parse("2026-12-26T06:00:00Z"), rule: "station-midnight" });
  assert.deepEqual(startOf("Weather", "KXHIGHLAX-26DEC26-B60.5", Date.parse("2026-12-27T07:59:00Z"), new Map()), { at: Date.parse("2026-12-26T08:00:00Z"), rule: "station-midnight" });
  assert.deepEqual(startOf("Economy", "KXAAAGASW-26DEC29-3.10", due, new Map()), { at: due, rule: "due" });
  // Never later than due.
  assert.equal(startOf("Props", "KXNFLREC-26DEC09XY-A-3", Date.parse("2026-12-09T10:00:00Z"), new Map()).at, Date.parse("2026-12-09T10:00:00Z"));
  // The offsets are the station table's (weather-forward.ts) for every series it lists.
  for (const s of FORWARD_STATIONS) assert.equal(SERIES_STD_OFFSET[s.series], s.stdOffset, s.series);
});

const crow = (subject: string, made: string, quoted: number, extra: Partial<ClvInputRow> = {}): ClvInputRow => ({ subject, made, due: "2026-12-27T07:59:00.000Z", quoted, group: "Weather", ours: 0.4, kickoffAt: null, ...extra });

test("the close is the last row strictly before the start; the open is the first; one row before the start has no close; CLV = move toward f", () => {
  const rs = [
    crow("KXHIGHCHI-26DEC26-T41", "2026-12-25T16:00:00.000Z", 0.2),
    crow("KXHIGHCHI-26DEC26-T41", "2026-12-26T00:08:00.000Z", 0.3, { ours: 0.9 }),
    crow("KXHIGHCHI-26DEC26-T41", "2026-12-26T06:00:00.000Z", 0.9), // at the start: not before it
    crow("KXHIGHCHI-26DEC26-T41", "2026-12-27T00:08:00.000Z", 0.99), // during the measured day
    crow("KXHIGHMIA-26DEC26-T80", "2026-12-26T00:08:00.000Z", 0.5), // one row only
    crow("KXHIGHMIA-26DEC26-B75.5", "2026-12-26T06:00:00.000Z", 0.5), // first row after the start
    crow("KXHIGHMIA-26DEC26-B75.5", "2026-12-26T07:00:00.000Z", 0.6),
  ];
  const c = closes(rs);
  assert.equal(c.contracts.length, 1);
  const k = c.contracts[0];
  assert.equal(k.open, 0.2);
  assert.equal(k.close, 0.3);
  assert.equal(k.ours, 0.4, "ours is the first row's");
  assert.ok(Math.abs((k.clvOurs as number) - 0.1) < 1e-12, "ours 0.4 above the open 0.2, the price rose 0.1: +0.1");
  assert.equal(c.noClose.Weather, 2);
  assert.ok(Math.abs(clvOf(0.1, 0.2, 0.3) + 0.1) < 1e-12, "below the open, the price rose: against f");
  assert.equal(clvOf(0.2, 0.2, 0.5), 0, "f equal to the open: 0");
  // Kickoff from a sibling row of the same game.
  const p = [
    { subject: "KXNFLREC-26DEC03KCLAR-A-3", made: "2026-12-01T14:40:00.000Z", due: "2026-12-06T03:15:00.000Z", quoted: 0.45, group: "Props", ours: 0.3, kickoffAt: null },
    { subject: "KXNFLREC-26DEC03KCLAR-A-3", made: "2026-12-04T00:07:00.000Z", due: "2026-12-06T03:15:00.000Z", quoted: 0.4, group: "Props", ours: 0.3, kickoffAt: null },
    { subject: "KXNFLRECYDS-26DEC03KCLAR-B-15", made: "2026-12-03T00:15:00.000Z", due: "2026-12-06T03:15:00.000Z", quoted: 0.5, group: "Props", ours: 0.5, kickoffAt: "2026-12-04T01:15:00.000Z" },
  ];
  const pc = closes(p).contracts.find((x) => x.subject.startsWith("KXNFLREC-"))!;
  assert.equal(pc.startRule, "kickoff");
  assert.equal(pc.close, 0.4, "the Thursday-night 00:07Z write is before the 01:15Z kickoff");
  assert.ok(Math.abs((pc.clvOurs as number) - 0.05) < 1e-12);
});

test("challengers get a price-only CLV; the CLV read never selects a grade, an outcome or graded_at", () => {
  const rs = [crow("KXHIGHCHI-26DEC26-T41", "2026-12-25T16:00:00.000Z", 0.2, { ch: { oursNws: 0.1, oursEns: 0.6 } }), crow("KXHIGHCHI-26DEC26-T41", "2026-12-26T00:08:00.000Z", 0.3)];
  const k = closes(rs).contracts[0];
  assert.ok(Math.abs(k.chClv.oursNws + 0.1) < 1e-12 && Math.abs(k.chClv.oursEns - 0.1) < 1e-12);
  const t = clvTable(closes(rs).contracts, 1);
  assert.ok(t.some((x) => x.who === "oursNws" && x.stats.n === 1));
  const eng = code("./engine.server.ts");
  const read = eng.slice(eng.indexOf("export async function readClvRows"), eng.indexOf("const stampsOf"));
  assert.match(read, /from estimates/);
  assert.doesNotMatch(read, /\bhit\b|outcome|graded_at/, "the CLV read");
  const night = code("../algo10/night.server.ts");
  const stamps = night.slice(night.indexOf("export async function readFirstNotes"), night.indexOf("export type NightReads"));
  assert.match(stamps, /from estimates/);
  assert.doesNotMatch(stamps, /\bhit\b|outcome|graded_at/, "the stamp read");
  // clv.ts never sees a grade with a challenger: units() reads ours only.
  const clvCode = code("./clv.ts");
  const unitsFn = clvCode.slice(clvCode.indexOf("export function units"), clvCode.indexOf("export function agreement"));
  assert.doesNotMatch(unitsFn, /chClv|\.ch\b/, "the agreement uses ours only");
});

const contract = (i: number, day: string, made: string, sub: string, open: number, close: number, ours: number) => ({
  subject: `KXHIGH${sub}-X${i}`, group: "Weather", sub: `KXHIGH${sub}`, made, due: `${day}T07:59:00.000Z`, day, start: "", startRule: "station-midnight" as const,
  open, close, closeAt: made, hoursBeforeStart: 1, ours, clvOurs: clvOf(ours, open, close), ch: {}, chClv: {},
});

test("units and agreement: ties out, agree = sign(CLV) = sign(price Brier - ours Brier); history only before 2026-12-28; forward refused before the first look", () => {
  const cs: ReturnType<typeof contract>[] = [];
  const graded = new Map<string, 0 | 1>();
  let i = 0;
  // History: 6 station-days where the price moved toward ours and ours was right (agree), 2 where it moved toward ours and ours was wrong.
  for (let d = 0; d < 8; d++) {
    const day = `2026-12-${String(10 + d).padStart(2, "0")}`;
    for (let k = 0; k < 3; k++) {
      const c = contract(i++, day, `${day}T00:08:00.000Z`, "CHI", 0.3, 0.4, 0.6);
      cs.push(c);
      graded.set(c.subject, d < 6 ? 1 : 0);
    }
  }
  // A tie: no move.
  for (let k = 0; k < 3; k++) {
    const c = contract(i++, "2026-12-20", "2026-12-20T00:08:00.000Z", "MIA", 0.5, 0.5, 0.7);
    cs.push(c);
    graded.set(c.subject, 1);
  }
  // Forward rows that would all disagree: never in the history replay.
  for (let d = 0; d < 5; d++) {
    const day = `2027-01-${String(2 + d).padStart(2, "0")}`;
    for (let k = 0; k < 3; k++) {
      const c = contract(i++, day, `${day}T00:08:00.000Z`, "LAX", 0.3, 0.4, 0.6);
      cs.push(c);
      graded.set(c.subject, 0);
    }
  }
  const us = units(cs.filter((c) => c.made < clvRule.forwardFrom) as never, graded, "Weather");
  assert.equal(us.length, 9);
  assert.equal(us.filter((u) => u.tie).length, 1);
  const a = agreement(us);
  assert.equal(a.agree, 0.75);
  assert.equal(a.ties, 1);
  const h = historyAgreement(cs as never, graded, "Weather");
  assert.equal(h.agree, 0.75, "forward rows are not in the history replay");
  assert.equal(forwardCounts(cs as never).Weather.contracts, 15);
  assert.throws(() => forwardAgreement(cs as never, graded, "Weather", "2027-01-19"), /first checkpoint is 2027-01-20/);
  const f = forwardAgreement(cs as never, graded, "Weather", "2027-01-20");
  assert.equal(f.agree, 0, "on the checkpoint day the forward rows are read");
  // A unit under its minimum rows is not a unit.
  assert.equal(units(cs.slice(0, 2) as never, graded, "Weather").length, 0);
});

test("the CLV params match their register entries word for word", () => {
  const reg = JSON.parse(src("../../../research/register.json")) as { entries: Array<Record<string, unknown>> };
  const w = reg.entries.find((e) => e.id === clvRule.weatherId)!;
  const p = reg.entries.find((e) => e.id === clvRule.propsId)!;
  assert.ok(w && p);
  for (const e of [w, p]) {
    assert.match(String(e.rule), /else 14:00Z of the game date/);
    assert.match(String(e.rule), /local standard midnight of the ticker's date/);
    assert.match(String(e.rule), /\(close - open\) x sign\(f - open\)/);
    assert.match(String(e.test), /made at or after 2026-12-28T00:00Z/);
  }
  assert.match(String(w.rule), /at least 3 such rows/);
  assert.match(String(p.rule), /at least 5 such rows/);
  assert.deepEqual(clvRule.minUnitRows, { Weather: 3, Props: 5 });
  assert.equal((w.sequential as { checkpoints: Array<{ date: string }> }).checkpoints[0].date, clvRule.firstLook.Weather);
  assert.equal((p.sequential as { checkpoints: Array<{ date: string }> }).checkpoints[0].date, clvRule.firstLook.Props);
  assert.equal(clvRule.forwardFrom, "2026-12-28T00:00:00.000Z");
  assert.ok(reg.entries.length >= algo3Params.registerCount, "the engine's BH count never exceeds the register");
});

// ------------------------------------------------------------------------------------------ the skeptic (T1.6)
const day = (i: number) => `2027-01-${String(i + 1).padStart(2, "0")}`;
/** A Props group: receptions under-confident on the high side, the other stat over-confident there (so the group's own recal is near flat). */
function propsRows(opts: { cellBias?: number; days?: number; oneDay?: number; biasOf?: (d: number) => number; cap?: number } = {}): Row[] {
  const rows: Row[] = [];
  let k = 0;
  const D = opts.days ?? 20;
  for (let d = 0; d < D; d++) {
    for (let i = 0; i < 40; i++) {
      const o = [0.2, 0.35, 0.5, 0.65, 0.8][i % 5];
      const bias = opts.biasOf ? opts.biasOf(d) : opts.oneDay == null || d === opts.oneDay ? (opts.cellBias ?? 0.25) : 0;
      const rate = o >= 0.65 ? Math.min(opts.cap ?? 0.97, o + bias) : o;
      rows.push({ t: `KXNFLREC-X${k++}`, p: 0.5, o, y: ((i * 7 + d * 3) % 40) / 40 < rate ? 1 : 0, day: day(d), hl: 50, hour: 1, g: "Props" });
    }
    for (let i = 0; i < 40; i++) {
      const o = [0.2, 0.35, 0.5, 0.65, 0.8][i % 5];
      rows.push({ t: `KXNFLRSHYDS-X${k++}`, p: 0.5, o, y: ((i * 11 + d * 5) % 40) / 40 < (o >= 0.65 ? o - 0.25 : o) ? 1 : 0, day: day(d), hl: 50, hour: 1, g: "Props" });
    }
  }
  return rows;
}
const proposalOn = (rows: Row[], family: "recal" | "shift" | "shrink", extra: Partial<SkepticProposal> = {}): SkepticProposal => {
  const split = day(12);
  const f = fitFamily(family, rows.filter((r) => r.day < split && r.t.startsWith("KXNFLREC-")));
  return { key: `${family}|Props|sub|receptions`, family, group: "Props", dim: "sub", cell: "receptions", params: f.params, firstNight: day(20), coveredBy: null, splitDay: split, testT: 5, ...extra };
};

test("the sign-flip p is exact on few days: six positive days give 1/64, one negative day of equal size 7/64", () => {
  assert.equal(signFlipP([1, 1, 1, 1, 1, 1], 6).p, 1 / 64);
  assert.equal(signFlipP([1, 1, 1, 1, 1, -1], 6).p, 7 / 64);
  const big = signFlipP(Array.from({ length: 20 }, () => 1), 20);
  assert.equal(big.exact, false);
  assert.equal(big.patterns, skepticRule.draws + 1);
  assert.equal(signFlipP(Array.from({ length: 20 }, () => 1), 20).p, big.p, "seeded: the same p every night");
  assert.equal(pearson([1, 2, 3], [2, 4, 6]), 1);
  assert.equal(pearson([1, 1, 1], [2, 4, 6]), 0, "a constant side is no correlation");
});

test("a real cell-specific correction clears all four checks (positive control)", () => {
  const rows = propsRows();
  const v = skepticOne(proposalOn(rows, "recal"), rows, new Map(), []);
  assert.equal(v.verdict, "clears the skeptic", JSON.stringify(v.failed) + v.overlap.why);
  assert.ok(v.luck.pass && v.fewDays.pass && v.overlap.pass && v.lookAhead.pass);
});

test("held: covered by a registered entry, repeating the learning rule or an earlier proposal, resting on one day, or reading an input after the write", () => {
  const rows = propsRows();
  const p = proposalOn(rows, "recal");
  assert.deepEqual(skepticOne({ ...p, coveredBy: "2026-12-24-weak3-props-stat-recalibrated-forward" }, rows, new Map(), []).failed, ["overlap"]);
  // A second, nearly identical proposal is held as a repeat of the first (larger t first).
  const all = skepticAll([{ ...p, key: "shift|Props|sub|receptions", family: "shift", params: proposalOn(rows, "shift").params, testT: 3 }, p], rows, new Map());
  assert.equal(all[0].key, p.key, "larger held-out t first");
  assert.equal(all[0].verdict, "clears the skeptic");
  assert.match(all[1].overlap.why, /proposal recal\|Props\|sub\|receptions/);
  // The whole group under-confident: the cell's correction is the learning rule's own recal member.
  // (the other stat carries the same rows as receptions, so the group's own recal is the cell's correction)
  const cellRows = rows.filter((r) => r.t.startsWith("KXNFLREC-"));
  const same: Row[] = [...cellRows, ...cellRows.map((r) => ({ ...r, t: r.t.replace("KXNFLREC-", "KXNFLRSHYDS-") }))];
  const v2 = skepticOne(proposalOn(same, "recal"), same, new Map(), []);
  assert.ok(v2.failed.includes("overlap"), v2.overlap.why);
  assert.match(v2.overlap.why, /learning rule/);
  // The gain lives on one held-out day only.
  const one = propsRows({ oneDay: 14 });
  const v3 = skepticOne(proposalOn(one, "recal", { params: proposalOn(rows, "recal").params }), one, new Map(), []);
  assert.ok(v3.failed.includes("few-day dependence") || v3.failed.includes("luck"), JSON.stringify(v3.failed));
  // Most of the held-out gain sits on one held-out day (training refits all stay above 0): held for few-day dependence.
  const lean = propsRows({ biasOf: (d) => (d < 12 ? 0.25 : d === 12 ? 0.6 : d === 13 || d === 14 ? 0 : 0.13), cap: 1 });
  const v5 = skepticOne(proposalOn(lean, "recal"), lean, new Map(), []);
  assert.ok((v5.testGain ?? 0) > 0, `held-out gain ${v5.testGain}`);
  assert.equal(v5.fewDays.pass, false);
  assert.equal((v5.fewDays.detail.worst as { side: string }).side, "held-out", v5.fewDays.why);
  assert.ok((v5.fewDays.detail.training as Array<{ gain: number }>).every((x) => x.gain > 0), "every training drop keeps a gain");
  // A stamp of ours's inputs after the write.
  const stamps = new Map(rows.filter((r) => r.day === day(15)).slice(0, 1).map((r) => [r.t, { made: "2027-01-16T00:08:00.000Z", stamps: { seasonAt: "2027-01-16T01:00:00.000Z" } }]));
  const v4 = skepticOne(p, rows, stamps, []);
  assert.deepEqual(v4.failed, ["look-ahead"]);
  // A price-chosen cell is look-ahead by construction.
  assert.ok(skepticOne({ ...p, dim: "price" }, rows, new Map(), []).failed.includes("look-ahead"));
});

test("the skeptic's bars match its register entry", () => {
  const reg = JSON.parse(src("../../../research/register.json")) as { entries: Array<Record<string, string>> };
  const e = reg.entries.find((x) => x.id === skepticRule.registerId)!;
  assert.match(e.rule, /at 0\.8 or more/);
  assert.match(e.rule, /at least 50% of its own/);
  assert.match(e.rule, /2\^G patterns when G is 16 or fewer, else 4,000 draws/);
  assert.match(e.rule, /fails when p is over 0\.05/);
  assert.match(e.rule, /forecastAt, correctionAt, seasonAt/);
  assert.deepEqual([skepticRule.overlapCorr, skepticRule.overlapShare, skepticRule.permutationP, skepticRule.exactUpToDays, skepticRule.draws], [0.8, 0.5, 0.05, 16, 4000]);
  assert.deepEqual([...skepticRule.stamps], ["forecastAt", "correctionAt", "seasonAt"]);
  // The skeptic never changes a status or registers anything.
  assert.doesNotMatch(code("./skeptic.ts") + code("./engine.server.ts"), /status\s*=|registered_as\s*=|register\.json/);
});

// ------------------------------------------------------------------------------------------ edge labels (TR2)
const gapRows = (n: number, days: number, oursBetter: boolean, group = "Weather", t = "KXHIGHCHI"): Row[] =>
  Array.from({ length: n }, (_, i) => {
    const y = i % 2;
    const good = y ? 0.8 : 0.2;
    const bad = y ? 0.6 : 0.4;
    const noise = (i % 7) * 0.01;
    return { t: `${t}-X${i}`, p: oursBetter ? bad + noise : good, o: oursBetter ? good : bad + noise, y, day: `2026-11-${String(1 + (i % days)).padStart(2, "0")}`, hl: 10, hour: 0, g: group };
  });

test("edge labels: proven-edge only with 300 rows on 10 days, the interval below 0 and both halves; trails; too little; challengers by their verdict only", () => {
  assert.equal(labelCell("Weather", "all", gapRows(300, 10, true))!.label, "proven-edge");
  assert.equal(labelCell("Weather", "all", gapRows(299, 10, true))!.label, "too-little-data");
  assert.equal(labelCell("Weather", "all", gapRows(300, 9, true))!.label, "too-little-data");
  const trails = labelCell("Weather", "all", gapRows(300, 10, false))!;
  assert.equal(trails.label, "no-edge");
  assert.match(trails.why, /trails the price/);
  // Better on the earlier half only: no-edge.
  const mixed = [...gapRows(300, 10, true), ...gapRows(300, 10, false).map((r) => ({ ...r, t: `${r.t}b`, day: r.day.replace("2026-11-", "2026-12-") }))];
  assert.equal(labelCell("Weather", "all", mixed)!.label, "no-edge");
  // Far ahead on the earlier half, a little behind on the later half: the interval is below 0 but one half is not.
  const late = gapRows(300, 10, true).map((r) => ({ ...r, t: `${r.t}c`, day: r.day.replace("2026-11-", "2026-12-"), o: r.p, p: r.p + (r.y ? 0.01 : -0.01) }));
  const lean = labelCell("Weather", "all", [...gapRows(300, 10, true), ...late])!;
  assert.ok(lean.ci95 && (lean.ci95[1] as number) < 0, JSON.stringify(lean.ci95));
  assert.equal(lean.label, "no-edge", lean.why);
  assert.match(lean.why, /one half not below 0/);
  const today = iso(TODAY).slice(0, 10);
  const cells = edgeLabels(gapRows(300, 10, false), today, {});
  const inj = cells.find((c) => c.who === "oursInj")!;
  assert.equal(inj.label, "too-little-data");
  const passed = edgeLabels([], today, { [inj.registerId!]: "PASSES" }).find((c) => c.who === "oursInj")!;
  assert.equal(passed.label, "proven-edge");
  assert.equal(edgeLabels([], today, { [inj.registerId!]: "DID NOT PASS" }).find((c) => c.who === "oursInj")!.label, "no-edge");
  assert.ok(cells.some((c) => c.who === "learning rule"));
  assert.deepEqual(edgeSummary(cells).shown, [], "silent where no edge");
  assert.deepEqual(JUDGED, {}, "no forward entry has been judged yet");
  assert.deepEqual([edgeRule.minRows, edgeRule.minDays], [300, 10]);
  // Nothing about a challenger is computed: edge.ts never reads a challenger's value.
  assert.doesNotMatch(code("./edge.ts"), /detail|oursInj\b|\.ch\b|chClv/);
  const reg = JSON.parse(src("../../../research/register.json")) as { entries: Array<Record<string, string>> };
  assert.match(reg.entries.find((x) => x.id === edgeRule.registerId)!.rule, /at least 300 rows on at least 10 due days/);
});

test("the self notes say what the skeptic found, how sure the CLV history is, where CLV is blind, and that no edge is proven", () => {
  const notes = selfNotes({
    clv: { contracts: 10, noClose: { Props: 50 }, table: [{ group: "Props", cell: "all", who: "ours", stats: { n: 40, days: 3, mean: 0.003, ci95: [0.001, 0.005] } }], history: [{ group: "Props", units: 39, ties: 0, agree: 0.308, t: -2.74, days: 13 }] },
    skeptic: { proposals: 2, clears: 0, failedBy: { overlap: 2 }, verdicts: [{ key: "a", verdict: "held by the skeptic", failed: ["overlap"], overlap: { why: "held-out gains correlate 0.97 with learning rule temper" } }, { key: "b", verdict: "held by the skeptic", failed: ["overlap"], overlap: { why: "held-out gains correlate 0.9 with learning rule recal" } }] },
    edge: [{ who: "ours", group: "Props", cell: "all", label: "no-edge" }],
  });
  assert.ok(notes.some((n) => n.kind === "attention" && /stop treating calibration cuts/.test(n.look)));
  assert.ok(notes.some((n) => n.kind === "uncertainty" && /WORSE outcomes/.test(n.why)));
  assert.ok(notes.some((n) => n.kind === "blind spot" && /Props: 50 contracts have no close/.test(n.look)));
  assert.ok(notes.some((n) => /no cell has a proven edge/.test(n.look)));
});

// ------------------------------------------------------------------------------------------ the store and the night
async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table kv (key text primary key, value jsonb, at timestamptz default now());
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    ${src("../../../migrations/0355_algo1_engine.sql")}
    ${src("../../../migrations/0356_algo2_rule.sql")}
    ${src("../../../migrations/0357_algo3_skeptic.sql")}`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

async function put(sql: Sql, r: { subject: string; group: string; made: number; due: number; ours: number | null; quoted: number; hit?: boolean | null; graded?: number | null; extra?: Record<string, unknown> }) {
  const detail = { group: r.group, ours: r.ours, hoursLeft: (r.due - r.made) / H, ...(r.extra ?? {}) };
  await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, graded_at, hit) values ('crowd', ${r.subject}, ${iso(r.made)}, ${iso(r.made)}::timestamptz, ${iso(r.due)}::timestamptz, ${r.quoted}, ${JSON.stringify(detail)}::jsonb, ${r.graded == null ? null : iso(r.graded)}::timestamptz, ${r.hit ?? null})`;
}

const dayTicker = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getUTCFullYear()).slice(2)}${["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"][d.getUTCMonth()]}${String(d.getUTCDate()).padStart(2, "0")}`;
};

test("the night stores the algo3 block once, the verdicts on each proposal, and the check counts; the dry route writes nothing", async () => {
  const sql = await memoryDb();
  const D = TODAY - 3 * DAY; // a market day three days ago, relative to the clock
  for (let i = 0; i < 6; i++) {
    const subject = `KXHIGHCHI-${dayTicker(D)}-T${40 + i}`;
    await put(sql, { subject, group: "Weather", made: D - 14 * H, due: D + DAY + 8 * H, ours: 0.3 + i * 0.05, quoted: 0.4, hit: i % 2 === 0, graded: D + DAY + 9 * H, extra: { oursNws: 0.5 } });
    await put(sql, { subject, group: "Weather", made: D - 6 * H, due: D + DAY + 8 * H, ours: 0.3, quoted: 0.45 });
    await put(sql, { subject, group: "Weather", made: D + 18 * H, due: D + DAY + 8 * H, ours: 0.3, quoted: 0.99 }); // after the start
  }
  await sql`insert into algo_proposals (key, family, grp, dim, cell, rule, params, evidence, expected, first_night, last_night)
    values ('shrink|Weather|all|all', 'shrink', 'Weather', 'all', 'all', 'r', ${JSON.stringify({ w: 0.9, base: 0.4 })}::jsonb, ${JSON.stringify({ splitDay: iso(D - DAY).slice(0, 10), testT: 2.5 })}::jsonb, 'e', ${iso(D).slice(0, 10)}::date, ${iso(D).slice(0, 10)}::date)`;
  const rows = await readClvRows(sql);
  assert.equal(rows.length, 18);
  assert.deepEqual(rows.find((r) => r.ours === 0.3 && r.ch && "oursNws" in r.ch)?.ch, { oursNws: 0.5 });
  const dry = await algo3Dry(sql, TODAY + 40 * 60_000);
  assert.equal(dry.wrote, false);
  assert.equal(dry.clv.contracts, 6);
  assert.ok(dry.clv.table.some((t) => t.who === "oursNws"));
  assert.equal(dry.skeptic.proposals, 1);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from algo_proposals where skeptic is not null`)[0].n, 0, "dry wrote nothing");
  await setAlgoEngine(sql, true, TODAY);
  const note = await runAlgoNightly(sql, TODAY + 37 * 60_000);
  assert.match(note, /algo3: 6 contracts with a close, skeptic 0 of 1 clear/, note);
  assert.doesNotMatch(note, /failed/);
  const [n] = await sql<{ has: boolean; c: number }>`select (summary -> 'algo3') is not null as has, (summary->'algo3'->'clv'->>'contracts')::int as c from algo_nightly where night = ${iso(TODAY).slice(0, 10)}::date`;
  assert.equal(n.has, true);
  assert.equal(n.c, 6);
  const [p] = await sql<{ v: string; night: string }>`select skeptic->>'verdict' as v, skeptic_night::text as night from algo_proposals`;
  assert.equal(p.v, "held by the skeptic");
  assert.equal(p.night, iso(TODAY).slice(0, 10));
  assert.match(await runAlgoNightly(sql, TODAY + 67 * 60_000), /done today/);
  const chk = await algo3Check(sql);
  assert.equal(chk.nightsWithBlock.length, 1);
  assert.deepEqual(chk.proposalsBySkeptic, [{ verdict: "held by the skeptic", n: 1 }]);
});

test("a night whose scan and rule are already stored gets only the algo3 block (the rule is not run twice)", async () => {
  const sql = await memoryDb();
  await put(sql, { subject: "W1", group: "Weather", made: TODAY - DAY, due: TODAY + DAY, ours: 0.2, quoted: 0.3 });
  await setAlgoEngine(sql, true, TODAY);
  await runAlgoNightly(sql, TODAY + 37 * 60_000);
  await sql`update algo_nightly set summary = summary - 'algo3'`;
  const before = (await sql<{ n: number }>`select count(*)::int as n from algo_rule_weights`)[0].n;
  const again = await runAlgoNightly(sql, TODAY + 67 * 60_000);
  assert.match(again, /rule already updated tonight; algo3: /, again);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from algo_rule_weights`)[0].n, before);
});

test("wiring: the routes are window-guarded and read only; the migration only adds columns; the BH count follows the register", () => {
  const jobs = src("../../routes/api/jobs.ts");
  const block = jobs.slice(jobs.indexOf('modeArg === "algo3-dry" || modeArg === "algo3-check"'), jobs.indexOf('if (modeArg === "bp-scoreboard" || modeArg === "bp2-check")'));
  assert.match(block, /tickWindowOpen\(new Date\(\)\)/);
  assert.match(block, /status: 409/);
  assert.doesNotMatch(block, /algo3Store/, "the routes never write");
  const mig = src("../../../migrations/0357_algo3_skeptic.sql").replace(/--.*$/gm, "");
  assert.doesNotMatch(mig, /\b(drop|delete|truncate|update|create)\b/i, "additive only");
  assert.equal((mig.match(/add column if not exists/g) ?? []).length, 2);
  assert.match(code("../algo1/engine.server.ts"), /REGISTER_COUNT_AT_BUILD = algo9Params\.registerCount/);
  assert.match(code("../algo2/nightly.server.ts"), /\["algo3", algo3Store\]/);
  assert.doesNotMatch(src("../../../.github/workflows/collect.yml"), /algo/);
});
