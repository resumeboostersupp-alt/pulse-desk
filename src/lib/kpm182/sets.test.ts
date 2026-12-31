// kpm182: a kept set keeps the listings of its legs, for the line on a call-off and nothing else. The same sets with and without them must
// give the same record, the same list and the same rows; only the line may differ. Made-up sets; no request is made.
import "../../../scripts/no-real-fetch.mjs";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import type { Sql } from "../db.ts";
import { fieldLocked, pairLocked, type LockedRow } from "../mispriced.ts";
import { oneSiteLine, SAID_MOST } from "../kpm177/pair.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { legsBySet } from "./sets.ts";

aliasImports();
const { buildBest } = await import("../best-bets.server.ts"), { addedFor } = await import("../kpm164/one.server.ts"), { keptLocks } = await import("../bet-value.server.ts"), { logRelated } = await import("../bets-strategy.server.ts");
const { setWhole, withCallOffs } = await import("../kpm177/whole.server.ts");
const NOW = Date.now(), AT = new Date(NOW - 60_000).toISOString(), CLOSES = new Date(NOW + 20 * 86_400_000).toISOString();
const side = (id: string, label: string, price: number) => ({ id, event: "How warm will it be?", label, price, url: "https://kalshi.com/markets/kxwarm/warm/kxwarm-31", closesAt: CLOSES });
const steps = pairLocked({ kind: "threshold", venue: "kalshi", yes: side("STEP-1", "Above 10", 0.4), no: side("STEP-2", "Above 20", 0.4), gap: 0.2, closesAt: CLOSES }, [{ price: 0.4, size: 100 }], [{ price: 0.4, size: 100 }], { yes: 0, no: 0 }, AT, NOW)!;
const outcome = (id: string) => ({ id, label: `Name ${id}`, ask: 0.25 });
const field = fieldLocked({ venue: "polymarket", eventId: "9", event: "Who opens the ferry?", url: "https://polymarket.com/event/ferry", closesAt: CLOSES, outcomes: ["p1", "p2", "p3"].map(outcome) } as unknown as Parameters<typeof fieldLocked>[0], ["p1", "p2", "p3"].map(() => ({ ask: 0.25, size: 50, rate: 0, roundUp: false })), AT, NOW)!;
const SETS = [steps, field], bare = SETS.map(({ ids: _ids, ...r }): LockedRow => r);

test("a set's listings stand in the order of its legs", () => {
  assert.deepEqual([steps.ids, field.ids], [["STEP-1", "STEP-2"], ["p1", "p2", "p3"]]);
  assert.deepEqual(SETS.map((s) => s.legs.length), [2, 3]);
});

test("the record, the kept list and what stands beside it are the same with and without them, but for the listings themselves", async () => {
  const run = async (rows: LockedRow[]) => {
    const sql = await migratedDb();
    await sql.query("insert into kv (key, value, at) values ('related-gaps:all', $1::jsonb, now())", [JSON.stringify({ rows })]);
    await logRelated(sql, rows);
    let heard: Record<string, unknown> = {};
    const part = await buildBest(sql, [], NOW, { reads: new Map(), made: (x: object) => void (heard = { ...x }), twin: () => {}, pick: () => ({ rows: [], noFresh: false }), seen: () => {} } as unknown as Parameters<typeof buildBest>[3]);
    const added = await addedFor(sql, part, { pairs: [], twins: [], views: new Map(), ours: new Map(), ...heard } as unknown as Parameters<typeof addedFor>[2], new Map(), NOW);
    const record = await sql.query("select key, kind, source, label, url, checks, best_profit, outlay from arb_sightings order by key");
    return { sql, part, added, record, locks: await keptLocks(sql, NOW) };
  };
  const a = await run(SETS), b = await run(bare);
  assert.equal((a.record as unknown[]).length, 2);
  assert.deepEqual(a.record, b.record);
  assert.equal(a.part.rows.length, 2);
  assert.deepEqual(a.part, b.part);
  assert.ok(!JSON.stringify(a.part).includes("STEP-1"), "no stored list names a listing of a set");
  assert.deepEqual(a.locks.map(({ ids: _ids, ...l }) => l), b.locks);
  const { setListings, ...rest } = a.added, { setListings: none, ...was } = b.added;
  assert.deepEqual(rest, was);
  assert.deepEqual(none, {});
  assert.deepEqual(setListings, { "lock-in:set:threshold:How warm will it be?": ["STEP-1", "STEP-2"], "lock-in:set:field-yes:Who opens the ferry?": ["p1", "p2", "p3"] });

  // The line: off, none; on, from every rule we hold, on Polymarket too; without the listings, as it was.
  await rules(a.sql, "polymarket", ["p1", "p2", "p3"]);
  await rules(a.sql, "kalshi", ["STEP-1", "STEP-2"]);
  assert.equal(await withCallOffs(a.sql, a.part, {}, setListings), a.part);
  await setWhole(a.sql, true);
  const { callOffs = {}, ...same } = await withCallOffs(a.sql, a.part, {}, setListings), before = (await withCallOffs(a.sql, a.part, {})).callOffs ?? {};
  assert.deepEqual(same, a.part);
  assert.match(callOffs["lock-in:set:field-yes:Who opens the ferry?"], /^These are 3 bets on Polymarket, .*Their rules: .*cancelled/);
  assert.match(callOffs["lock-in:set:threshold:How warm will it be?"], /^These are two bets on Kalshi, .*Their rules: /);
  assert.match(before["lock-in:set:field-yes:Who opens the ferry?"], /We have not looked up their rules/);
});
const rules = async (sql: Sql, venue: string, ids: string[]) => {
  for (const id of ids) {
    await sql.query("insert into bets (venue, id, event_id, event, outcome, category, price, volume_day, volume, closes_at, url, seen_at) values ($1,$2,'E','Made up','Yes','Other',0.4,1,1,$3,'',now())", [venue, id, CLOSES]);
    await sql.query("insert into bet_rules (venue, id, rule) values ($1,$2,'If the event is cancelled, this market will resolve to No.')", [venue, id]);
  }
};

test("two sets under one key that differ in their listings: neither is told; a pair across the sites and a set not on the list are left out", () => {
  const set = (title: string, ids: string[] | undefined, more: object = {}) => ({ kind: "field-yes", title, legs: [1, 2], ids, ...more }), keys = new Set(["A", "B", "C"].map((t) => `lock-in:set:field-yes:${t}`));
  assert.deepEqual(legsBySet([set("A", ["1", "2"]), set("A", ["1", "2"]), set("B", ["1", "2"]), set("B", ["1", "3"]), set("C", undefined), set("D", ["1", "2"]), set("C", ["7"])], keys), { "lock-in:set:field-yes:A": ["1", "2"] });
  assert.deepEqual(legsBySet([set("A", ["1", "2"]), set("A", undefined), set("B", ["1", "2"], { pair: {} })], keys), {});
});

test("the line says how many of the rules we hold, and does not repeat a large set's names", () => {
  const rule = (t: string) => ({ rule: t, terms: null }), off = (n: number) => rule(`If the event ${n} is cancelled, this market will resolve to No.`);
  assert.match(oneSiteLine("polymarket", 5, [off(1), off(1), undefined, undefined, undefined]), /The rules of 2 of them: /);
  assert.match(oneSiteLine("polymarket", 5, [off(1), undefined, undefined, undefined, undefined]), /The rule of one of them: /);
  const many = oneSiteLine("polymarket", 8, [1, 2, 3, 4, 5, 6, 7, 8].map(off));
  assert.equal(many.match(/is cancelled/g)?.length, SAID_MOST);
  assert.match(many, /Their rules: .*The rules we hold have 5 more sentences on this\./);
});

test("the listings of a set are read for its line alone: no other file names them", () => {
  const root = new URL("../", import.meta.url), files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
  assert.deepEqual(files.filter((f) => /\bsetListings\b|\blegsBySet\b/.test(readFileSync(new URL(f, root), "utf8"))).sort(), ["kpm164/one-row.ts", "kpm164/one.server.ts", "kpm177/whole.server.ts", "kpm182/sets.ts", "top-picks.functions.ts"]);
});
