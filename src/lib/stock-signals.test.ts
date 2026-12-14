// charts-d: the site lists' days for one stock, from the rows the lists wrote down. No network, no database.
//
//   node --experimental-strip-types --test src/lib/stock-signals.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { SIGNAL_KINDS, SIGNAL_REGISTER, signalMarks, signalStatus, type SignalRow } from "./stock-signals.ts";
import { PICKS_RULE } from "./picks-engine.ts";
import { swingHistory } from "./swing-results.ts";
import { REGISTER_ID as EXPLODER_ID } from "./exploder-forward.ts";
import { BOARD } from "./explosive-board.ts";

const status = signalStatus({ picksBuy: "NO EDGE", picksAvoid: "NO EDGE", swing: "did not pass" });

test("register ids are the lists' own", () => {
  assert.equal(SIGNAL_REGISTER.picksHistory, PICKS_RULE.registerId);
  assert.equal(SIGNAL_REGISTER.swingHistory, swingHistory.registerId);
  assert.equal(SIGNAL_REGISTER.exploderForward, EXPLODER_ID);
  assert.equal(SIGNAL_REGISTER.boardForward, BOARD.registerId);
});

test("signalMarks: each list's day for this stock only, oldest first, with its tested status", () => {
  const rows: SignalRow[] = [
    { kind: SIGNAL_KINDS.picksBuy, subject: "ABC", slot: "2026-11", madeAt: "2026-11-02T22:10:00Z", detail: { month: "2026-11" } },
    { kind: SIGNAL_KINDS.picksBuy, subject: "XYZ", slot: "2026-11", madeAt: "2026-11-02T22:10:00Z", detail: {} },
    { kind: SIGNAL_KINDS.picksAvoid, subject: "abc", slot: "2026-10", madeAt: null, detail: { month: "2026-10" } },
    { kind: SIGNAL_KINDS.exploder, subject: "ABC", slot: "2026-12-03", madeAt: "2026-12-03T21:00:00Z", detail: { rank: 4 } },
    { kind: SIGNAL_KINDS.swing, subject: "day", slot: "2026-12-09", madeAt: null, list: [["ZZZ", "P", 3, 0.1, "Tech"], ["ABC", "V", 10, 0.4, "Tech"]] },
    { kind: SIGNAL_KINDS.swing, subject: "day", slot: "2026-12-10", madeAt: null, list: [["ABCD", "P", 3, 0.1, "Tech"]] },
    { kind: SIGNAL_KINDS.board, subject: "day", slot: "2026-12-11", madeAt: null, detail: { arm: [["ABC", "under10", 4.2]], panel: [["ABC", "under10", 4.2]] } },
    { kind: SIGNAL_KINDS.board, subject: "day", slot: "2026-12-12", madeAt: null, detail: { arm: [], panel: [["ABC", "under10", 4.2]] } },
  ];
  const marks = signalMarks("abc", rows, [{ filed: "2026-12-01", form: "8-K", cls: "strategic", confidence: "high", counterparty: "Big Co", accession: "0001" }], status);
  assert.deepEqual(marks.map((m) => [m.date, m.type]), [
    ["2026-10-01", "Picks: avoid list"],
    ["2026-11-02", "Picks: buy list"],
    ["2026-12-01", "Deal filing"],
    ["2026-12-03", "Exploder score"],
    ["2026-12-09", "Swing setup"],
    ["2026-12-11", "Explosive board"],
  ]);
  const swing = marks.find((m) => m.type === "Swing setup")!;
  assert.match(swing.title, /breakout from a tight range/);
  assert.match(swing.detail, /2026-12-08-swing-setups-history\): did not pass/);
  assert.match(marks.find((m) => m.type === "Explosive board")!.title, /Under \$10/);
  assert.match(marks.find((m) => m.type === "Picks: buy list")!.detail, /buy list no edge, avoid list no edge/);
  assert.match(marks.find((m) => m.type === "Exploder score")!.title, /rank 4/);
  assert.match(marks.find((m) => m.type === "Deal filing")!.detail, /^Untested/);
});

test("signalMarks: a repeated row is one mark; unreadable rows are skipped", () => {
  const row: SignalRow = { kind: SIGNAL_KINDS.exploder, subject: "ABC", slot: "2026-12-03", madeAt: null, detail: {} };
  assert.equal(signalMarks("ABC", [row, row], [], status).length, 1);
  assert.deepEqual(signalMarks("ABC", [{ ...row, slot: "soon" }, { kind: SIGNAL_KINDS.swing, subject: "day", slot: "2026-12-09", madeAt: null, detail: { rows: "x" } }], [{ filed: "", form: "8-K", cls: "other" }], status), []);
});

test("signalStatus: a missing verdict reads 'not yet run', never a pass", () => {
  const s = signalStatus({ picksBuy: null, picksAvoid: null, swing: null });
  assert.match(s.picks, /buy list not yet run, avoid list not yet run/);
  assert.match(s.swing, /not yet run/);
  assert.match(signalStatus({ picksBuy: null, picksAvoid: null, swing: null, boardVerdict: "COLLECTING" }).board, /collecting so far/);
});
