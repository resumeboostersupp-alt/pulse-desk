// card43: what each answer changes. The entry's words are copied letter by letter, every hole is named with an idea for it, and the
// code does what the table says: only PASSED can make a card say BET, and it is empty.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PASSED } from "../kpm157/kinds.ts";
import { AFTER, type Answer } from "./after.ts";
import { KINDS } from "./kinds.ts";

const entries = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries as Array<{ id: string }>;
const strings = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(strings) : []);
const said = new Map(entries.map((e) => [e.id, strings(e)]));
const ANSWERS: readonly Answer[] = ["pass", "fail", "few", "void"];

test("every quote stands in the entry it is said to stand in", () => {
  for (const k of KINDS) for (const a of ANSWERS) {
    const x = AFTER[k.id][a];
    assert.ok(x.says.some((s) => s.entry === k.entry), `${k.id} ${a}`);
    for (const s of x.says) assert.ok(said.get(s.entry)?.some((t) => t.includes(s.words)), `${k.id} ${a}: ${s.words}`);
  }
});

test("a hole in an entry has an idea beside it, and an idea stands only where there is a hole", () => {
  for (const k of KINDS) for (const a of ANSWERS) assert.equal(AFTER[k.id][a].silent == null, AFTER[k.id][a].propose == null, `${k.id} ${a}`);
});

test("only a pass can change a card, and only after the owner's yes", () => {
  for (const k of KINDS) for (const a of ANSWERS) {
    const x = AFTER[k.id][a];
    if (a === "pass") assert.match(x.who, /owner/i, k.id);
    else { assert.match(x.words, /^None/, `${k.id} ${a}`); assert.match(x.amount, /^None/, `${k.id} ${a}`); assert.equal(x.switches, "None."); }
  }
  assert.ok(Object.values(PASSED).every((p) => p === null));
  const card = readFileSync(new URL("../kpm157/card.ts", import.meta.url), "utf8");
  assert.equal(card.match(/PASSED\[/g)?.length, 1);
  assert.match(card, /state: PASSED\[part\] \? "BET" : "PRACTICE ONLY"/);
});
