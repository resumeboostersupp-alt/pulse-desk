import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import { LINES, RECORDS } from "./asks.ts";
import { seasonDays } from "./season.ts";

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), "utf8"));
const ids = new Set<string>(read("../../../research/register.json").entries.map((e: { id: string }) => e.id));

test("every line names an entry of the register, once, and a double names another one", () => {
  const mine = [...LINES.map((l) => l.id), ...RECORDS];
  assert.equal(new Set(mine).size, mine.length);
  assert.deepEqual(mine.filter((id) => !ids.has(id)), []);
  for (const l of LINES) if (l.double) assert.ok(ids.has(l.double) && l.double !== l.id, l.id);
});

test("the kept table has one row an entry and names no result", () => {
  const t = read("../../../research/proof/round41-table.json");
  assert.equal(new Set(t.entries.map((e: { id: string }) => e.id)).size, t.entries.length);
  assert.equal(t.entries.filter((e: { sort: string | null }) => e.sort).length, t.open);
  assert.equal(t.entries.filter((e: { kind?: string | null }) => e.kind).length, t.questions);
  const keys = new Set<string>();
  for (const e of [...t.entries, ...read("../../../research/proof/round41-counts.json").entries]) for (const x of [e, e.have ?? {}]) for (const k of Object.keys(x)) keys.add(k.toLowerCase());
  assert.deepEqual([...keys].filter((k) => /win|won|loss|lost|hit|return|profit|gain|mean|average|result|price/.test(k)), []);
});

test("a sport's closed months are not days in which a game can be played", () => {
  assert.equal(seasonDays(null, "2027-01-02", "2027-03-02"), 59);
  assert.equal(seasonDays("nfl", "2027-01-02", "2027-09-08"), 43);
  assert.equal(seasonDays("mlb", "2027-01-02", "2027-03-25"), 1);
});
