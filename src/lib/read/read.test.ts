// read1: the cards are whole, and our reader and the second reader give the same figures from the same raw answer.
//   node --experimental-strip-types --test src/lib/read/read.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { WAYS, type Raw } from "./card.ts";
import { DONE_ROUNDS, SOURCES } from "./cards.ts";
import { compare, sayDifference } from "./compare.ts";

const root = new URL("../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8");
const list = JSON.parse(read("research/read/list.json")).sources as Array<{ address: string; round: number; stopped?: string }>;
const answer = (r: Raw): unknown => (r.file ? JSON.parse(read(r.file)) : structuredClone(r.made));

for (const s of SOURCES) {
  const c = s.card;
  test(`${c.id}: the card is whole`, () => {
    for (const [k, v] of Object.entries({ ...c, time: c.time.is, zone: c.time.zone, where: c.description.where, says: c.checked.says })) if (typeof v === "string") assert.ok(v.trim(), `${k} is empty`);
    assert.ok(c.fields.length && c.key.length && c.raws.length && c.addresses.length);
    for (const a of c.addresses) assert.ok(list.some((x) => x.address === a), `${a} is not on research/read/list.json: run list.mjs --write, or mend the address`);
    const code = read(c.reader.file);
    for (const n of c.reader.names) assert.match(code, new RegExp(`\\b(function|const) ${n}\\b`), `${c.reader.file} has no ${n}`);
    assert.match(c.checked.on, /^20\d\d-\d\d-\d\d$/);
    for (const [w, why] of c.open) assert.ok(WAYS[w] && why);
    const real = c.raws.some((r) => r.real);
    if (c.checked.verdict === "right" || c.checked.verdict === "mended") assert.ok(real, "only a true answer settles a source");
    for (const r of c.raws) assert.ok(r.file || (r.made && !r.real), "a made-up answer stands on the card and is not called true");
  });
  test(`${c.id}: two readers, one answer`, () => {
    for (const r of c.raws) {
      const a = s.ours(answer(r)), b = s.second(answer(r));
      assert.deepEqual(compare(a, b, c.key, c.fields, s.more?.(answer(r))).map(sayDifference), [], r.file ?? r.note);
      if (r.real) assert.ok(b.length, `${r.file}: the second reader found nothing`);
    }
  });
}

test("every field on a card has a figure from the second reader in one of its answers: an empty column agrees with anything", () => {
  for (const s of SOURCES) {
    const rows = s.card.raws.flatMap((r) => s.second(answer(r)));
    for (const f of s.card.fields) assert.ok(rows.some((r) => r[f.name] != null), `${s.card.id}: nothing ever read for ${f.name}`);
  }
});

test("ids and addresses stand on one card each", () => {
  const ids = SOURCES.map((s) => s.card.id), at = SOURCES.flatMap((s) => s.card.addresses);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(at).size, at.length);
});

test("a finished round has a card for every address of its group", () => {
  const have = new Set(SOURCES.flatMap((s) => s.card.addresses));
  const without = list.filter((x) => DONE_ROUNDS.includes(x.round) && !x.stopped && !have.has(x.address)).map((x) => x.address);
  assert.deepEqual(without, [], "write a card (src/lib/read/card.ts) for each");
});
