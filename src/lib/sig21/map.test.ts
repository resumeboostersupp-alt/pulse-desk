// sig21: a register entry with no place on the strategy map fails here. To place one, add it to placements.ts, or give the
// register entry its own field: "strategyMap": [["TR", "C X", "after"]], or "strategyMap": "size" for one that tests no strategy.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FAMILY_IDS, MARKET_IDS } from "./axes.ts";
import { CELL_VERDICTS, SINCE, WORK, buildMap, countsOf, emptyWhy, isEmpty, placementOf, sampleOf, stateOf, type CellTest } from "./map.ts";
import { NOT_STRATEGY, PLACED } from "./placements.ts";
import { SAMPLES } from "./samples.ts";

const root = new URL("../../../", import.meta.url);
const entries = JSON.parse(readFileSync(new URL("research/register.json", root), "utf8")).entries;
const known = new Set(entries.map((e: { id: string }) => e.id));

test("sig21: every register entry has one place on the map", () => {
  const none = entries.filter((e: { id: string }) => !placementOf(e)).map((e: { id: string }) => e.id);
  assert.deepEqual(none, [], "place these in src/lib/sig21/placements.ts, or give the entry a strategyMap field");
  const all = [...Object.keys(PLACED), ...Object.values(NOT_STRATEGY).flat()];
  assert.deepEqual(all.filter((x, i) => all.indexOf(x) !== i), [], "placed twice");
  assert.deepEqual(all.filter((x) => !known.has(x)), [], "not in the register");
});

test("sig21: a new entry with no place is caught, and its own field places it", async () => {
  assert.equal(placementOf({ id: "2099-01-01-new" }), null);
  assert.deepEqual(placementOf({ id: "2099-01-01-new", strategyMap: "size" }), { reason: "size" });
  assert.deepEqual((await buildMap([{ id: "2099-01-01-new" }])).missing, ["2099-01-01-new"]);
});

test("sig21: placements name real rows and markets, and only a pass can be narrowed", async () => {
  const bad: string[] = [];
  const { verdictFor } = await import("../test-ledger.ts");
  for (const e of entries) {
    const p = placementOf(e);
    if (!p || "reason" in p) continue;
    const v = (await verdictFor(e.id, entries)).verdict;
    for (const [f, ms, measure, own, why] of p.rows) {
      if (!FAMILY_IDS.includes(f) || !ms.split(" ").every((m) => (MARKET_IDS as string[]).includes(m)) || !["after", "before", "score", "saving"].includes(measure)) bad.push(`${e.id}: ${f} ${ms} ${measure}`);
      if (own && (!v.startsWith("passed") || !why)) bad.push(`${e.id}: its verdict is ${v}, so the map may not say ${own}`);
    }
  }
  assert.deepEqual(bad, []);
});

test("sig21: every cell has a state, an empty one a reason, and a pass says what became of it", async () => {
  const m = await buildMap(entries), n = countsOf(m.cells);
  assert.deepEqual(m.unexplained, []);
  assert.equal(m.cells.length, FAMILY_IDS.length * MARKET_IDS.length);
  assert.equal(n.tested + n.running + n.notrun + n.empty, n.cells);
  assert.deepEqual(m.cells.filter((c) => isEmpty(c.state) !== Boolean(c.why)), []);
  const passes = new Set(m.cells.flatMap((c) => c.tests.filter((t) => t.measure === "after" && t.verdict.startsWith("passed")).map((t) => t.id)));
  assert.deepEqual([...passes].filter((id) => !SINCE[id] && !CELL_VERDICTS[id]), []);
  const open = m.cells.filter((c) => c.state === "open").map((c) => `${c.family} ${c.market}`);
  assert.deepEqual(open.filter((k) => !WORK.some((w) => w.cell === k)), [], "an open cell is not on the work list");
  for (const w of WORK) assert.equal(emptyWhy(...(w.cell.split(" ") as Parameters<typeof emptyWhy>))?.state, "open", w.cell);
});

test("sig21: a score, a saving or a result before costs is never a pass", () => {
  const t = (measure: CellTest["measure"], verdict: CellTest["verdict"]): CellTest => ({ id: "x", measure, verdict, why: null });
  assert.equal(stateOf([t("score", "passed")]), "score");
  assert.equal(stateOf([t("saving", "passed")]), "saving");
  assert.equal(stateOf([t("before", "passed")]), "before");
  assert.equal(stateOf([t("after", "passed"), t("after", "did not pass")]), "passed");
  assert.equal(stateOf([t("after", "too few to tell"), t("after", "void")]), "undecided");
  assert.equal(stateOf([t("after", "descriptive record")]), null);
});

test("sig21: every case count is read from its results file", async () => {
  for (const id of Object.keys(SAMPLES)) assert.match((await sampleOf(id)) ?? "", /^\d/, id);
});
