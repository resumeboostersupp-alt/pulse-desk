// sentiment7: the no-lean rule, the agreement display, the stopped-source note, the live record's pure parts and the
// two descriptive reads (register family sentiment7-2026-12-22). Pure: no database, no outside host.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { RELEVANCE_MEASURED, TONE_BAR, TONE_MIN_PAIRS, toneGate } from "../sentiment-core/measured.ts";
import { agreementOf, AGREE_LEAN } from "./agreement.ts";
import { stoppedSourceLine } from "../sentiment3.ts";
import { LIVE_RULE, liveState, liveTally, sessionValue, type LiveDay, type LiveRow } from "./live.ts";
import { eventScoreChange, leadOrFollow, movesAround, wilson } from "./descriptive.ts";
import { nextSession } from "../nyse-calendar.ts";

const register = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries?: Array<{ id: string; rule?: unknown }> } | Array<{ id: string }>;
const entries = (Array.isArray(register) ? register : register.entries ?? []) as Array<{ id: string; rule?: unknown }>;

test("the no-lean rule shows a tone only where matching is measured fresh, on 30 pairs or more, at 80% or better", () => {
  assert.equal(TONE_BAR, 0.8);
  assert.equal(TONE_MIN_PAIRS, 30);
  for (const [cls, m] of Object.entries(RELEVANCE_MEASURED)) {
    const g = toneGate(cls as keyof typeof RELEVANCE_MEASURED);
    const ok = m.from === "fresh" && m.pairs >= 30 && m.precision != null && m.precision >= 0.8;
    assert.equal(g.shown, ok, cls);
    if (!ok) assert.match(g.line, /no tone is shown\.$/, cls);
    if (!ok && m.precision != null && m.pairs >= 30 && m.from === "fresh") assert.match(g.line, new RegExp(`right only ${Math.round(m.precision * 100)}% of the time`), cls);
  }
  // The registered expectation, on the figures as they stand: stocks and coins shown; the macro classes hidden.
  assert.equal(toneGate("equity").shown, true);
  assert.equal(toneGate("crypto").shown, true);
  for (const c of ["commodity", "fx", "index", "rates"] as const) assert.equal(toneGate(c).shown, false, c);
  assert.ok(entries.some((e) => e.id === "2026-12-22-sentiment7-no-lean-and-v3"));
});

test("a hidden class's view carries no lean word, and the disagreement line says why", async () => {
  const { buildView } = await import("../sentiment3.ts");
  const now = Date.parse("2026-12-22T20:00:00Z");
  const raw = [0, 1, 2, 3, 4].map((i) => ({ title: `Gold prices surge to record as investors pile in ${i}`, url: `https://example.com/g${i}`, at: new Date(now - i * 3_600_000).toISOString(), outlet: "Reuters", source: "reuters" }));
  const v = buildView({ symbol: "GC=F", kind: "futures", name: "Gold", raw, experts: [], notRead: [], readers: [], lookedFor: "", now, reader: "rules-v4" });
  assert.equal(v.media.tone?.shown, false);
  assert.equal(v.media.gate.shown, false);
  if (v.media.score.score != null) assert.equal(v.media.word, "no tone shown");
  assert.doesNotMatch(v.media.word, /positive|negative|lean/);
});

test("agreement: each reading is named agreeing or disagreeing, never averaged", () => {
  assert.equal(AGREE_LEAN, 20);
  const parts = [
    { key: "options", label: "Option traders", value: 0.5, detail: "", asOf: null },
    { key: "short", label: "Short sellers", value: -0.4, detail: "", asOf: null },
    { key: "insider", label: "Insiders", value: 0.1, detail: "", asOf: null },
    { key: "funds", label: "Funds", value: 0.6, detail: "", asOf: null, stale: true },
    { key: "analyst", label: "Analysts", value: null, detail: "", asOf: null },
  ];
  const a = agreementOf(45, parts, true, "");
  assert.equal(a.compared, true);
  assert.deepEqual(a.rows.map((r) => r.verdict), ["agrees", "disagrees", "no clear lean", "not read", "not read"]);
  assert.equal(a.agree, 1);
  assert.equal(a.disagree, 1);
  assert.match(a.line, /Agree: option traders \(\+50\)\. Disagree: short sellers \(−40\)\./);
  assert.doesNotMatch(a.line, /average|mean|blend/i);
  const mixed = agreementOf(12, parts, true, "");
  assert.equal(mixed.compared, false);
  assert.match(mixed.line, /mixed \(\+12\)/);
  const hidden = agreementOf(45, parts, false, "Headline matching is right only 44% of the time for this market; no tone is shown");
  assert.equal(hidden.compared, false);
  assert.match(hidden.line, /^Not compared: Headline matching/);
});

test("the stopped-source note is said only when more than half of the counted stories came from it", () => {
  const raw = [1, 2, 3, 4].map((i) => ({ url: `u${i}`, source: i <= 3 ? "nasdaq-ticker" : "reuters" }));
  assert.match(stoppedSourceLine(raw, ["u1", "u2", "u3", "u4"]) ?? "", /^3 of the 4 counted stories came from Nasdaq\.com's news by ticker.*January 20, 2027/);
  assert.equal(stoppedSourceLine(raw, ["u1", "u2", "u4", "u4"].slice(0, 4)), null);
  assert.equal(stoppedSourceLine(raw, []), null);
});

test("live record: the first grade is the fifth session after the first day", () => {
  let d: string = LIVE_RULE.firstDay;
  for (let i = 0; i < LIVE_RULE.horizon; i++) d = nextSession(d);
  assert.equal(d, LIVE_RULE.firstGrade);
  assert.equal(LIVE_RULE.firstGrade, "2027-01-05");
  assert.ok(entries.some((e) => e.id === "2026-12-22-sentiment7-live-record"));
});

test("live record: states, session values net of cost, and a tally that is collecting before the judging day", () => {
  assert.equal(liveState({ score: null, toneShown: true, worded: true, stale: false }), "none");
  assert.equal(liveState({ score: 30, toneShown: false, worded: true, stale: false }), "no-tone");
  assert.equal(liveState({ score: 30, toneShown: true, worded: false, stale: false }), "not-worded");
  assert.equal(liveState({ score: 30, toneShown: true, worded: true, stale: true }), "stale");
  assert.equal(liveState({ score: 30, toneShown: true, worded: true, stale: false }), "shown");
  const rows: LiveRow[] = ["A", "B", "C", "D", "E", "F"].map((s, i): LiveRow => [s, "equity", i === 5 ? 10 : i % 2 ? -40 : 40, 5, 3, "shown", "e"]);
  const out = { gradedAt: "", r5: { A: 0.01, B: -0.01, C: 0.01, D: -0.01, E: 0.01, F: 0.5 }, dropped: [] };
  // Five rows lean 20 or more; each earns 1% the way it leaned, less 0.2%; F (score 10) is not counted.
  assert.ok(Math.abs((sessionValue(rows, out, (r) => r[5] === "shown") ?? 0) - 0.008) < 1e-9);
  assert.equal(sessionValue(rows.slice(0, 4), out, () => true), null);
  const day = (d: string): { rec: LiveDay; out: typeof out } => ({ rec: { day: d, writtenAt: "", version: 1, rows }, out });
  const t = liveTally([day("2027-01-04"), day("2027-01-05")], "2027-02-01");
  assert.equal(t.status, "collecting");
  const l5 = t.cells.find((c) => c.cell === "L5(equity)")!;
  assert.equal(l5.sessions, 2);
  assert.equal(l5.verdict, "collecting");
  assert.equal(t.cells.find((c) => c.cell === "H5(equity)")!.verdict, "reported");
  const judged = liveTally([day("2027-01-04")], LIVE_RULE.judgeOn);
  assert.equal(judged.cells.find((c) => c.cell === "L5(equity)")!.verdict, "TOO FEW TO TELL");
});

test("bet stance: before and after moves from stored quotes, and lead or follow shares with Wilson intervals", () => {
  const H = 3_600_000;
  const seen = 100 * H;
  const q = [
    { at: seen - 30 * H, bid: 0.3, ask: 0.32, price: null },
    { at: seen - 1 * H, bid: null, ask: null, price: 0.4 },
    { at: seen + 25 * H, bid: 0.5, ask: 0.52, price: null },
  ];
  const m = movesAround(q, seen);
  assert.ok(Math.abs(m.before! - 0.09) < 1e-9);
  assert.ok(Math.abs(m.after! - 0.11) < 1e-9);
  assert.equal(m.entryAgeHours, 1);
  assert.deepEqual(movesAround([], seen), { before: null, after: null, entryAgeHours: null });
  const lf = leadOrFollow([
    { venue: "kalshi", event: "e1", stance: "yes", before: 0.05, after: -0.01, entryAgeHours: 1 },
    { venue: "kalshi", event: "e1", stance: "no", before: -0.02, after: 0, entryAgeHours: 2 },
    { venue: "polymarket", event: "e2", stance: "neutral", before: 0.01, after: 0.02, entryAgeHours: 3 },
    { venue: "polymarket", event: "e3", stance: "yes", before: null, after: 0.02, entryAgeHours: null },
  ]);
  assert.equal(lf.pooled.n, 2);
  assert.equal(lf.pooled.follows?.share, 1);
  assert.equal(lf.pooled.leads?.share, 0);
  assert.equal(lf.dropped, 1);
  assert.equal(lf.neutral.n, 1);
  const w = wilson(5, 10)!;
  assert.ok(w.lo < 0.5 && w.hi > 0.5);
  assert.equal(wilson(0, 0), null);
});

test("event score change: score on the session after minus the session before, against a no-event base", () => {
  const days = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-11", "2027-01-12"].map((d, i) => ({ day: d, scores: new Map<string, number | null>([["AAA", [10, 12, 40, 41, 43, 44, 46][i]], ["BBB", [0, 1, 2, 3, 4, 5, 6][i]]]) }));
  const r = eventScoreChange(days, [{ ticker: "AAA", kind: "earnings", session: "2027-01-05", stance: 1 }, { ticker: "AAA", kind: "earnings", session: "2027-01-04", stance: 1 }]);
  const c = r.cells.find((x) => x.kind === "earnings")!;
  assert.equal(c.events, 1);
  assert.equal(c.dropped, 1);
  assert.equal(c.meanAbsChange, 30);
  assert.equal(r.sessions, 7);
  // The base is the same ticker's pairs with no event of its own nearby: AAA centred on sessions 3, 4 and 5.
  assert.equal(r.base.pairs, 3);
  assert.equal(r.base.meanAbsChange, 3);
});

test("live record: grading takes 5-session excess returns (SPY for stocks, BTC-USD for coins, futures raw), and the job writes nothing before the first day", async () => {
  const { gradeLive, writeLive, liveWriteBy } = await import("./live.server.ts");
  const rec: LiveDay = { day: "2027-01-04", writtenAt: "", version: 1, rows: [["AAA", "equity", 40, 5, 2, "shown", "e"], ["ETH-USD", "crypto", -30, 5, 2, "shown", "c"], ["GC=F", "commodity", 25, 5, 2, "no-tone", "f"], ["ZZZ", "equity", 40, 5, 2, "shown", "e"]] };
  const c = (a: number, b: number) => new Map([["2027-01-04", a], ["2027-01-11", b]]);
  const closes = new Map([["AAA", c(100, 110)], ["SPY", c(100, 105)], ["ETH-USD", c(10, 9)], ["BTC-USD", c(10, 10)], ["GC=F", c(100, 102)]]);
  const out = gradeLive(rec, closes, "x");
  assert.ok(Math.abs(out.r5.AAA - 0.05) < 1e-9);
  assert.ok(Math.abs(out.r5["ETH-USD"] + 0.1) < 1e-9);
  assert.ok(Math.abs(out.r5["GC=F"] - 0.02) < 1e-9);
  assert.deepEqual(out.dropped, ["ZZZ"]);
  assert.equal(liveWriteBy("2027-01-04"), Date.parse("2027-01-05T13:30:00Z"));
  let asked = 0;
  const sql = (() => {
    asked++;
    return Promise.resolve([]);
  }) as unknown as Parameters<typeof writeLive>[0];
  assert.match(await writeLive(sql, Date.parse("2026-12-23T22:00:00Z")), /records start with the 2026-12-28 session/);
  assert.equal(asked, 0);
});
