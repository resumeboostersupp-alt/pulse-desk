// sig24: the strategy list and the calls on each test stay in step with the register they were read from.
//   node --experimental-strip-types --test research/sig24/build.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
const register = read("../register.json").entries.map((e: { id: string }) => e.id) as string[];
type Strategy = { id: string; name: string; kinds: string[]; markets: string[]; entries: Array<{ id: string; verdict: string }>; code: string[]; shown: string[] };
const list = read("./strategies.json") as { upTo: string; strategies: Strategy[]; withoutEntry: Array<{ name: string; code: string[]; note: string }>; leftOut: Record<string, number>; mergedLater: string[] };
const calls = read("./verdicts.json") as { upTo: string; words: Record<string, string>; rows: Array<{ id: string; strategy: string; ledger: string; call: string; why: string }> };

test("every register entry up to the last one read is a strategy's or counted as left out", () => {
  const ids = list.strategies.flatMap((s) => s.entries.map((e) => e.id));
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.ok(register.includes(id), id);
  const out = Object.values(list.leftOut).reduce((a, b) => a + b, 0);
  // Entries other rounds registered while this list was written land before its last one when the branches merge.
  // They are named, not only counted, and the next part of the audit gives them a call.
  const at = register.indexOf(list.upTo);
  for (const id of list.mergedLater) assert.ok(!ids.includes(id) && register.indexOf(id) >= 0 && register.indexOf(id) < at, id);
  assert.equal(ids.length + out + list.mergedLater.length, at + 1);
});

test("each strategy has a name, a kind and an entry; those without an entry name their code and say why", () => {
  for (const s of list.strategies) assert.ok(s.name && s.kinds.length && s.entries.length, s.id);
  for (const s of list.withoutEntry) assert.ok(s.name && s.code.length && s.note, s.name);
});

test("each entry of the list has one call and a reason, and a pass is never called a failure or the other way round", () => {
  assert.equal(calls.upTo, list.upTo);
  assert.deepEqual(calls.rows.map((r) => r.id).sort(), list.strategies.flatMap((s) => s.entries.map((e) => e.id)).sort());
  const words = new Set([...Object.values(calls.words), "untested"]);
  for (const r of calls.rows) {
    assert.ok(words.has(r.call) && r.why.length > 3, r.id);
    const passed = r.ledger.startsWith("passed");
    assert.equal(/pass/.test(r.call), passed, `${r.id}: ${r.ledger} / ${r.call}`);
  }
});
