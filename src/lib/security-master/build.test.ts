import assert from "node:assert/strict";
import { test } from "node:test";
import type { ListedRow } from "../symbol-master.ts";
import { MIN_ROWS, planMaster, type IdRow, type MasterInputs, type Security } from "./build.ts";

// A master big enough to pass the cut-off guard: filler rows plus the ones each test is about.
const filler: ListedRow[] = Array.from({ length: MIN_ROWS }, (_, i) => [`Z${i}`, `Filler ${i}`, "Q", "s", 0]);
const row = (symbol: string, name: string, kind = "s"): ListedRow => [symbol, name, "N", kind, 0];

function base(over: Partial<MasterInputs>): MasterInputs {
  return { today: "2026-12-14", directory: filler, open: [], securities: [], changes: [], ciks: new Map(), marketstack: new Map(), ...over };
}

/** The state after applying a plan: open rows and securities, as the server would store them. */
function apply(prev: { open: IdRow[]; securities: Security[] }, p: ReturnType<typeof planMaster>) {
  const closed = new Set(p.close.map((c) => `${c.scheme}|${c.value}|${c.validFrom}`));
  const open = [...prev.open.filter((r) => !closed.has(`${r.scheme}|${r.value}|${r.validFrom}`)), ...p.open.map(({ source: _s, ...r }) => r)];
  const sec = new Map(prev.securities.map((s) => [s.securityId, s]));
  for (const s of p.securities) sec.set(s.securityId, s);
  return { open, securities: [...sec.values()] };
}

test("first build: one security per listing, ids from the ticker, every vendor spelling opened", () => {
  const p = planMaster(base({ directory: [...filler, row("BRK.B", "Berkshire B"), row("AAC.U", "Ares unit", "u")], marketstack: new Map([["BRK.B", "BRK.B"]]) }));
  assert.equal(p.counts.added, MIN_ROWS + 2);
  const brk = p.open.filter((r) => r.securityId === "US-BRK.B").map((r) => `${r.scheme}=${r.value}`).sort();
  assert.deepEqual(brk, ["alpaca=BRK.B", "marketstack=BRK.B", "sec=BRK-B", "ticker=BRK.B", "yahoo=BRK-B"]);
  const unit = p.open.filter((r) => r.securityId === "US-AAC.U").map((r) => `${r.scheme}=${r.value}`).sort();
  assert.deepEqual(unit, ["sec=AAC-U", "ticker=AAC.U", "yahoo=AAC-UN"], "no Alpaca spelling for a unit");
});

test("a ticker change keeps the id: paired by the master's diff, or by CIK when the name changed too", () => {
  let state = apply({ open: [], securities: [] }, planMaster(base({ directory: [...filler, row("FB", "Meta Platforms"), row("OLD", "Old Name Inc")], ciks: new Map([["FB", "1326801"], ["OLD", "0000000042"]]) })));
  // Day 2: FB -> META (the master's diff pairs it); OLD -> NEWCO with a new name (only the CIK pairs it).
  const p = planMaster(base({ today: "2026-12-15", directory: [...filler, row("META", "Meta Platforms"), row("NEWCO", "Newco Holdings")], open: state.open, securities: state.securities, changes: [{ from: "FB", to: "META" }], ciks: new Map([["META", "1326801"], ["NEWCO", "42"]]) }));
  assert.equal(p.counts.renamedByMaster, 1);
  assert.equal(p.counts.renamedByCik, 1);
  assert.equal(p.counts.added, 0);
  assert.equal(p.counts.left, 0);
  state = apply(state, p);
  const tickers = (id: string) => state.open.filter((r) => r.securityId === id && r.scheme === "ticker").map((r) => r.value);
  assert.deepEqual(tickers("US-FB"), ["META"]);
  assert.deepEqual(tickers("US-OLD"), ["NEWCO"]);
  assert.ok(p.close.some((c) => c.scheme === "ticker" && c.value === "FB" && c.validTo === "2026-12-15"));
});

test("a delisting closes every identifier; a later security on the same ticker gets a new id", () => {
  let state = apply({ open: [], securities: [] }, planMaster(base({ directory: [...filler, row("ABC", "ABC Corp")] })));
  const gone = planMaster(base({ today: "2026-12-15", open: state.open, securities: state.securities }));
  assert.equal(gone.counts.left, 1);
  state = apply(state, gone);
  assert.equal(state.securities.find((s) => s.securityId === "US-ABC")?.active, false);
  assert.equal(state.open.filter((r) => r.securityId === "US-ABC").length, 0);
  const back = planMaster(base({ today: "2026-12-20", directory: [...filler, row("ABC", "A Different Company")], open: state.open, securities: state.securities }));
  assert.ok(back.open.some((r) => r.securityId === "US-ABC-2" && r.value === "ABC"));
});

test("an unchanged day writes nothing but the last-seen dates; a cut-off master writes nothing at all", () => {
  const state = apply({ open: [], securities: [] }, planMaster(base({})));
  const p = planMaster(base({ today: "2026-12-15", open: state.open, securities: state.securities }));
  assert.equal(p.open.length + p.close.length, 0);
  assert.match(planMaster(base({ directory: filler.slice(0, 100) })).skipped ?? "", /looks cut off/);
});
