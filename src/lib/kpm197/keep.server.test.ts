// kpm197 against an in-memory Postgres: the counts are kept for 30 days and name no bet; Data status is red at once for a BUY that
// speaks of another side or question, and for any other fault only when two runs in a row found it.
//   node --experimental-strip-types --test src/lib/kpm197/keep.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { BuysTraced } from "../kpm195/trace.server.ts";

aliasImports();
const { keepTrace } = await import("./keep.server.ts"), { AT_ONCE, BUY_TRACES, ONCE_SQL, TWICE_SQL } = await import("./alarm.ts"), { FAULTS } = await import("../kpm195/trace.ts");
const MIN = 60_000, NOW = Date.now();
const answer = (faults: Record<string, number>, read = { boards: true, best: true, rules: true }): BuysTraced => ({ ok: true, at: "", read, looked: 40, clean: 40 - Object.values(faults).reduce((a, b) => a + b, 0), ruleHeld: 40, byKind: { "best outside-view kalshi": { looked: 40, clean: 30, faults } }, faults: Object.fromEntries(Object.entries(faults).map(([f, buys]) => [f, { buys, means: "" }])), noLean: 2, rows: [{ where: "best", kind: "divergence", venue: "kalshi", id: "SECRET-NAME", side: "yes", name: "SECRET-NAME", priceAt: null, faults: [] }], kinds: { board: [], best: [] }, cannot: [] });

/** Runs as [minutes ago, faults], oldest first, and what the two rules then say. */
async function after(runs: Array<[number, Record<string, number>]>) {
  const sql = await migratedDb();
  for (const [ago, f] of runs) await keepTrace(sql, NOW - ago * MIN, async () => answer(f));
  const one = async (q: string) => ((await sql.query(q)) as Array<{ bad: number; which: string | null }>)[0];
  return { sql, once: await one(ONCE_SQL), twice: await one(TWICE_SQL) };
}

test("another side or question is red after one run, and still so at the next hourly look", async () => {
  for (const f of ["side", "opposite", "direction", "number"]) { const r = await after([[62, {}], [32, { [f]: 1 }], [2, {}]]); assert.deepEqual([r.once.bad, r.once.which, r.twice.bad], [1, `${f} 1`, 0], f); }
  assert.equal((await after([[95, { side: 1 }], [65, {}], [35, {}], [5, {}]])).once.bad, 0, "over once it is mended");
});
test("another fault is red at the second run in a row, not at one, nor at two with a clean run between", async () => {
  assert.deepEqual(Object.values((await after([[35, {}], [5, { words: 8 }]])).twice), [0, null]);
  assert.deepEqual(Object.values((await after([[35, { words: 8 }], [5, { words: 3, fee: 1 }]])).twice), [3, "words 3"]);
  assert.equal((await after([[65, { words: 8 }], [35, {}], [5, { words: 8 }]])).twice.bad, 0);
});
test("only counts are kept and answered, for 30 days; a part that could not be read keeps nothing", async () => {
  const { sql } = await after([[31 * 1440, { words: 1 }], [40, { words: 1 }]]);
  const r = await keepTrace(sql, NOW, async () => answer({}));
  assert.deepEqual([r.ok, r.looked, r.noLean], [true, 40, 2]);
  const rows = (await sql.query(`select * from buy_traces order by at`)) as unknown[];
  assert.equal(rows.length, 2);
  assert.ok(!JSON.stringify([rows, r]).includes("SECRET-NAME"));
  const bad = await keepTrace(sql, NOW + MIN, async () => answer({}, { boards: false, best: true, rules: true }));
  assert.deepEqual([bad.ok, bad.note], [false, "nothing kept: boards could not be read"]);
  assert.equal(((await sql.query(`select * from buy_traces`)) as unknown[]).length, 2);
});
test("the real look keeps nothing before a list is stored; each fault belongs to one of the two rules; the step runs after the cards and only warns", async () => {
  const sql = await migratedDb(), r = await keepTrace(sql, NOW);
  assert.deepEqual([r.ok, r.note], [false, "nothing kept: best could not be read"], "no list is stored yet");
  for (const f of AT_ONCE) assert.ok(f in FAULTS, f);
  assert.deepEqual(BUY_TRACES.validity!.map((v) => v.level), ["red", "red"]);
  const flow = readFileSync(new URL("../../../.github/workflows/bets5-verdicts.yml", import.meta.url), "utf8"), at = flow.indexOf("mode=buys-traced-keep");
  assert.ok(at > flow.indexOf("mode=bet-cards-make") && at > 0);
  assert.doesNotMatch(flow, /mode=buys-traced(?!-keep)/, "the answer that names bets never goes into a public log");
  assert.doesNotMatch(flow.slice(at), /::error::|exit 1/);
});
