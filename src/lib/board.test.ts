// Today's board, the alert events and the forward scoreboard: the pure parts (src/lib/board.ts).
//
//   node --experimental-strip-types --test src/lib/board.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SIGNALS,
  barOf,
  boardEvents,
  daysLeft,
  deadlineOf,
  dropReason,
  emptyForward,
  forwardWord,
  isForwardEntry,
  ledgerForwardWord,
  mergeEvents,
  moveEvents,
  passedOn,
  qualify,
  scoreRows,
  sentimentEvents,
  toNotify,
  topFifth,
  watchedFirst,
  type ForwardRecord,
  type SignalDef,
  type VerdictRead,
} from "./board.ts";
import { verdictFor, type RegisterEntry } from "./test-ledger.ts";
import { digestText, mailEnv, toMail } from "./alerts-notify.server.ts";
// The history script's own ranking, loaded by URL so the type check does not take in a plain script.
const { midrankPercentiles } = (await import(String(new URL("../../scripts/options-lean-lib.mjs", import.meta.url)))) as { midrankPercentiles: (xs: number[]) => number[] };

const root = new URL("../../", import.meta.url).pathname;
const register = (JSON.parse(readFileSync(`${root}research/register.json`, "utf8")) as { entries: RegisterEntry[] }).entries;

const def = (over: Partial<SignalDef> = {}): SignalDef => ({ id: "sig", name: "A signal", lists: "stocks", registerId: "R-hist", part: "part A", source: "rule-sweep", forwardRegisterId: "R-fwd", forwardDecides: true, forwardNote: "", ...over });
const v = (registerId: string, verdict: VerdictRead["verdict"], passed: string[] = []): VerdictRead => ({ registerId, verdict, said: null, parts: passed.length ? { passed, not: [] } : null });
const fwd = (status: ForwardRecord["status"]): ForwardRecord => ({ ...emptyForward("R-fwd"), status });

test("a signal qualifies only from the ledger's verdict: whole pass, or its own part among the parts that passed", () => {
  assert.equal(passedOn(def(), v("R-hist", "passed")), true);
  assert.equal(passedOn(def(), v("R-hist", "passed in part", ["part A", "part B"])), true);
  assert.equal(passedOn(def(), v("R-hist", "passed in part", ["part B"])), false);
  assert.equal(passedOn(def({ part: null }), v("R-hist", "passed in part", ["part A"])), false);
  for (const w of ["did not pass", "too few to tell", "void", "withdrawn", "running", "not yet run", "see results file", "descriptive record"] as const) assert.equal(passedOn(def(), v("R-hist", w, ["part A"])), false, w);
  assert.equal(passedOn(def(), null), false);
});

test("a passing signal is dropped when its forward record fails or is voided, its forward verdict fails, or a register entry finds a fault", () => {
  const verdicts = { "R-hist": v("R-hist", "passed"), "R-fwd": v("R-fwd", "running") };
  const one = (f: ForwardRecord | null, extra: Record<string, VerdictRead> = {}, reg: RegisterEntry[] = [], d = def()) => qualify([d], { ...verdicts, ...extra }, { sig: f }, reg);
  assert.equal(one(fwd("running")).on.length, 1);
  assert.equal(one(fwd("passed")).on.length, 1);
  assert.match(one(fwd("failed")).dropped[0].why, /failed/);
  assert.match(one(fwd("void")).dropped[0].why, /voided/);
  assert.match(one(null, { "R-fwd": v("R-fwd", "did not pass") }).dropped[0].why, /R-fwd/);
  assert.match(one(null, { "R-fwd": v("R-fwd", "void") }).dropped[0].why, /void/);
  assert.match(one(null, {}, [{ id: "R-later", faultFound: "The measure in R-hist double-counted rows; withdrawn." }]).dropped[0].why, /R-later/);
  // A forward record that does not judge this signal alone cannot drop it; a registered fault still does.
  const loose = def({ forwardDecides: false });
  assert.equal(one(fwd("failed"), { "R-fwd": v("R-fwd", "did not pass") }, [], loose).on.length, 1);
  assert.equal(one(null, {}, [{ id: "R-later", faultFound: "R-fwd's tally was wrong." }], loose).dropped.length, 1);
  // Not passed at all: neither on nor dropped.
  const none = qualify([def()], { "R-hist": v("R-hist", "did not pass") }, {}, []);
  assert.deepEqual([none.on.length, none.dropped.length, none.notPassed.length], [0, 0, 1]);
  assert.equal(dropReason(def(), null, null, []), null);
});

test("every board signal's part is a label the ledger really gives its test, and none is faulted in the register", async () => {
  for (const d of SIGNALS) {
    assert.ok(register.some((e) => e.id === d.registerId), `${d.registerId} is in the register`);
    if (d.forwardRegisterId) assert.ok(register.some((e) => e.id === d.forwardRegisterId), `${d.forwardRegisterId} is in the register`);
    const out = await verdictFor(d.registerId, register);
    assert.notEqual(out.verdict, "see results file", `${d.id}: the ledger reads its results file`);
    if (d.part != null && out.verdict === "passed in part") {
      const labels = [...(out.parts?.passed ?? []), ...(out.parts?.not ?? []).flatMap((n) => n.items)];
      assert.ok(labels.includes(d.part), `${d.id}: "${d.part}" is one of ${JSON.stringify(labels)}`);
    }
    assert.equal(dropReason(d, null, null, register), null, `${d.id} has no registered fault`);
  }
});

test("the top fifth ranks exactly as the options-lean history script does, ties at their average rank", () => {
  const listed = Array.from({ length: 40 }, (_, i) => `S${i}`).concat(["BRK-B"]);
  const v: Record<string, [number, number]> = {};
  listed.forEach((s, i) => (v[s.replace(/-/g, "")] = [(i % 7) * 30 + 10, 200 - (i % 7) * 20]));
  v.S3 = [50, 20]; // under 100 contracts: not ranked
  const { ranked, rows } = topFifth(v, listed);
  const kept = listed.filter((s) => s !== "S3");
  assert.equal(ranked, kept.length);
  const shares = kept.map((s) => { const [c, p] = v[s.replace(/-/g, "")]; return c / (c + p); });
  const pct: number[] = midrankPercentiles(shares);
  const want = kept.filter((_, i) => pct[i] >= 0.8).sort();
  assert.deepEqual(rows.map((r) => r.symbol).sort(), want);
  assert.ok(rows.every((r, i) => i === 0 || rows[i - 1].share >= r.share), "highest share first");
  assert.ok(rows.some((r) => r.symbol === "BRK-B") === want.includes("BRK-B"), "a class share is matched without its dash");
  assert.deepEqual(topFifth(null, listed), { ranked: 0, rows: [] });
});

test("alert events: board names, day moves of 10% or more, and options-and-media flips, each once", () => {
  const b = boardEvents("2026-12-08", [{ signalId: "s1", signalName: "Signal one", items: [{ symbol: "aaa", watchable: true }, { symbol: "KX-1", watchable: false }] }]);
  assert.deepEqual(b.map((e) => [e.id, e.symbol, e.kind]), [["2026-12-08|board|s1|AAA", "AAA", "board"]]);
  const m = moveEvents("2026-12-08", [{ symbol: "UP", ret1: 0.1 }, { symbol: "DOWN", ret1: -0.125 }, { symbol: "MEH", ret1: 0.099 }, { symbol: "BAD", ret1: Number.NaN }]);
  assert.deepEqual(m.map((e) => e.symbol), ["UP", "DOWN"]);
  assert.match(m[1].title, /fell -12\.5%/);
  const s = sentimentEvents({ day: "2026-12-08", bullish: ["X", "Y"], bearish: ["Z"] }, { day: "2026-12-07", bullish: ["Z"], bearish: ["X"] });
  assert.deepEqual(s.map((e) => [e.symbol, /bullish/.test(e.title)]), [["X", true], ["Z", false]]);
  assert.ok(s.every((e) => /Untested/.test(e.body)), "the agreement label is labelled untested");
  assert.deepEqual(sentimentEvents({ day: "2026-12-08", bullish: ["X"], bearish: [] }, { day: "2026-12-08", bullish: [], bearish: ["X"] }), [], "the same day is no flip");
  assert.deepEqual(sentimentEvents(null, null), []);
  const all = mergeEvents([b, b, m, s], 3);
  assert.equal(all.length, 3);
  assert.equal(new Set(all.map((e) => e.id)).size, 3);
  const ordered = watchedFirst([...b, ...m, ...s], ["z", "down"]);
  assert.deepEqual(ordered.slice(0, 2).map((e) => e.symbol), ["DOWN", "Z"]);
  assert.deepEqual(toNotify([...b, ...m], ["AAA", "UP"], new Set(["2026-12-08|move|UP"])).map((e) => e.symbol), ["AAA"]);
});

test("forward words: decisions map to passed, failed, void or too few; anything else is still running", () => {
  for (const w of ["collecting", "filling in", "", null, "waiting", "not yet decided"]) assert.equal(forwardWord(w), "running", String(w));
  for (const w of ["PASS", "HOLDS FORWARD", "passed", "USABLE", "PASSES"]) assert.equal(forwardWord(w), "passed", w);
  for (const w of ["NO EDGE", "did not pass", "FAILS", "NOT BETTER", "NOTHING FOUND", "LOSES"]) assert.equal(forwardWord(w), "failed", w);
  for (const w of ["VOID", "withdrawn"]) assert.equal(forwardWord(w), "void", w);
  for (const w of ["TOO FEW", "too few to tell"]) assert.equal(forwardWord(w), "too few to tell", w);
  assert.equal(ledgerForwardWord("running"), "running");
  assert.equal(ledgerForwardWord("not yet run"), "not started");
  assert.equal(ledgerForwardWord("did not pass"), "failed");
  assert.equal(ledgerForwardWord("withdrawn"), "void");
});

test("scoreboard rows: one per forward test, counts from its store or a dash, bar and deadline from its pass rule", () => {
  const entries: RegisterEntry[] = [
    { id: "2026-12-01-a-forward", registered: "2026-12-01", claim: "The first claim. More words.", passRule: "Judged once at 300 settled fills in 40 markets, or on 2027-06-30." },
    { id: "2026-12-02-history", registered: "2026-12-02", claim: "A history test.", passRule: "PASS at t >= 2." },
    { id: "2026-12-03-tape", registered: "2026-12-03", claim: "A tape record.", passRule: "Judged once there are 2,000 intervals over 30 pairs, or on 2027-06-30 (then too few)." },
    { id: "2026-12-04-hist-with-record", registered: "2026-12-04", claim: "History with a forward record.", passRule: "An arm passes only if ... 2.3 standard errors." },
  ];
  const verdicts = { "2026-12-01-a-forward": { verdict: "running" as const, name: "A forward" }, "2026-12-02-history": { verdict: "passed" as const }, "2026-12-03-tape": { verdict: "running" as const }, "2026-12-04-hist-with-record": { verdict: "passed in part" as const } };
  const counts = { "2026-12-01-a-forward": { firings: 12, graded: 5, unit: "fills", hitRate: 0.6, baseRate: 0.5, status: "failed" as const }, "2026-12-03-tape": { status: "running" as const } };
  const rows = scoreRows(entries, verdicts, counts, "2026-12-05", ["2026-12-04-hist-with-record"]);
  assert.deepEqual(rows.map((r) => r.registerId), ["2026-12-01-a-forward", "2026-12-03-tape", "2026-12-04-hist-with-record"]);
  const [a, tape, extra] = rows;
  assert.deepEqual([a.name, a.firings, a.graded, a.hitRate, a.baseRate, a.status], ["A forward", 12, 5, 0.6, 0.5, "failed"], "a decision in the store beats 'running' from the ledger");
  assert.equal(a.bar, "300 settled fills");
  assert.equal(a.deadline, "2027-06-30");
  assert.equal(a.daysLeft, daysLeft("2026-12-05", "2027-06-30"));
  assert.deepEqual([tape.firings, tape.graded, tape.hitRate, tape.status, tape.bar], [null, null, null, "running", "2,000 intervals"], "no counts: dashes, not guesses");
  assert.equal(tape.name, "A tape record.");
  assert.equal(extra.status, "running", "a history test with a forward record is running forward");
  assert.equal(daysLeft("2026-12-05", "2026-12-04"), -1);
  assert.equal(daysLeft("2026-12-05", null), null);
});

test("bar and deadline read from the real register's forward entries", () => {
  const byId = new Map(register.map((e) => [e.id, e]));
  assert.equal(barOf(byId.get("2026-12-06-paper-market-making")!), "300 settled fills");
  assert.equal(deadlineOf(byId.get("2026-12-06-paper-market-making")!), "2027-06-30");
  assert.equal(barOf(byId.get("2026-12-02-outside-forward")!), "100 settled blocks");
  assert.equal(barOf(byId.get("2026-12-05-breakout-rules-forward")!), "200 graded flagged rows");
  assert.equal(deadlineOf(byId.get("2026-12-05-breakout-rules-forward")!), "2028-01-31");
  assert.ok(isForwardEntry("2026-12-02-weather-forward-nbm", "see results file"));
  assert.ok(!isForwardEntry("2026-12-02-rule-sweep", "passed"));
});

test("alert mail is off unless every key is set, and mails each watched event once", () => {
  assert.equal(mailEnv({}), null);
  assert.equal(mailEnv({ RESEND_API_KEY: "k", ALERT_EMAIL: "a@b", ALERT_FROM: "c@d" }), null, "no symbols, no mail");
  assert.deepEqual(mailEnv({ RESEND_API_KEY: "k", ALERT_EMAIL: "a@b", ALERT_FROM: "c@d", ALERT_SYMBOLS: "aapl, btc-usd" })?.symbols, ["AAPL", "BTC-USD"]);
  const ev = moveEvents("2026-12-08", [{ symbol: "AAPL", ret1: 0.2 }, { symbol: "MSFT", ret1: 0.2 }]);
  assert.deepEqual(toMail(ev, ["AAPL"], new Set()).map((e) => e.symbol), ["AAPL"]);
  assert.deepEqual(toMail(ev, ["AAPL"], new Set([ev[0].id])), []);
  assert.match(digestText(ev), /not a promise/);
});
