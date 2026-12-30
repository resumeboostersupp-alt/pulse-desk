// kpm156 (register 2026-12-30-kpm156-outside-view-v2-forward): the made-up cases fixed before the code: a stale chance, a
// field that adds to 1.3, a last trade only, a one-sided quote; and the two programs for one chance side by side.
import test from "node:test";
import assert from "node:assert/strict";
import { newestRows, predictItFigure, refKey, type Newest, type PredictItField } from "./newest.ts";
import { chanceB, type SourceB } from "./newest-b.ts";
import { predictItFields } from "./predictit-fields.ts";
import { outsideView } from "../bet-outside/outside-view.ts";
import type { OutsideRow } from "../bet-outside/outside-read.ts";

const NOW = Date.parse("2030-03-01T12:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const row = (source: string, kind: OutsideRow["kind"], chance: number, asOf: string | null, o: Partial<OutsideRow> = {}, theirs = "Yes"): OutsideRow =>
  ({ source, sourceName: source, kind, relation: "same", why: "", question: "", url: `u/${source}`, asOf, pairs: [{ outcomeId: "X", label: "X", theirs, chance }], chance: null, note: "", traders: null, ...o }) as OutsideRow;
const here = (min: number) => ({ venue: "kalshi", id: "X", at: ago(min) });
const none: Newest = { refs: new Map(), fields: {} };
const contract = (name: string, last: number | null, buy: number | null, sell: number | null) => ({ name, shortName: name, lastTradePrice: last, bestBuyYesCost: buy, bestSellYesCost: sell });

test("a stale chance: the newest one kept takes its place, and an old one left alone is said, not set against the price", () => {
  const stored = [row("crypto", "reference", 0.6, ago(18 * 60))];
  const newer: Newest = { refs: new Map([[refKey("kalshi", "X", "crypto"), { venue: "kalshi", id: "X", family: "crypto", p: 0.35, asOf: ago(12) }]]), fields: {} };
  const a = newestRows(stored, here(5), null, newer);
  assert.deepEqual([a.noFresh, a.rows[0].pairs[0].chance, a.rows[0].asOf], [null, 0.35, ago(12)]);
  const b = newestRows(stored, here(5), null, none);
  assert.match(b.noFresh ?? "", /^No fresh chance: crypto's figure and the price here were read 18 hours apart\./);
  assert.equal(b.rows[0].pairs[0].chance, 0.6, "the older chance is still there to show");
  // Sixty minutes counts; sixty-one does not. The price may be the older of the two.
  assert.equal(newestRows([row("m", "crowd", 0.5, ago(65))], here(5), null, none).noFresh, null);
  assert.ok(newestRows([row("m", "crowd", 0.5, ago(66))], here(5), null, none).noFresh);
  assert.ok(newestRows([row("m", "crowd", 0.5, ago(5))], here(90), null, none).noFresh);
  assert.ok(newestRows([row("m", "crowd", 0.5, null)], here(5), null, none).noFresh);
  // One fresh and one old: the old one is left out and named.
  const c = newestRows([row("m", "crowd", 0.5, ago(10)), row("crypto", "reference", 0.9, ago(600))], here(5), null, none);
  assert.deepEqual([c.rows.length, c.noFresh], [1, null]);
  assert.match(c.said[0], /^Not counted: crypto's figure/);
});

test("the other exchange counts at its newest price, only where it is the same bet; stored rows are not edited", () => {
  const stored = [row("polymarket", "exchange", 0.4, ago(180))], was = JSON.stringify(stored);
  const a = newestRows(stored, here(5), { price: 0.52, at: ago(8) }, none);
  assert.deepEqual([a.rows[0].pairs[0].chance, a.rows[0].asOf, a.noFresh], [0.52, ago(8), null]);
  assert.equal(JSON.stringify(stored), was);
  assert.equal(newestRows([row("m", "crowd", 0.5, ago(5), { relation: "proxy" })], here(5), null, none).rows.length, 0);
});

const field = (cs: Array<[string, number | null, "mid" | "last" | null]>): PredictItField => ({ at: ago(20), choices: cs.map(([name, chance, how]) => ({ name, chance, how })) });

test("PredictIt: a field that adds to 1.3 is scaled to one and its sum said", () => {
  const f = predictItFigure(field([["A", 0.52, "mid"], ["B", 0.48, "mid"], ["C", 0.3, "last"]]), "A");
  assert.ok(f.chance != null && Math.abs(f.chance - 0.4) < 1e-9);
  assert.equal(f.said, "PredictIt's 3 choices add up to 130%, so its 52% here counts as 40%.");
  // Under 0.85, or a candidate with no figure: not counted. One question of its own is not scaled.
  assert.equal(predictItFigure(field([["A", 0.5, "mid"], ["B", 0.3, "mid"]]), "A").chance, null);
  assert.equal(predictItFigure(field([["A", 0.6, "mid"], ["B", 0.5, "mid"], ["C", null, null]]), "A").chance, null);
  assert.equal(predictItFigure(field([["whatever", 0.62, "mid"]]), "Yes").chance, 0.62);
});

test("PredictIt: a last trade, and a quote with one side, are said and never counted", () => {
  const kept = predictItFields([
    { id: 1, name: "one", url: "u/last", contracts: [contract("A", 0.44, null, null), contract("B", 0.6, 0.62, 0.58)] },
    { id: 2, name: "two", url: "u/side", contracts: [contract("Yes", 0.31, 0.33, null)] },
    { id: 3, name: "three", url: "u/wide", contracts: [contract("Yes", 0.31, 0.6, 0.2)] },
    { id: 4, name: "four", url: "u/mid", contracts: [contract("Yes", 0.9, 0.34, 0.3)] },
  ], NOW - 20 * 60_000);
  assert.deepEqual(["u/last", "u/side", "u/wide", "u/mid"].map((u) => kept[u].choices[0].how), ["last", "last", "last", "mid"]);
  const read = (url: string, theirs: string) => newestRows([row("predictit", "crowd", 0.44, ago(20), { url }, theirs)], here(5), null, { refs: new Map(), fields: kept });
  const last = read("u/last", "A");
  assert.deepEqual([last.rows.length, last.noFresh], [0, null]);
  assert.match(last.said[0], /Its last trade was at 44%; a last trade can be days old, so it is not counted\./);
  assert.equal(read("u/side", "Yes").rows.length, 0);
  assert.equal(read("u/wide", "Yes").rows.length, 0);
  assert.ok(Math.abs(read("u/mid", "Yes").rows[0].pairs[0].chance - 0.32) < 1e-9);
  assert.match(read("u/gone", "Yes").said[0], /how it was made is not stored/);
});

test("two programs, one chance: 4,000 made-up outcomes agree", () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
  let [counted, absent] = [0, 0];
  for (let i = 0; i < 4000; i++) {
    const at = here(pick([1, 20, 50, 100]));
    const rows: OutsideRow[] = [], b: SourceB[] = [], refs = new Map(), fields: Newest["fields"] = {};
    let other: { price: number; at: string } | null = null;
    if (rnd() < 0.4) {
      other = { price: rnd(), at: ago(pick([2, 30, 70, 200])) };
      rows.push(row("polymarket", "exchange", rnd(), ago(500)));
      b.push({ is: "exchange", name: "polymarket", p: other.price, at: other.at });
    }
    if (rnd() < 0.5) {
      const [p, t, passed] = [rnd(), ago(pick([5, 40, 90, 2000])), rnd() < 0.3];
      rows.push(row("crypto", "reference", rnd(), ago(700), { note: passed ? "its test passed" : "untested reference" }));
      refs.set(refKey("kalshi", "X", "crypto"), { venue: "kalshi", id: "X", family: "crypto", p, asOf: t });
      b.push({ is: "reference", name: "crypto", p, at: t, passed });
    }
    if (rnd() < 0.5) {
      const [p, t, traders] = [rnd(), ago(pick([5, 55, 400])), pick([null, 0, 9, 60, 900])];
      rows.push(row("manifold", "crowd", p, t, { traders }));
      b.push({ is: "play", name: "manifold", p, at: t, traders });
    }
    if (rnd() < 0.6) {
      const n = pick([1, 2, 3, 5]), choices = Array.from({ length: n }, (_, k) => { const how = pick(["mid", "mid", "mid", "last", null] as const); return { name: `c${k}`, chance: how ? rnd() * (n > 1 ? 1.2 / n + 0.2 : 0.99) : null, how }; });
      const mine = Math.floor(rnd() * n);
      fields["u/predictit"] = { at: ago(pick([10, 59, 130])), choices };
      rows.push(row("predictit", "crowd", rnd(), ago(5), {}, n === 1 ? "Yes" : `c${mine}`));
      b.push({ is: "predictit", name: "predictit", at: fields["u/predictit"].at, mine, quotes: choices.map((c) => ({ mid: c.how === "mid" ? c.chance : null, last: c.how === "last" ? c.chance : null })) });
    }
    const p = newestRows(rows, at, other, { refs, fields });
    const v = outsideView("kalshi", { id: "X", label: "X", price: 0.5, bid: 0.49, ask: 0.51 }, { rows: p.rows, state: "same" }, null, NOW);
    const one = p.noFresh || v.chance == null ? null : v.chance, two = chanceB(at.at, b, NOW)?.chance ?? null;
    assert.equal(one == null, two == null, `case ${i}: ${one} against ${two}`);
    if (one != null) { counted++; assert.ok(Math.abs(one - two!) < 0.0002, `case ${i}: ${one} against ${two}`); } else absent++;
  }
  assert.ok(counted > 800 && absent > 800, `${counted} counted, ${absent} without a fresh chance`);
});
