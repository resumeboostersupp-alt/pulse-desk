import { test } from "node:test";
import assert from "node:assert/strict";
import { GROUPS, GROUP_BY_PREFIX, groupOf, rankReads } from "./read-groups.ts";

test("the three headings come in the stated order", () => {
  assert.deepEqual(GROUPS.map((g) => g.title), ["Markets and prices elsewhere", "Models and base rates", "Background"]);
});

test("reader ids land under the plain heading their kind of figure belongs to", () => {
  const cases: Array<[string, string]> = [
    ["cboe-vix", "markets"],
    ["deribit-options-btc", "markets"],
    ["deribit-dvol-eth", "markets"],
    ["fed-futures", "markets"],
    ["boe-ois", "markets"],
    ["treasury-par-yield-10y", "markets"],
    ["okx-funding-btc", "markets"],
    ["espn-moneyline", "markets"],
    ["smarkets", "markets"],
    ["predictit", "markets"],
    ["manifold", "markets"],
    ["espn-predictor", "models"],
    ["clubelo", "models"],
    ["dratings-nba", "models"],
    ["nws-forecast", "models"],
    ["open-meteo-corrected", "models"],
    ["acis-climatology", "models"],
    ["gdpnow", "models"],
    ["coinbase-realised-btc", "models"],
    ["xtracker-base-rate", "models"],
    ["polymarket-book", "background"],
    ["polymarket-flow", "background"],
    ["central-bank-fed", "background"],
    ["bls", "background"],
    ["sec-8k-count", "background"],
    ["hn-top-story", "background"],
    ["freddie-mac-pmms-30y", "background"],
    ["xtracker-count", "background"],
  ];
  for (const [id, group] of cases) assert.equal(groupOf(id), group, id);
});

test("an unknown, empty or non-string id goes under Background", () => {
  for (const id of ["apple-top-free", "kworb-spotify", "world-data", "", "  ", undefined, null, 42]) assert.equal(groupOf(id), "background");
});

test("case does not matter, and a prefix only matches at the start", () => {
  assert.equal(groupOf("CBOE-VIX"), "markets");
  assert.equal(groupOf("x-cboe-vix"), "background");
  assert.equal(groupOf("xtracker-count"), "background");
  assert.equal(groupOf("xtracker-base-rate"), "models");
});

test("every prefix is lower case and listed once", () => {
  const prefixes = GROUP_BY_PREFIX.map(([p]) => p);
  for (const p of prefixes) assert.equal(p, p.toLowerCase());
  assert.equal(new Set(prefixes).size, prefixes.length);
});

test("ranking puts reads comparable to a quoted outcome first, keeps order within a tier, drops nothing", () => {
  const reads = [
    { id: "a" },
    { id: "b", chance: 0.4, chanceFor: "Yes" },
    { id: "c", chance: 0.6, chanceFor: "Other" },
    { id: "d", chance: Number.NaN, chanceFor: "Yes" },
    { id: "e", chance: 0.2, chanceFor: "Yes" },
    { id: "f", chance: 0.3 },
  ];
  const ranked = rankReads(reads, (r) => r.chanceFor === "Yes");
  assert.deepEqual(ranked.map((r) => r.id), ["b", "e", "c", "a", "d", "f"]);
  assert.equal(ranked.length, reads.length);
  assert.deepEqual(reads.map((r) => r.id), ["a", "b", "c", "d", "e", "f"], "input not mutated");
});
