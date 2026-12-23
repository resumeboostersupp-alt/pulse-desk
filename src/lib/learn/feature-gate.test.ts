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

// audit12 (owner's photo, CCL 2026-12-22: "Insider trades off ... has 1 insider trades with a negative price or a share
// count at or below zero"): one row the reader leaves out no longer switches the card off.
test("a red row rule the reader leaves out is a note, not an off switch; other red rules still switch off", () => {
  const stored = { id: "negative", level: "red", text: "1 insider trades with a negative price or a share count at or below zero" };
  const g = G.gateOf("insiderTrades", new Map([row("insider-trades", "fresh", 1, [stored])]), now);
  assert.equal(g.on, true);
  assert.equal(g.reasons.length, 0);
  assert.match(g.notes[0], /found 1 insider trades .*; that row is left out here/);
  const many = G.gateOf("insiderTrades", new Map([row("insider-trades", "fresh", 1, [{ ...stored, text: "3 insider trades dated after the filing", id: "after-filing" }])]), now);
  assert.match(many.notes[0], /those rows are left out/);
  // a finding that counted nothing changes nothing
  assert.deepEqual(G.gateOf("insiderTrades", new Map([row("insider-trades", "fresh", 1, [{ ...stored, bad: 0 }])]), now).notes, []);
  // a red rule the reader does not leave out still switches the card off
  assert.equal(G.gateOf("insiderTrades", new Map([row("insider-trades", "fresh", 1, [{ id: "other", level: "red", text: "2 rows" }])]), now).on, false);
  assert.equal(G.gateOf("insiderTrades", new Map([row("insider-trades", "stopped", 1, [stored])]), now).on, false);
});

test("the insider reader leaves out exactly the rows the registry's row rules count", async () => {
  const fs = await import("node:fs");
  const reader = fs.readFileSync(new URL("../signals/context.server.ts", import.meta.url), "utf8");
  assert.ok(reader.includes(`and not coalesce(${G.INSIDER_BAD_ROW_SQL}, false)`), "context.server.ts filters with INSIDER_BAD_ROW_SQL");
  const { DATASETS } = await import("../data-status/registry.ts");
  const d = DATASETS.find((x: { id: string }) => x.id === "insider-trades") as unknown as { validity: Array<{ id: string; sql: string }> };
  for (const id of G.ROW_RULES.insiderTrades) {
    const rule = d.validity.find((v) => v.id === id);
    assert.ok(rule, id);
    const where = rule!.sql.split(" where ")[1];
    for (const part of where.split(" or ")) assert.ok(G.INSIDER_BAD_ROW_SQL.includes(part.trim()), `${id}: ${part}`);
  }
});
