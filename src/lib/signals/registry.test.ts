// The site's one list of signals (src/lib/signals/registry.ts) and the "Signals firing" strip (strip.server.ts):
// every id is registered, every edge row exists, the board's signals all appear, the family is complete, and a chip
// never says "real edge" from a test alone. No network, no database.
//
//   node --experimental-strip-types --test src/lib/signals/registry.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CHIP_WORDS, SIGNALS_REGISTRY, STRIP_TABS, byVerdict, foldedAsContext, isStripTab, signalVerdict, signalsForTab } from "./registry.ts";
import { stripFor } from "./strip.server.ts";
import { edgeLedger } from "../edge-ledger-results.ts";
import { SIGNALS as BOARD } from "../board.ts";
import type { RegisterEntry } from "../test-ledger.ts";

const register = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: RegisterEntry[] }).entries;
const ids = new Set(register.map((e) => e.id));

test("every signal's register ids are in register.json, and ids are unique", () => {
  const seen = new Set<string>();
  for (const s of SIGNALS_REGISTRY) {
    assert.ok(!seen.has(s.id), `duplicate ${s.id}`);
    seen.add(s.id);
    assert.ok(s.registerIds.length > 0, s.id);
    for (const r of s.registerIds) assert.ok(ids.has(r), `${s.id}: ${r} is not registered`);
    assert.ok(s.tabs.length > 0 && s.tabs.every(isStripTab), `${s.id}: tabs`);
  }
});

test("every edge row named exists in the edge ledger", () => {
  const rows = new Set(edgeLedger.rows.map((r) => r.id));
  for (const s of SIGNALS_REGISTRY) if (s.edgeRowId) assert.ok(rows.has(s.edgeRowId), `${s.id}: edge row ${s.edgeRowId}`);
});

test("every Today's board signal is listed, reading the board by its own id", () => {
  for (const b of BOARD) {
    const s = SIGNALS_REGISTRY.find((x) => x.firing.kind === "board" && x.firing.boardId === b.id);
    assert.ok(s, `board signal ${b.id} missing`);
    assert.equal(s!.registerIds[0], b.registerId, `${b.id}: the deciding register id matches the board's`);
  }
});

test("all 25 of the 2026-12-08 family are listed, each with a missing input or a firing source", () => {
  const fam = register.filter((e) => /^2026-12-08-sig-\d\d-/.test(e.id)).map((e) => e.id);
  assert.equal(fam.length, 25);
  for (const id of fam) {
    const s = SIGNALS_REGISTRY.find((x) => x.registerIds.includes(id));
    assert.ok(s, `${id} not in the registry`);
    assert.equal(s!.family, "signals-2026-12-08");
    if (s!.firing.kind === "none") assert.match(s!.firing.why, /sig-(01|13|18|20|22)-/.test(id) ? /^This test will not be run: / : /owner: /);
  }
});

test("a chip never says real edge from a test alone; failed tests read no edge; a void test decided nothing (math audit 3)", () => {
  const empty = { rows: [] };
  const sig = { edgeRowId: null, registerIds: ["x"] };
  assert.equal(signalVerdict(sig, empty, () => ({ state: "pass", word: "passed" })).verdict, "not yet testable");
  assert.equal(signalVerdict(sig, empty, () => ({ state: "part", word: "passed in part" })).verdict, "not yet testable");
  assert.equal(signalVerdict(sig, empty, () => ({ state: "fail", word: "did not pass" })).verdict, "no edge");
  assert.equal(signalVerdict(sig, empty, () => ({ state: "void", word: "void" })).verdict, "not yet testable");
  assert.equal(signalVerdict(sig, empty, () => null).verdict, "not yet testable");
  const row = edgeLedger.rows[0];
  const v = signalVerdict({ edgeRowId: row.id, registerIds: ["x"] }, edgeLedger, () => ({ state: "fail", word: "did not pass" }));
  assert.equal(v.verdict, row.verdict);
  assert.equal(v.from, "edge ledger");
  assert.equal(Object.keys(CHIP_WORDS).length, 4);
  assert.ok(foldedAsContext("no edge") && !foldedAsContext("not yet testable"));
  assert.deepEqual(byVerdict([{ verdict: "no edge" as const }, { verdict: "real edge after costs" as const }]).map((x) => x.verdict), ["real edge after costs", "no edge"]);
});

test("every strip tab lists at least one signal", () => {
  for (const t of STRIP_TABS) assert.ok(signalsForTab(t).length > 0, t);
});

test("stripFor reads board firings and says why when there is no list", async () => {
  const board = BOARD[0];
  const view = await stripFor("options", {
    readBoard: async () => ({ at: "2026-12-08T21:00:00Z", signals: [{ id: board.id, firings: [{ symbol: "AAA", name: "A Co" }], total: 1, asOf: "2026-12-08", emptyNote: null }] }),
    register: async () => register,
  });
  assert.equal(view.boardAt, "2026-12-08T21:00:00Z");
  const fired = view.rows.find((r) => r.id === board.id);
  if (signalsForTab("options").some((s) => s.id === board.id)) assert.deepEqual(fired?.firing?.symbols, [{ symbol: "AAA", name: "A Co" }]);
  for (const r of view.rows) {
    assert.ok(r.firing || r.firingWhy || r.pageFiring, `${r.id}: firing, a reason, or the page's own rows`);
    assert.ok(r.testId);
  }
  const none = await stripFor("cheap", { readBoard: async () => null, register: async () => register });
  for (const r of none.rows.filter((x) => !x.pageFiring && !x.firing)) assert.ok(r.firingWhy);
});
