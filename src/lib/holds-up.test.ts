// "What holds up" and the retirement rule (src/lib/holds-up.ts; nextlevel bets 1 and 12, proof builder 2026-12-14).
//
//   node --experimental-strip-types --test src/lib/holds-up.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BELOW, DIRECTION_WORDS, HOLDS_UP, keptRecord, NO_CORRECTION, correctionWord, directionLine, holdsUpView, resultWords, retiredSignals, stripLines, type HoldsUpInputs, type LedgerRead } from "./holds-up.ts";
import { LEDGER, verdictFor, verdictState } from "./test-ledger.ts";
import { CATALOGUE } from "./leaderboard.ts";
import { m6RegisterFdr } from "./m6-register-fdr-results.ts";
import { edgeLedger } from "./edge-ledger-results.ts";
import { SIGNALS_REGISTRY } from "./signals/registry.ts";

const register = (JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string }> }).entries;

const base = (over: Partial<HoldsUpInputs> = {}): HoldsUpInputs => ({ ledger: {}, board: [], kinds: [], fdr: m6RegisterFdr, crowd: null, retired: [], survivorCheck: null, ...over });

test("every claim names a registered, ledger-mapped test; every leaderboard source scores that same test", () => {
  const ids = new Set(register.map((e) => e.id));
  for (const e of HOLDS_UP) {
    assert.ok(ids.has(e.registerId), `${e.id}: ${e.registerId} is in the register`);
    assert.ok(LEDGER[e.registerId], `${e.id}: ${e.registerId} has a test-ledger mapping`);
    if (e.live && "board" in e.live) {
      const row = CATALOGUE.find((c) => c.id === (e.live as { board: string }).board);
      assert.ok(row, `${e.id}: leaderboard row exists`);
      assert.equal(row!.history, e.registerId, `${e.id}: the leaderboard row's history test is the claim's test`);
    }
  }
  assert.equal(new Set(HOLDS_UP.map((e) => e.id)).size, HOLDS_UP.length);
});

test("no claim or caveat is a direction or return claim, and no caveat types a statistic", () => {
  for (const e of HOLDS_UP) {
    assert.doesNotMatch(e.claim, DIRECTION_WORDS, e.id);
    if (e.caveat) {
      assert.doesNotMatch(e.caveat, DIRECTION_WORDS, e.id);
      assert.doesNotMatch(e.caveat, /\d+(\.\d+)?\s*%|\d\.\d/, `${e.id}: figures come from stored results only`);
    }
  }
});

test("today: every listed claim's test reads passed or passed in part in the ledger (nothing silently dropped)", async () => {
  for (const e of HOLDS_UP) {
    const v = await verdictFor(e.registerId, register as never);
    assert.ok(v.verdict === "passed" || v.verdict === "passed in part", `${e.registerId} reads ${v.verdict}`);
  }
});

test("the rule: passed + live record = holds up; passed without a live record is apart; a failed test drops out; below baseline is said", () => {
  const ledger: Record<string, LedgerRead> = Object.fromEntries(HOLDS_UP.map((e) => [e.registerId, { verdict: "passed", said: "Held 79 in 100. Its results file gives no one-sided p, so the whole-register false-discovery correction cannot confirm it." }]));
  ledger["2026-12-02-devig-method"] = { verdict: "did not pass", said: null };
  const board = CATALOGUE.map((c) => ({ id: c.id, forward: c.forward, forwardN: c.id === "conformal-stock" ? 1200 : c.id === "explosive4" ? 500 : 0, skill: c.id === "conformal-stock" ? "held 78 in 100 of a said 80" : null, status: c.id === "conformal-stock" ? "holding" : c.id === "explosive4" ? "below its baseline" : c.forward ? "too few to tell" : "no live record", kinds: c.kinds, kept: keptRecord(c) }));
  const kinds = [{ kind: "m5-stock-ranges-day", scored: 10, closed: 1200, waiting: 5, lastGraded: "2026-12-13T21:00:00Z", stateWords: "grading" }];
  const v = holdsUpView(base({ ledger, board, kinds }));
  const cs = v.size.find((l) => l.id === "conformal-stock")!;
  assert.equal(cs.record.state, "holding");
  assert.match(cs.record.text, /1,200 graded, held 78 in 100 of a said 80, last graded 2026-12-13: holding so far\./);
  assert.equal(cs.result, "Held 79 in 100.", "the correction sentence is not repeated in the result");
  assert.equal(cs.correction, NO_CORRECTION);
  const ex = v.size.find((l) => l.id === "explosive4")!;
  assert.equal(ex.record.state, "below");
  assert.ok(ex.record.text.includes(BELOW));
  assert.ok(v.dropped.some((d) => d.id === "devig" && d.verdict === "did not pass"));
  assert.ok(![...v.size, ...v.price, ...v.noLive].some((l) => l.id === "devig"));
  // catalyst-size: its leaderboard row keeps no forward rows; earnings-week ranges and the squeeze: no live source.
  for (const id of ["catalyst-size", "earnings-week-ranges", "bb-squeeze-size"]) assert.ok(v.noLive.some((l) => l.id === id), id);
  assert.ok(v.price.some((l) => l.id === "weather-correction"));
  assert.ok(v.notes.length === 0);
});

test("an unread scorecard says so and keeps the backtest results", () => {
  const ledger = Object.fromEntries(HOLDS_UP.map((e) => [e.registerId, { verdict: "passed in part", said: "x." }]));
  const v = holdsUpView(base({ ledger, board: null, kinds: null }));
  assert.ok(v.size.length > 0 && v.size.every((l) => l.record.state === "unread" || !l.live));
  assert.match(v.notes[0], /could not be read just now/);
});

test("the correction word: the file's word, or 'correction not yet computed' where it has no readable p", () => {
  const survivor = m6RegisterFdr.perEntry.find((e) => e.word === "survives the whole-register correction")!;
  assert.equal(correctionWord(m6RegisterFdr, survivor.registerId), "survives the whole-register correction");
  const noP = m6RegisterFdr.perEntry.find((e) => e.word === "no readable p")!;
  assert.equal(correctionWord(m6RegisterFdr, noP.registerId), NO_CORRECTION);
  assert.equal(correctionWord(m6RegisterFdr, "not-an-id"), NO_CORRECTION);
});

test("resultWords keeps the ledger's words, drops the appended correction sentence and cuts at a sentence end", () => {
  assert.equal(resultWords(null), "Its results file says no more than the verdict.");
  const long = `${"A sentence of figures. ".repeat(40)}Its results file gives no one-sided p, so ...`;
  const r = resultWords(long, 100);
  assert.ok(r.length <= 101 && r.endsWith("."));
  assert.doesNotMatch(r, /one-sided p/);
});

test("the direction line is counted from the stored correction file and names the survivor as a bigger-swings result", () => {
  const line = directionLine(m6RegisterFdr, { registerId: "2026-12-14-m7-cheap-arms-vol-matched", read: { verdict: "passed in part", said: null, parts: { passed: ["B rises"], not: [{ verdict: "did not pass", items: ["B return"] }] } } });
  assert.match(line, new RegExp(`Of ${m6RegisterFdr.judged} registered tests judged, ${m6RegisterFdr.passes} passed at least in part`));
  assert.match(line, new RegExp(`${m6RegisterFdr.bhSurvivors.length} survives?`));
  assert.match(line, /bigger-swings result, not a direction call/);
  assert.match(line, /passed: B rises; did not pass: B return/);
});

test("kpm180: a second survivor is named by itself, and is neither called a bigger-swings result nor denied", () => {
  const swings = m6RegisterFdr.bhSurvivors.find((s) => s.registerId === "2026-12-02-cheap-stock-jump")!, other = { ...swings, registerId: "made-up-money-test", label: "x" };
  const both = directionLine({ ...m6RegisterFdr, bhSurvivors: [swings, other] }, null), alone = directionLine({ ...m6RegisterFdr, bhSurvivors: [other] }, null);
  assert.match(both, /2 survive the whole-register correction .* One of them \(2026-12-02-cheap-stock-jump, .*made-up-money-test: what it showed stands on its own test\./);
  for (const l of [both, alone]) assert.doesNotMatch(l, /Nothing holds up|on this site is shown/);
  assert.doesNotMatch(alone, /bigger-swings/);
});

test("Today's strip: at most three lines; only the last speaks of direction, and only to say nothing holds up", () => {
  const ledger = Object.fromEntries(HOLDS_UP.map((e) => [e.registerId, { verdict: "passed", said: "x." }]));
  const lines = stripLines(holdsUpView(base({ ledger, retired: [{ id: "a", name: "A", testId: "t", why: "w", tabs: [], from: "registered test" }] })));
  assert.equal(lines.length, 3);
  assert.doesNotMatch(lines[0], DIRECTION_WORDS);
  assert.doesNotMatch(lines[1], DIRECTION_WORDS);
  assert.match(lines[2], /^Direction: nothing holds up; 1 signal that failed its test is retired from leans\.$/);
});

test("retirement: exactly the registry signals whose verdict is 'no edge', each with a test link; no holds-up claim is retired", async () => {
  const states = new Map<string, { state: ReturnType<typeof verdictState>; word: string }>();
  for (const s of SIGNALS_REGISTRY) {
    const v = await verdictFor(s.registerIds[0], register as never).catch(() => null);
    if (v) states.set(s.registerIds[0], { state: verdictState(v.verdict), word: v.verdict });
  }
  const retired = retiredSignals(edgeLedger, (id) => states.get(id) ?? null);
  assert.ok(retired.length > 0, "some signals failed their tests");
  const ids = new Set(register.map((e) => e.id));
  for (const r of retired) {
    assert.ok(ids.has(r.testId), `${r.id}: test link ${r.testId} is registered`);
    assert.ok(r.why.length > 0);
  }
  const holds = new Set(HOLDS_UP.map((e) => e.registerId));
  assert.deepEqual(retired.filter((r) => holds.has(r.testId)).map((r) => r.id), []);
  // An untested signal is never retired.
  const untested = retiredSignals({ rows: [] }, () => ({ state: "open", word: "not yet run" }));
  assert.equal(untested.length, 0);
  const failed = retiredSignals({ rows: [] }, () => ({ state: "fail", word: "did not pass" }));
  assert.equal(failed.length, SIGNALS_REGISTRY.length);
});

test("the retirement rule and the strip's fold agree on every verdict", async () => {
  const { foldedAsContext } = await import("./signals/registry.ts");
  const { EDGE_VERDICTS } = await import("./edge-ledger.ts");
  const { isRetired } = await import("./holds-up.ts");
  for (const v of EDGE_VERDICTS) assert.equal(isRetired(v), foldedAsContext(v), v);
});
