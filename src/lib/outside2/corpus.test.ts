// outside2: the matcher corpus's draw and measure on made-up events and markets (register 2026-12-22-outside2-matcher-corpus).
import assert from "node:assert/strict";
import test from "node:test";
import type { CrowdMarket } from "../bet-outside/crowd-match.ts";
import { CORPUS_RULE, blind, candidates, drawCorpus, md5, measure, thirdOf, type CorpusEvent, type Label } from "./corpus.ts";

const ev = (venue: "kalshi" | "polymarket", id: string, title: string, outcomes: Array<[string, string]>): CorpusEvent => ({ venue, eventId: id, title, closesAt: "2028-11-08T00:00:00Z", outcomes: outcomes.map(([label, key], i) => ({ id: `${id}-${i}`, label, matchKey: key })) });
const mkt = (id: string, question: string): CrowdMarket => ({ source: "manifold", id, question, url: `https://manifold.markets/x/${id}`, type: "binary", chance: 0.3, answers: null, traders: 50, closesAt: "2028-11-08T00:00:00Z", asOf: null });

test("candidates: two shared hard words or a matcher relation; exchange pairs by matched keys", () => {
  const events = [
    ev("kalshi", "KXPRES-28", "Who will win the 2028 US presidential election?", [["Gavin Newsom", "k1"], ["JD Vance", "k2"]]),
    ev("polymarket", "p1", "Presidential Election Winner 2028", [["Gavin Newsom", "k1"], ["J.D. Vance", ""]]),
    ev("kalshi", "KXRAIN-1", "Will it rain in Seattle tomorrow?", [["Yes", ""]]),
  ];
  const markets = [mkt("m1", "Will Gavin Newsom win the 2028 US presidential election?"), mkt("m2", "Will the Seattle Seahawks win the Super Bowl?"), mkt("m3", "Bitcoin above $200k in 2027?")];
  const cs = candidates(events, markets);
  const ids = cs.map((c) => c.pairId);
  assert.ok(ids.includes("kalshi|KXPRES-28|polymarket|p1"));
  const ex = cs.find((c) => c.pairId === "kalshi|KXPRES-28|polymarket|p1")!;
  assert.equal(ex.kind, "exchange");
  assert.equal(ex.matcher.relation, "same");
  assert.deepEqual(ex.matcher.paired, [{ ours: "Gavin Newsom", theirs: "Gavin Newsom" }]);
  // Bitcoin shares nothing with any event: never a candidate.
  assert.ok(!ids.some((id) => id.endsWith("|manifold|m3")));
  for (const c of cs) assert.ok(["same", "proxy", "rest"].includes(c.stratum));
});

test("the draw: lowest md5 first per stratum, thirds by the first hex digit, blind file without verdicts", () => {
  const cands = Array.from({ length: 500 }, (_, i) => ({ pairId: `kalshi|E${i}|manifold|M${i}`, kind: "crowd" as const, stratum: (i % 5 === 0 ? "same" : i % 5 === 1 ? "proxy" : "rest") as "same" | "proxy" | "rest", ours: { venue: "kalshi", eventId: `E${i}`, title: "t", closesAt: null, outcomes: [] }, theirs: { source: "manifold", id: `M${i}`, question: "q", closesAt: null, answers: [], url: null }, matcher: { relation: "none" as const, paired: [] } }));
  const { pairs, population } = drawCorpus(cands);
  assert.deepEqual(population, { same: 100, proxy: 100, rest: 300 });
  assert.equal(pairs.length, 100 + 100 + CORPUS_RULE.draw.rest);
  const rest = cands.filter((c) => c.stratum === "rest").map((c) => md5(c.pairId)).sort();
  assert.equal(pairs.filter((p) => p.stratum === "rest").map((p) => p.hash).sort().at(-1), rest[CORPUS_RULE.draw.rest - 1]);
  for (const p of pairs) assert.equal(p.third, thirdOf(p.hash));
  const b = blind(pairs)[0] as Record<string, unknown>;
  assert.equal("matcher" in b || "stratum" in b, false);
});

test("measure: false pairs, misses, precision, recall, weighted by stratum", () => {
  const cands = [
    { id: "a", s: "same", rel: "same" },
    { id: "b", s: "same", rel: "same" },
    { id: "c", s: "rest", rel: "none" },
    { id: "d", s: "rest", rel: "none" },
  ].map((x) => ({ pairId: x.id, kind: "crowd" as const, stratum: x.s as "same" | "rest", ours: { venue: "kalshi", eventId: x.id, title: "", closesAt: null, outcomes: [] }, theirs: { source: "manifold", id: x.id, question: "", closesAt: null, answers: [], url: null }, matcher: { relation: x.rel as "same" | "none", paired: [] } }));
  const { pairs } = drawCorpus(cands);
  const labels = new Map<string, Label>([["a", "same"], ["b", "different"], ["c", "same"], ["d", "different"]]);
  const m = measure(pairs, labels, { same: 2, proxy: 0, rest: 20 });
  assert.equal(m.labelled, 4);
  assert.equal(m.truePairs, 1);
  assert.equal(m.falsePairs, 1);
  assert.equal(m.misses, 1);
  assert.equal(m.precision, 0.5);
  assert.equal(m.recall, 0.5);
  // Weighted: the rest stratum stands for 20 candidates (10 each), the same stratum for 2 (1 each).
  assert.equal(m.weighted.recall, Math.round((1 / 11) * 1000) / 1000);
});
