// outside3: the crowd matcher's candidate version 3 (a wording pre-pass over version 2) and its corpus verdict.
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchCrowdV3, v3Text } from "./crowd-match-v3.ts";
import { untouched, v3Says } from "./corpus-v3.ts";
import { matchCrowd, type CrowdMarket } from "../bet-outside/crowd-match.ts";
import type { CorpusPair } from "../outside2/corpus.ts";

const market = (question: string, closesAt: string): CrowdMarket => ({ source: "manifold", id: "m1", question, url: "", type: "binary", chance: 0.4, answers: null, traders: null, closesAt, asOf: null });

test("the four rewrites, and what they leave alone", () => {
  assert.equal(v3Text("Will America declare war on Iran?"), "Will US declare war on Iran?");
  assert.equal(v3Text("Will the SAVE America Act become law?"), "Will the SAVE America Act become law?");
  assert.equal(v3Text("Make America Great"), "Make America Great");
  assert.equal(v3Text("American Airlines strike"), "American Airlines strike");
  assert.equal(v3Text("Will the House impeach Trump?"), "Will impeach Trump?");
  assert.equal(v3Text("Will the House pass the bill?"), "Will the House pass the bill?");
  assert.equal(v3Text("Will the White House be impeached?"), "Will the White House be impeached?");
  assert.equal(v3Text("Wil Trump be impeached in 2026?"), "Will Trump be impeached in 2026?");
  assert.equal(v3Text("Jensen out as NVIDIA CEO?"), "Jensen Huang out as NVIDIA CEO?");
  assert.equal(v3Text("Jensen Huang out as NVIDIA CEO?"), "Jensen Huang out as NVIDIA CEO?");
});

test("version 3 pairs what version 2 read apart only because of a rewritten word", () => {
  const ev = { title: "Will the US officially declare war on Iran by...?", closesAt: "2027-01-01T00:00:00Z", outcomes: [{ id: "a", label: "December 31" }] };
  const m = market("Will America declare war on Iran before the end of 2026", "2026-12-31T00:00:00Z");
  assert.notEqual(matchCrowd(ev, m)?.relation, "same");
  assert.equal(matchCrowdV3(ev, m)?.relation, "same");
});

test("a pair the rewrites leave alone keeps version 2's stored verdict", () => {
  const p = { pairId: "x", hash: "0", third: 0, kind: "crowd", stratum: "rest", ours: { venue: "kalshi", eventId: "E", title: "Will it snow in Paris?", closesAt: null, outcomes: ["Yes"] }, theirs: { source: "manifold", id: "m", question: "Snow in Paris?", closesAt: null, answers: [], url: null }, matcher: { relation: "proxy", paired: [] } } as CorpusPair;
  assert.equal(untouched(p), true);
  assert.equal(v3Says(p), "proxy");
  assert.equal(v3Says({ ...p, kind: "exchange", matcher: { relation: "same", paired: [] } }), "same");
});
