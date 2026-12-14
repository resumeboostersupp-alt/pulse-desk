// Small-company deals, the registered forward test's pure rules (smalldeals-4; register 2026-12-14-smalldeals-forward).
// SYNTHETIC rows only (made-up symbols and prices). Written before any entry exists.
//   node --experimental-strip-types --test src/lib/smalldeals/forward.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  FORWARD_FROM, FORWARD_ID, HORIZONS, N_FLOOR, adjustedCloses, armOf, costFor, entrySession, gradeAt, planEntries, progressOf, publicMs, readyToJudge,
  sessionsAfter, summarise, verdictOf, type Close, type DealForEntry, type Entry, type GradedRow, type HorizonResult,
} from "./forward.ts";
import { effectiveEntries } from "./forward.server.ts";
import { companyEmptyWhy, emptyListWhy, type DealsStatus } from "./deals-view.ts";

const ADVICE = /\b(buy|sell|should|best deal|recommend)\b/i;

test("the register entry exists, names this test's rules, and was written before the first entry day", () => {
  const reg = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, string>> };
  const e = reg.entries.find((x) => x.id === FORWARD_ID);
  assert.ok(e, "registered");
  assert.ok(Date.parse(e.registeredAt) < Date.parse(FORWARD_FROM), "written before deals can enter");
  for (const words of ["20, 60 and 120", "Benjamini-Hochberg at q = 0.10", "N_S >= 60", "2027-12-31", "2% round trip", "+300% or more or -80% or less"]) assert.ok(JSON.stringify(e).includes(words), `the entry says ${words}`);
  assert.deepEqual([...HORIZONS], [20, 60, 120]);
  assert.equal(N_FLOOR, 60);
});

test("cost by the entry session's dollar volume; unknown counts as thin", () => {
  assert.equal(costFor(null), 0.02);
  assert.equal(costFor(249_999), 0.02);
  assert.equal(costFor(250_000), 0.01);
  assert.equal(costFor(1_000_000), 0.01);
  assert.equal(costFor(1_000_001), 0.005);
});

test("entry session: the first close strictly after the deal was public", () => {
  // Tuesday 2026-12-15, 15:00 New York (20:00Z): that day's close.
  assert.equal(entrySession(Date.parse("2026-12-15T20:00:00Z")), "2026-12-15");
  // 16:30 New York: the next session.
  assert.equal(entrySession(Date.parse("2026-12-15T21:30:00Z")), "2026-12-16");
  // Friday 2026-12-18 after the close: Monday 2026-12-21.
  assert.equal(entrySession(Date.parse("2026-12-18T22:00:00Z")), "2026-12-21");
  // Christmas Eve after the half-day close, Christmas closed: 2026-12-28 (Saturday 26, Sunday 27).
  assert.equal(entrySession(Date.parse("2026-12-24T19:00:00Z")), "2026-12-28");
  // No acceptance time: 23:59 New York on the filed day, so the next session.
  assert.equal(entrySession(publicMs(null, "2026-12-15")), "2026-12-16");
  assert.equal(sessionsAfter("2026-12-15", 1), "2026-12-16");
});

const deal = (over: Partial<DealForEntry>): DealForEntry => ({ accession: "0000000001-26-000001", symbol: "ACME", filed: "2026-12-15", acceptedAt: "2026-12-15T20:00:00Z", cls: "strategic", confidence: "firm", priorClose: 1.2, benchmark: "IWM", rules: "smalldeals-rules-1", ...over });

test("arms: a firm strategic reading counts only once firm is earned on hand labels; financing at any confidence", () => {
  assert.equal(armOf("strategic", "firm", () => true), "S");
  assert.equal(armOf("strategic", "firm", () => false), "S-possible");
  assert.equal(armOf("strategic", "possible", () => true), "S-possible");
  assert.equal(armOf("financing", "possible", () => false), "F");
  assert.equal(armOf("commercial", "firm", () => true), null);
});

test("entries: before the start, outside the band, not a test class, both arms on one session, repeats", () => {
  const firm = () => true;
  const p = planEntries([
    deal({ accession: "a-early", acceptedAt: "2026-12-14T15:00:00Z", filed: "2026-12-14" }),
    deal({ accession: "a-band", symbol: "BIGC", priorClose: 7.5 }),
    deal({ accession: "a-comm", symbol: "COMM", cls: "commercial" }),
    deal({ accession: "a-s", symbol: "MIXD" }),
    deal({ accession: "a-f", symbol: "MIXD", cls: "financing", confidence: "possible" }),
    deal({ accession: "b-2", symbol: "TWIN" }),
    deal({ accession: "b-1", symbol: "TWIN", confidence: "possible" }),
    deal({ accession: "ok", symbol: "GOOD" }),
  ], firm);
  const st = Object.fromEntries(p.map((x) => [x.accession, x.status]));
  assert.deepEqual(st, { "a-early": "before-start", "a-band": "out-of-band", "a-comm": "not-a-test-class", "a-s": "both-arms-same-session", "a-f": "both-arms-same-session", "b-2": "entered", "b-1": "repeat", ok: "entered" });
  assert.equal(p.find((x) => x.accession === "b-2")!.arm, "S", "a firm reading outranks a possible one on the same session");
});

test("written rows: a deal read late cannot add a second arm to a symbol's session", () => {
  const row = (accession: string, arm: string, symbol = "LATE") => ({ accession, symbol, arm, status: "entered", entry_day: "2026-12-16", entry_close: 1, benchmark: "IWM", bench_close: 200, dollar_volume: null });
  assert.deepEqual(effectiveEntries([row("x1", "S"), row("x2", "F")]), []);
  assert.deepEqual(effectiveEntries([row("x1", "S"), row("x2", "S"), row("y", "F", "OTHER")]).map((e) => e.accession), ["x1", "y"]);
  assert.deepEqual(effectiveEntries([{ ...row("z", "S"), status: "no-close", entry_close: null }]), []);
});

test("splits: a stored 1-for-10 puts later closes on the entry basis; an unexplained 10x jump excludes", () => {
  const closes: Close[] = [{ day: "2026-12-16", close: 0.5 }, { day: "2026-12-17", close: 0.55 }, { day: "2026-12-18", close: 5.4 }];
  const ok = adjustedCloses(closes, [{ day: "2026-12-18", factor: 0.1 }], "2026-12-16");
  assert.equal(ok.badDay, null);
  assert.ok(Math.abs(ok.closes.at(-1)!.close - 0.54) < 1e-12);
  // The same split dated a day later by a second store is the same split, not two.
  const twin = adjustedCloses(closes, [{ day: "2026-12-18", factor: 0.1 }, { day: "2026-12-19", factor: 0.1 }], "2026-12-16");
  assert.ok(Math.abs(twin.closes.at(-1)!.close - 0.54) < 1e-12);
  assert.equal(adjustedCloses(closes, [], "2026-12-16").badDay, "2026-12-18");
  assert.equal(adjustedCloses([{ day: "2026-12-16", close: 1 }, { day: "2026-12-17", close: 0.15 }], [], "2026-12-16").badDay, "2026-12-17", "-85% in a day with no split: left out");
});

/** Closes for every session from `from` for `n` sessions, from a function of the session index. */
function series(from: string, n: number, f: (i: number) => number): Close[] {
  const out: Close[] = [];
  let d = from;
  for (let i = 0; i <= n; i++) {
    out.push({ day: d, close: f(i) });
    d = sessionsAfter(d, 1);
  }
  return out;
}

const E: Entry = { accession: "e1", symbol: "ACME", arm: "S", entryDay: "2026-12-16", entryClose: 1, benchmark: "IWM", benchClose: 200, dollarVolume: 500_000 };

test("grading: pending before the horizon; excess after costs; stale close within 5 sessions; gone names at their last close", () => {
  const h20 = sessionsAfter("2026-12-16", 20);
  const stock = series("2026-12-16", 130, (i) => 1 + i * 0.01);
  const bench = series("2026-12-16", 130, (i) => 200 * (1 + i * 0.001));
  assert.deepEqual(gradeAt(E, 20, stock, bench, [], sessionsAfter("2026-12-16", 19)), { h: 20, state: "pending" });
  const g = gradeAt(E, 20, stock, bench, [], h20) as Extract<HorizonResult, { state: "graded" }>;
  assert.equal(g.state, "graded");
  assert.ok(Math.abs(g.stock - 0.2) < 1e-9 && Math.abs(g.bench - 0.02) < 1e-9 && g.cost === 0.01);
  assert.ok(Math.abs(g.excess - (0.2 - 0.02 - 0.01)) < 1e-9);
  // The horizon's own close missing: the newest of the 5 sessions before stands.
  const holed = stock.filter((c) => c.day !== h20);
  const s = gradeAt(E, 20, holed, bench, [], h20) as Extract<HorizonResult, { state: "graded" }>;
  assert.equal(s.exitDay, sessionsAfter("2026-12-16", 19));
  // Stopped trading after session 10: pending until 10 sessions past h, then graded at the last close.
  const stopped = stock.slice(0, 11);
  assert.equal(gradeAt(E, 20, stopped, bench, [], sessionsAfter(h20, 5)).state, "pending");
  const gone = gradeAt(E, 20, stopped, bench, [], sessionsAfter(h20, 10)) as Extract<HorizonResult, { state: "graded" }>;
  assert.equal(gone.gone, true);
  assert.equal(gone.exitDay, stopped.at(-1)!.day);
  // Last close 7 sessions before h and none after: neither a close at h nor gone; left out.
  const seven = stock.slice(0, 14);
  assert.deepEqual(gradeAt(E, 20, seven, bench, [], sessionsAfter(h20, 10)), { h: 20, state: "excluded", why: "no stock close" });
  // No benchmark close: left out, counted.
  assert.deepEqual(gradeAt({ ...E, benchClose: null }, 20, stock, [], [], h20), { h: 20, state: "excluded", why: "no benchmark close" });
});

const graded = (arm: "S" | "F", excess: number): GradedRow => ({ arm, results: HORIZONS.map((h) => ({ h, state: "graded", stock: excess, bench: 0, cost: 0, excess, exitDay: "2027-06-01", gone: false })) });
const spread = (arm: "S" | "F", n: number, mean: number) => Array.from({ length: n }, (_, i) => graded(arm, mean + ((i % 5) - 2) * 0.05));

test("verdict: Welch t over 2 and BH q 0.10 at every horizon passes; equal arms do not; under the N floor is too few", () => {
  const pass = summarise([...spread("S", 60, 0.05), ...spread("F", 60, -0.05)]);
  assert.ok(pass.every((x) => x.enough && x.pass), JSON.stringify(pass.map((x) => [x.t, x.pBH])));
  assert.equal(readyToJudge(pass, "2027-06-01"), "120-session N reached");
  assert.equal(verdictOf(pass, "2027-06-01", "120-session N reached").verdict, "passed");
  const flat = summarise([...spread("S", 60, 0), ...spread("F", 60, 0)]);
  assert.equal(verdictOf(flat, "2027-06-01", "120-session N reached").verdict, "did not pass");
  const few = summarise([...spread("S", 59, 0.05), ...spread("F", 80, -0.05)]);
  assert.equal(readyToJudge(few, "2027-06-01"), null, "59 strategic at 120 sessions: not yet");
  assert.equal(readyToJudge(few, "2027-12-31"), "deadline");
  assert.equal(verdictOf(few, "2027-12-31", "deadline").verdict, "too few to tell");
  // The wrong sign never passes, however large.
  const wrong = summarise([...spread("S", 60, -0.05), ...spread("F", 60, 0.05)]);
  assert.ok(wrong.every((x) => !x.pass));
});

test("progress shows counts only: no return reaches the page before the verdict", () => {
  const p = progressOf(
    [{ status: "entered", arm: "S", entryDay: "2026-12-16" }, { status: "entered", arm: "F", entryDay: "2026-12-17" }, { status: "no-close", arm: "S", entryDay: "2026-12-18" }, { status: "before-start", arm: "F", entryDay: "2026-12-14" }],
    [graded("S", 0.3), graded("F", -0.1)],
  );
  assert.deepEqual(p.entered, { S: 1, F: 1, "S-possible": 0 });
  assert.deepEqual(p.notEntered, { "no-close": 1 });
  assert.equal(p.firstEntry, "2026-12-16");
  assert.ok(!/0\.3|-0\.1/.test(JSON.stringify(p)), "no excess return in the progress");
});

const STATUS: DealsStatus = { mainOn: true, sampleOn: false, pausedAt: null, pauseLifts: null, firstRunAt: null, lastRunAt: null, lastNote: null, stored: 0, checked: 0, listsRead: 0, band: 1564, oldest: null, since: "2025-12-14", queued: 0 };

test("empty lists keep their heading and say why (tabs3 leftover)", () => {
  assert.match(emptyListWhy("strategic", { ...STATUS, pauseLifts: "2026-12-15T02:31:00Z" }, 0, false), /paused until 2026-12-15 02:31 UTC/);
  assert.match(emptyListWhy("financing", { ...STATUS, mainOn: false }, 0, false), /the deal reader is off/);
  assert.match(emptyListWhy("other", { ...STATUS, checked: 40, oldest: "2026-10-01" }, 0, false), /checked 40 filings back to 2026-10-01/);
  assert.match(emptyListWhy("partnership", { ...STATUS, stored: 12, checked: 30, oldest: "2026-09-01" }, 0, false), /No partnership or new-market agreement among the 12 deals stored so far/);
  assert.match(emptyListWhy("strategic", { ...STATUS, stored: 12 }, 3, true), /matches these filters/);
  for (const t of [emptyListWhy("strategic", STATUS, 0, false), emptyListWhy("strategic", { ...STATUS, stored: 3 }, 0, false)]) assert.ok(!ADVICE.test(t), t);
});

test("company block: a band company with no deal says why; outside the band, nothing", () => {
  const base = { inBand: true, listRead: false, checked: 0, oldest: null, status: { mainOn: true, pauseLifts: null, since: "2025-12-14" } };
  assert.equal(companyEmptyWhy({ ...base, inBand: false }), null);
  assert.match(companyEmptyWhy({ ...base, checked: 7, oldest: "2026-03-02" })!, /checked 7 of its filings back to 2026-03-02 and none was/);
  assert.match(companyEmptyWhy({ ...base, status: { ...base.status, pauseLifts: "2026-12-15T02:31:00Z" } })!, /paused until 2026-12-15 02:31 UTC/);
  assert.match(companyEmptyWhy({ ...base, status: { ...base.status, mainOn: false } })!, /reader is off/);
  assert.match(companyEmptyWhy(base)!, /has not reached this company's filing list/);
  assert.match(companyEmptyWhy({ ...base, listRead: true })!, /working back to 2025-12-14/);
});
