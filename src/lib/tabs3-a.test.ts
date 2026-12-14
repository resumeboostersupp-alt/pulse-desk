// tabs3 stage A (owner 2026-12-14: "all the data looks incomplete in the new tabs"; "lets audit and debug our data and
// make sure everything is being displayed correctly"): gaps and false alarms found by the completeness walk of the
// deployed site (research/tabs3-completeness.md), each with its fix.
//
//   node --experimental-strip-types --test src/lib/tabs3-a.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { recordLines, scorecardHeadline, stateOf, type KindRow } from "./call-scorecard.ts";
import { RECORD_ONLY_KINDS } from "./health-daily.ts";

const NOW = Date.parse("2026-12-14T03:00:00Z");
const DAY = 86400_000;
const ago = (d: number) => new Date(NOW - d * DAY).toISOString();
const row = (o: Partial<KindRow>): KindRow => ({ kind: "k", written: 10, closed: 5, scored: 5, hits: 3, waiting: 5, overdue: 0, oldestOverdue: null, nextDue: ago(-3), lastWritten: ago(1), lastGraded: ago(1), ...o });

test("A1: the props book's 'could not pair' tallies and the props gate's 'done' markers are records kept, never graded: not 'not grading'", () => {
  // Walk of 17bf9c3: Record showed "props-book-tally ... not grading, 3,177 written, 1,983 past due" and "props-gate-event
  // ... 100 past due": both kinds are bookkeeping rows nothing grades (props-book-line.server.ts, props-gate.server.ts).
  assert.ok(RECORD_ONLY_KINDS.has("props-book-tally"));
  assert.ok(RECORD_ONLY_KINDS.has("props-gate-event"));
  const tally = row({ kind: "props-book-tally", written: 3177, closed: 0, scored: 0, hits: 0, waiting: 3177, overdue: 1983, oldestOverdue: ago(20), lastGraded: null });
  const gate = row({ kind: "props-gate-event", written: 114, closed: 0, scored: 0, hits: 0, waiting: 114, overdue: 100, oldestOverdue: ago(9), lastGraded: null });
  assert.equal(stateOf(tally, NOW), "record");
  assert.equal(stateOf(gate, NOW), "record");
  const lines = recordLines([tally, gate, row({ kind: "a" })], [], [], 40, NOW);
  assert.deepEqual(lines.map((l) => [l.kind, l.state]), [["a", "grading"], ["props-book-tally", "record"], ["props-gate-event", "record"]]);
  assert.equal(lines[1].stateWords, "kept as a record, not graded by design");
  assert.equal(lines[1].why, null);
  assert.equal(scorecardHeadline(lines), "3 records are kept. 1 are grading, 0 have nothing due yet, 0 are not grading, and 2 are bookkeeping records that are not graded by design.");
  // A real record with the same counts is still "not grading".
  assert.equal(stateOf({ ...tally, kind: "props-book" }, NOW), "not grading");
});

test("A2: the Explosive rows of the squeeze watch take their short-sale share from the stored FINRA files (44 of 49 showed a dash)", async () => {
  const { shortFiveFromStore } = await import("./squeeze-v2.ts");
  const store = {
    at: "2026-12-12T00:00:00Z",
    days: [
      { day: "2026-12-05", v: { SARO: [100, 1000] as [number, number] } },
      { day: "2026-12-11", v: { SARO: [300, 1000] as [number, number], GRPN: [50, 500] as [number, number] } },
      { day: "2026-12-10", v: { SARO: [200, 1000] as [number, number] } },
      { day: "2026-12-09", v: null },
      { day: "2026-12-08", v: { SARO: [100, 1000] as [number, number] } },
      { day: "2026-12-04", v: { SARO: [900, 1000] as [number, number] } },
      { day: "2026-12-03", v: { SARO: [900, 1000] as [number, number] } },
    ],
  };
  // The newest five files that hold data: 12-11, 12-10, 12-08, 12-05, 12-04 (12-09 had no file).
  const s = shortFiveFromStore("saro", store)!;
  assert.deepEqual(s, { share: 1600 / 5000, from: "2026-12-04", to: "2026-12-11" });
  assert.deepEqual(shortFiveFromStore("GRPN", store), { share: 0.1, from: "2026-12-11", to: "2026-12-11" });
  assert.equal(shortFiveFromStore("ZZZ", store), null);
  assert.equal(shortFiveFromStore("SARO", null), null);
});

test("A3: a currency named with Yahoo's '=X' (EURUSD=X, the address /s/EURUSD=X makes) reads its history once suffixed, not 'EURUSD=X=X' (Upstream 404)", async () => {
  const { yahooFxSymbol, askedMarket } = await import("./market-address.ts");
  const added = new Map([["CNH", "CNH=X"], ["XAUUSD", "XAUUSD=X"]]);
  assert.equal(yahooFxSymbol("EURUSD", added), "EURUSD=X");
  assert.equal(yahooFxSymbol("EURUSD=X", added), "EURUSD=X");
  assert.equal(yahooFxSymbol("eurusd=x", added), "EURUSD=X");
  assert.equal(yahooFxSymbol("CNH", added), "CNH=X");
  assert.equal(yahooFxSymbol("CNH=X", added), "CNH=X");
  // The address the live check opens for a currency names it this way, and its kind is fx.
  const m = askedMarket("?tab=markets&s=EURUSD%3DX&k=fx")!;
  assert.equal(yahooFxSymbol(m.id, added), "EURUSD=X");
});

test("A4: plain words where a cell is empty for a known reason (an open trade, a coin not on a venue, no event in the window)", async () => {
  const { tradeResultWord, notOnVenue, noEventWithin, DASH } = await import("./gap-words.ts");
  const { isMissingCell } = await import("../../scripts/smoke-lib.mjs");
  assert.equal(tradeResultWord("open"), "when it ends");
  assert.equal(tradeResultWord("none"), "no close stored");
  assert.equal(tradeResultWord("graded"), DASH);
  assert.equal(notOnVenue("Coinbase"), "not on Coinbase");
  assert.equal(noEventWithin(30), "none in 30 days");
  // The live check's completeness measure reads each of these as a value given, the dash as none.
  for (const w of [tradeResultWord("open"), tradeResultWord(null), notOnVenue("Coinbase"), noEventWithin(30)]) assert.ok(!isMissingCell(w), w);
  assert.ok(isMissingCell(DASH));
});
