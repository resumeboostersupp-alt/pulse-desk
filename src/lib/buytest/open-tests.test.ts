// buytest1: the table of open BUY tests names real entries once each, uses only the words it explains, and the audit
// prints exactly the file.
//   node --experimental-strip-types --test src/lib/buytest/open-tests.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { countsMarkdown, FIRST_PRICE, LEANS, MATTERS, testsMarkdown, type OpenTests } from "./open-tests.ts";

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");
const t = JSON.parse(read("research/buytest/open-buy-tests.json")) as OpenTests;

test("every row is a register entry, once, and says what it means in the words explained", () => {
  const ids = new Set((JSON.parse(read("research/register.json")).entries as Array<{ id: string }>).map((e) => e.id));
  const all = [...t.tests.map((x) => x.id), ...t.leftOut.map((x) => x.id)];
  assert.equal(new Set(all).size, all.length);
  for (const id of all) assert.ok(ids.has(id), id);
  for (const x of t.tests) {
    assert.ok(FIRST_PRICE[x.firstPrice] && LEANS.includes(x.leans) && MATTERS.includes(x.matters), x.id);
    assert.equal(x.differs.length === 0, x.leans === "none" && x.matters === "none", `${x.id}: a difference and its size go together`);
    for (const s of [x.held, x.cost, x.against]) assert.ok(s, x.id);
  }
  for (const x of t.leftOut) assert.ok(x.why, x.id);
});

test("the audit prints the file as it is", () => {
  const md = read("research/buytest/round1.md");
  assert.ok(md.includes(countsMarkdown(t)), "counts");
  assert.ok(md.includes(testsMarkdown(t)), "rows");
});
