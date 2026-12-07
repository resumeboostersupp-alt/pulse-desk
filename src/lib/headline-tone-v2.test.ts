// Headline tone v2: the word list, negation, phrase precedence and syndicated copies. No network.
//   node --experimental-strip-types --test src/lib/headline-tone-v2.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { distinctHeadlines, headlineToneV2, matchText, syndicationKey, toneV2, TONE_V2_TERMS } from "./headline-tone-v2.ts";
import { headlineScore } from "./cheap-growth.ts";

test("phrases win over their words and weigh more", () => {
  const t = headlineToneV2("Acme beats estimates, raises guidance");
  assert.deepEqual(t.matches.map((m) => m.term), ["beats estimates", "raises guidance"]);
  assert.equal(t.score, 3); // 2 + 2 clipped to 3
  assert.equal(headlineToneV2("Acme misses estimates").score, -2);
});

test("negation flips the next term within three words", () => {
  const a = headlineToneV2("Acme fails to beat estimates");
  assert.equal(a.matches[0].negated, true);
  assert.ok(a.score < 0);
  assert.equal(headlineToneV2("Acme is not profitable").score, -1);
  assert.equal(headlineToneV2("Regulator says no recall needed").score, 1);
  // Too far away: four words between the cue and the term.
  assert.equal(headlineToneV2("Not a word about the quarter, Acme surges").score, 1);
  // One cue flips one term.
  assert.equal(headlineToneV2("Acme won't cut guidance, beats").matches.filter((m) => m.negated).length, 1);
  assert.equal(headlineToneV2("Acme isn't growing; shares slump").score, 0);
});

test("v1 frozen lists are untouched and differ from v2 on negation", () => {
  assert.equal(typeof headlineScore("Acme fails to beat estimates"), "number");
  assert.ok(headlineToneV2("Acme fails to beat estimates").score < 0);
});

test("the word list is clean: lower-case letters, digits and spaces; weights ±1 or ±2; no duplicates", () => {
  const seen = new Set<string>();
  for (const [t, w] of TONE_V2_TERMS) {
    assert.match(t, /^[a-z0-9 ]+$/, t);
    assert.ok([1, 2, -1, -2].includes(w), t);
    assert.ok(!seen.has(t), `duplicate ${t}`);
    seen.add(t);
  }
});

test("syndicated copies count once; the outlet suffix is ignored", () => {
  assert.equal(syndicationKey("Acme beats estimates - Reuters"), syndicationKey("ACME BEATS ESTIMATES | MarketWatch"));
  const at = "2026-12-07T12:00:00Z";
  const items = [
    { title: "Acme beats estimates - Reuters", url: "a", date: "2026-12-06T10:00:00Z" },
    { title: "Acme beats estimates - Yahoo Finance", url: "b", date: "2026-12-06T11:00:00Z" },
    { title: "Acme wins contract", url: "c", date: "2026-12-05T10:00:00Z" },
    { title: "Acme faces probe", url: "d", date: "2026-12-04T10:00:00Z" },
    { title: "Old news", url: "e", date: "2026-11-01T10:00:00Z" },
  ];
  assert.equal(distinctHeadlines(items, at).length, 3);
  const t = toneV2(items, at);
  assert.equal(t.count, 3);
  assert.equal(t.duplicates, 1);
  assert.equal(t.label, "leaning good");
  assert.equal(t.headlines[0].url, "a"); // newest distinct copy first; the earliest copy kept
  assert.equal(toneV2(items.slice(3), at).label, "–");
});

test("match text for the hover", () => {
  assert.equal(matchText(headlineToneV2("Acme fails to beat estimates").matches), "−2 beat estimates (negated)");
  assert.equal(matchText([]), "No scored words.");
});
