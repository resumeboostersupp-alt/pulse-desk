// The filings search's pure rules: what may be asked, how words are matched, what a filing is called.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_INPUT, ITEM_WORDS, acceptedWords, cleanInput, marked, sqlPattern, terms, whatWords } from "./search.ts";

test("only offered kinds and days are taken; long text is cut", () => {
  assert.deepEqual(cleanInput({ company: "  ACME   Corp ", words: "x".repeat(200), kind: "good news", days: 9999 }), { company: "ACME Corp", words: "x".repeat(80), kind: DEFAULT_INPUT.kind, days: DEFAULT_INPUT.days });
  assert.deepEqual(cleanInput(null), DEFAULT_INPUT);
  assert.equal(cleanInput({ kind: "annual", days: 365 }).kind, "annual");
});

test("words match by their beginning, a quoted phrase as a whole, and nothing typed can act as a pattern", () => {
  assert.deepEqual(terms('rais "record revenue" Backlog backlog'), ["record revenue", "rais", "backlog"]);
  assert.deepEqual(terms("“going concern”"), ["going concern"]);
  assert.deepEqual(terms(".* (a|b) [x] \\d"), []);
  assert.deepEqual(terms("a $1.5 25%"), ["1.5", "25%"]);
  assert.equal(sqlPattern("1.5"), "\\m1\\.5");
  assert.equal(sqlPattern("record revenue"), "\\mrecord[^a-z0-9]+revenue\\M");
});

test("the found words are marked where they stand", () => {
  assert.deepEqual(marked("We raised it. Praise followed.", ["rais"]), [{ text: "We ", hit: false }, { text: "rais", hit: true }, { text: "ed it. Praise followed.", hit: false }]);
  assert.equal(marked("Record  revenue; record revenues", ["record revenue"]).filter((p) => p.hit).length, 1);
  assert.deepEqual(marked("plain", []), [{ text: "plain", hit: false }]);
});

test("a filing's plain name comes from the SEC's item numbers, and never says good or bad", () => {
  assert.equal(whatWords("8-K", "2.02,9.01"), "Results");
  assert.equal(whatWords("8-K", "1.01, 3.02"), "New agreement, Private share sale");
  assert.equal(whatWords("8-K", "9.01"), "Company news");
  assert.equal(whatWords("20-F", ""), "Annual report");
  assert.equal(whatWords("424B5", ""), "Share sale papers");
  for (const w of Object.values(ITEM_WORDS)) assert.doesNotMatch(w, /good|bad|positive|negative|buy|sell/i);
});

test("the time is New York's; without one the day is given and said to have no hour", () => {
  assert.equal(acceptedWords("2025-02-20T21:05:00.000Z", "2025-02-20").replace(/\s/g, " "), "Feb 20, 2025, 4:05 PM New York");
  assert.equal(acceptedWords(null, "2025-02-20"), "Feb 20, 2025, hour not given");
});
