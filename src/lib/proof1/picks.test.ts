// proof1: what one pick is, and the lists they come from. Made-up names only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COPIED, LISTS, listOf, PROOF_ID, wasShown, WINDOWS } from "./lists.ts";
import { picksOf, spread, type Written } from "./picks.ts";

const day = (i: number) => new Date(Date.UTC(2040, 0, 2 + i)).toISOString().slice(0, 10);
const written = (lists: Array<string | null>): Written[] => lists.flatMap((l, i) => (l == null ? [] : [{ day: day(i), at: `${day(i)}T22:00:00.000Z`, names: [...l].map((s) => [s, 10 + i] as const) }]));
const brief = (ps: ReturnType<typeof picksOf>) => ps.map((p) => `${p.symbol}${p.stay} ${p.day}-${p.last} ${p.named}${p.alreadyThere ? " there" : ""}${p.open ? " on" : ""}`);

test("a stay ends after five written lists without the stock; sooner back is the same pick; a day without a list says nothing", () => {
  assert.deepEqual(brief(picksOf("x", "session", written(["A", "", "", "", "", "A"]))), [`A1 ${day(0)}-${day(5)} 2 there on`]);
  assert.deepEqual(brief(picksOf("x", "session", written(["A", "", "", "", "", "", "A"]))), [`A1 ${day(0)}-${day(0)} 1 there`, `A2 ${day(6)}-${day(6)} 1 on`]);
  assert.deepEqual(brief(picksOf("x", "session", written(["A", "", "", null, null, "", "", "A"]))), [`A1 ${day(0)}-${day(7)} 2 there on`]);
  assert.deepEqual(brief(picksOf("x", "month", written(["AB", "B", "A"]))), [`A1 ${day(0)}-${day(0)} 1 there`, `B1 ${day(0)}-${day(1)} 2 there`, `A2 ${day(2)}-${day(2)} 1 on`]);
});
test("the price and the time are those of the first list of the stay; a name twice on one list is one pick; a day twice is an error", () => {
  const [p] = picksOf("x", "session", written(["AA", "A"]));
  assert.deepEqual([p.price, p.at, p.named], [10, `${day(0)}T22:00:00.000Z`, 2]);
  assert.throws(() => picksOf("x", "session", [...written(["A"]), ...written(["B"])]), /two lists/);
  assert.deepEqual([spread([]), spread([3, 1]), spread([5, 1, 2])], [null, { least: 1, middle: 2, most: 3 }, { least: 1, middle: 2, most: 5 }]);
});
test("every list: its own id, read from a record or a copy; the open tests it touches are those the entry names", () => {
  assert.equal(new Set(LISTS.map((l) => l.id)).size, LISTS.length);
  for (const id of COPIED) assert.ok(listOf(id), id);
  assert.ok(LISTS.filter((l) => "copy" in l.from).every((l) => (COPIED as readonly string[]).includes(l.id)));
  const reg = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries?: unknown[] } | unknown[];
  const entry = ((Array.isArray(reg) ? reg : reg.entries) as Array<{ id: string; openTests: { touched: string[] } }>).find((e) => e.id === PROOF_ID)!, named = new Set(entry.openTests.touched);
  assert.deepEqual([...LISTS.flatMap((l) => l.tests), ...WINDOWS.tests].filter((t) => !named.has(t)), []);
  assert.deepEqual([wasShown(listOf("buy-older-rest")!, "2026-12-24"), wasShown(listOf("buy-older-rest")!, "2026-12-28"), wasShown(listOf("steady")!, "2026-12-28")], [true, false, false]);
});
test("names out of each stored shape: the right rows, the page's spelling, and the price only where one was kept", () => {
  const names = (id: string, d: object, subject = "", quoted: number | null = null) => listOf(id)!.names(d as never, subject, quoted);
  assert.deepEqual(names("buy-older-large", { rows: [["BRK.B", "buy", 3, 480], ["X", "not", 0, 5]] }), [["BRK-B", 480]]);
  assert.deepEqual(names("buy-older-rest", { rows: [["A", 2, 2, 7], ["B", 0, 0, 7], ["C", -1, -1, 7]] }), [["A", 7]]);
  assert.deepEqual(names("opps-older", { rows: [["A", 1, "r", 7], ["B", 2, "rv", 8]] }), [["B", 8]]);
  assert.deepEqual(names("value-month", { top: ["A"], names: [["A", "passes", 1, 1, 9, null], ["B", "trap", 1, 1, 9, null]] }), [["A", 9]]);
  assert.deepEqual(names("model", { rows: [["A", 0.6, 1, 1, 9], ["B", 0.4, 1, 0, 9]] }), [["A", 9]]);
  assert.deepEqual(names("explosive-ten", { model10: ["A"] }), [["A", null]]);
  assert.deepEqual(names("explosive-rest", { rows: Array.from({ length: 12 }, (_, i) => [`S${i}`, `S${i}`, i / 100]) }), [["S1", null], ["S0", null]]);
  assert.deepEqual(names("under10-ten", { rank: 10, close: 3 }, "A", 2), [["A", 3]]);
  assert.deepEqual(names("under10-ten", { rank: 11, close: 3 }, "A", 2), []);
  assert.deepEqual(names("picks", {}, "A", 50), [["A", 50]]);
  assert.deepEqual(names("strongest", { weights: [["A", 0.1]] }), [["A", null]]);
  assert.deepEqual(names("steady", { rows: [["A", 9, 0.5, 0.1], ["B", 9, 0.5, 0]] }), [["A", 9]]);
});
