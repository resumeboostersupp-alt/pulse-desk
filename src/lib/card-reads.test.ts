import test from "node:test";
import assert from "node:assert/strict";
import { cardReads } from "./card-reads.ts";

const r = (id: string, label: string, value = "3.1%", url = "https://example.com/p") => ({ id, source: "S", url, label, value, asOf: "2026-12-02T00:00:00Z" });

test("card reads: capped, de-duplicated, at most two lines a source, links only", () => {
  const out = cardReads([r("a", "One"), r("a", "one"), r("a", "Two"), r("a", "Three"), r("b", "X", "", "https://e.com"), r("c", "Y", "1", "http://insecure"), r("d", "Z"), r("e", "W"), r("f", "V")]);
  assert.deepEqual(out.map((x) => `${x.id}:${x.label}`), ["a:One", "a:Two", "d:Z", "e:W"]);
  assert.deepEqual(cardReads([]), []);
});
