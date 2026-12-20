// learn3 stage C item 5: the feature-quality check (src/lib/learn/feature-gate.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as G from "./feature-gate.ts";

const now = Date.parse("2030-01-02T12:00:00Z");
const row = (dataset: string, state: string, hoursAgo = 1, findings: G.StatusRow["findings"] = []): [string, G.StatusRow] => [dataset, { dataset, state, checkedAt: new Date(now - hoursAgo * 3_600_000).toISOString(), findings }];

test("a feature goes off while an input is stopped, empty or breaks a red rule, and stays on when only late", () => {
  assert.equal(G.gateOf("insiderTrades", new Map([row("insider-trades", "fresh")]), now).on, true);
  const stopped = G.gateOf("insiderTrades", new Map([row("insider-trades", "stopped")]), now);
  assert.equal(stopped.on, false);
  assert.match(G.offLine(stopped), /insider-trades\) is stopped/);
  assert.equal(G.gateOf("shortInterest", new Map([row("short-interest-history", "empty")]), now).on, false);
  assert.equal(G.gateOf("shortInterest", new Map([row("short-interest-history", "fresh", 1, [{ level: "red", text: "3 impossible rows" }])]), now).on, false);
  assert.equal(G.gateOf("shortInterest", new Map([row("short-interest-history", "fresh", 1, [{ level: "amber", text: "x" }])]), now).on, true);
  const late = G.gateOf("insiderTrades", new Map([row("insider-trades", "late")]), now);
  assert.equal(late.on, true);
  assert.equal(late.notes.length, 1);
});

test("no judgement, or one older than a day, leaves the feature on and marks it unknown", () => {
  const none = G.gateOf("insiderTrades", new Map(), now);
  assert.deepEqual([none.on, none.known], [true, false]);
  const old = G.gateOf("insiderTrades", new Map([row("insider-trades", "stopped", 30)]), now);
  assert.deepEqual([old.on, old.known], [true, false]);
});

test("every gated input is a dataset the data status step judges", async () => {
  const { DATASETS } = await import("../data-status/registry.ts");
  const ids = new Set(DATASETS.map((d: { id: string }) => d.id));
  for (const id of G.GATED_DATASETS) assert.ok(ids.has(id), id);
});
