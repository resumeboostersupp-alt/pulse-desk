import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIndex, leadSymbol, resolve } from "./entities.ts";

const U = buildIndex([
  { symbol: "GOOGL", name: "Alphabet Inc. Class A Common Stock" },
  { symbol: "GOOG", name: "Alphabet Inc. Class C Capital Stock" },
  { symbol: "META", name: "Meta Platforms, Inc. Class A Common Stock" },
  { symbol: "ALL", name: "The Allstate Corporation Common Stock" },
  { symbol: "IT", name: "Gartner, Inc. Common Stock" },
  { symbol: "NOW", name: "ServiceNow, Inc. Common Stock" },
  { symbol: "DAL", name: "Delta Air Lines, Inc. Common Stock" },
  { symbol: "DLA", name: "Delta Apparel, Inc. Common Stock" },
  { symbol: "XYZ", name: "Block, Inc. Class A Common Stock" },
  { symbol: "NVDA", name: "NVIDIA Corporation Common Stock" },
  { symbol: "BTC", name: "Bitcoin", kind: "crypto" },
]);
const ids = (t: string) => resolve(U, t).map((r) => `${r.entity}:${r.level}`);

test("share classes are one entity", () => {
  assert.equal(leadSymbol("GOOG"), "GOOGL");
  assert.equal(leadSymbol("brk-a"), "BRK.B");
  assert.deepEqual(ids("Alphabet shares rise after Google cloud deal"), ["GOOGL:about"]);
  assert.deepEqual(ids("Analyst lifts target on (GOOG)"), ["GOOGL:about"]);
});

test("former names map to the current entity", () => {
  assert.deepEqual(ids("Facebook faces new privacy fine in Europe"), ["META:about"]);
  assert.deepEqual(ids("Square parent reports record payments volume"), ["XYZ:about"]);
});

test("common-word tickers only in listing form", () => {
  assert.deepEqual(ids("It is all over now for the bears"), []);
  assert.deepEqual(ids("Allstate (NYSE: ALL) beats estimates"), ["ALL:about"]);
  assert.deepEqual(ids("Gartner (IT) cuts outlook"), ["IT:about"]);
  assert.deepEqual(ids("$NOW jumps on AI demand"), ["NOW:about"]);
});

test("ambiguous names are dropped, not guessed", () => {
  assert.deepEqual(ids("Delta warns of weaker demand"), []);
  assert.deepEqual(ids("Delta Air Lines warns of weaker demand"), ["DAL:about"]);
});

test("coins and several companies in one headline", () => {
  assert.deepEqual(ids("Bitcoin slips as Nvidia earnings loom"), ["BTC:about", "NVDA:about"].sort());
});
