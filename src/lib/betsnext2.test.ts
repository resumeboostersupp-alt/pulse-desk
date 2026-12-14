// betsnext2 (2026-12-14): the routed backlog (halted lead, unread Kalshi board groups, Polymarket's day-change basis),
// the one card layout's facts, and the hot refresh of the most traded bets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { shutLast } from "./bets.ts";

const row = (key: string, ids: Array<[string, number]>, exclusive = true) => ({ venue: "kalshi", key, exclusive, top: ids.map(([id, price]) => ({ id, outcome: id, price, bid: price - 0.01, ask: price + 0.01 })) });

test("a question whose shown leader the exchange says is not trading goes to the end of the page, in order, and is named", () => {
  const rows = [row("e:GAME1", [["GAME1-BOS", 0.77], ["GAME1-BKN", 0.23]]), row("e:FED", [["FED-H0", 0.9], ["FED-C25", 0.1]]), row("e:GAME2", [["GAME2-NYK", 0.6]]), row("b:CPI", [["CPI-3", 0.4]], false)];
  const out = shutLast(rows, new Set(["kalshi|GAME1-BOS", "kalshi|GAME1-BKN", "kalshi|CPI-3"]));
  assert.deepEqual(out.rows.map((r) => r.key), ["e:FED", "e:GAME2", "e:GAME1", "b:CPI"]);
  assert.deepEqual([...out.shut].sort(), ["kalshi|b:CPI", "kalshi|e:GAME1"]);
  // Only the leader decides: a runner-up that is shut does not move an open question.
  const runner = shutLast([row("e:X", [["X-A", 0.7], ["X-B", 0.3]])], new Set(["kalshi|X-B"]));
  assert.equal(runner.shut.size, 0);
  // Nothing shut: the same rows, in the same order.
  const same = shutLast(rows, new Set());
  assert.deepEqual(same.rows.map((r) => r.key), rows.map((r) => r.key));
  assert.equal(same.shut.size, 0);
});

test("the event board tells a Kalshi read that failed from one that found nothing, and names the groups it could not read", async () => {
  const { gatherReads, unreadNote } = await import("./board-reads.ts");
  const reads = await gatherReads(
    [
      { name: "Rates", read: async () => [{ id: 1 }] },
      { name: "Fuel", read: async () => [] },
      { name: "Jobs", read: async () => null },
      { name: "NBA", read: async () => { throw new Error("Upstream 503"); } },
    ],
  );
  assert.deepEqual(reads.got.get("Rates"), [{ id: 1 }]);
  assert.deepEqual(reads.got.get("Fuel"), []);
  assert.equal(reads.got.has("Jobs"), false);
  assert.deepEqual(reads.unread, ["Jobs", "NBA"]);
  assert.equal(unreadNote("Kalshi", reads.unread), "Kalshi could not be read for: Jobs, NBA");
  assert.equal(unreadNote("Kalshi", []), "");
});
