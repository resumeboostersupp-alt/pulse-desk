import test from "node:test";
import assert from "node:assert/strict";
import { outsideView } from "../bet-outside/outside-view.ts";
import type { OutsideRow } from "../bet-outside/outside-read.ts";
import { newestRows, type Newest, type PredictItField } from "../kpm156/newest.ts";
import type { SourceB } from "../kpm156/newest-b.ts";
import { manifoldWords, predictItWords, withWords } from "./words-kept.ts";
import { datesIn, fieldRange, joinView, rangedRows, rangeOf, sameQuestion, type Here } from "./range.ts";
import { endsJoinedB } from "./range-b.ts";

const NOW = Date.parse("2027-01-04T12:00:00Z"), AT = new Date(NOW - 5 * 60_000).toISOString();
const HERE: Here = { venue: "polymarket", id: "X", at: AT, event: "Who wins the race?", outcome: "Ann", rule: "" };
const row = (source: string, kind: OutsideRow["kind"], chance: number, o: Partial<OutsideRow> = {}): OutsideRow =>
  ({ source, sourceName: { predictit: "PredictIt", manifold: "Manifold", kalshi: "Kalshi" }[source] ?? source, kind, relation: "same", why: "", question: "Who wins the race?", url: `u/${source}`, asOf: AT, pairs: [{ outcomeId: "X", label: "", theirs: "Ann", chance }], chance: null, note: "", traders: null, ...o }) as OutsideRow;
const mids = (...xs: number[]): PredictItField => ({ at: AT, choices: xs.map((chance, i) => ({ name: i ? `c${i}` : "Ann", chance, how: "mid" as const })) });
const news = (fields: Record<string, PredictItField> = {}): Newest => ({ refs: new Map(), fields });
const focus = (price: number, half = 0.0005) => ({ id: "X", label: "Ann", price, bid: price - half, ask: price + half, feeRate: 0 });
const both = (rows: OutsideRow[], f: ReturnType<typeof focus>, n = news()) => { const p = rangedRows(rows, HERE, null, n, {}); return { p, v: joinView("polymarket", f, p.rows, p.high, NOW) }; };

test("a figure at a source's lowest or highest price is a range, every other one a point", () => {
  assert.deepEqual(rangeOf("predictit", 0.01), [0, 0.01]);
  assert.deepEqual(rangeOf("predictit", 0.99), [0.99, 1]);
  assert.deepEqual(rangeOf("predictit", 0.015), [0.015, 0.015]);
  assert.deepEqual(rangeOf("manifold", 0.01), [0, 0.01]);
  assert.deepEqual(rangeOf("kalshi", 0.01), [0, 0.01]);
  assert.deepEqual(rangeOf("kalshi", 0.004), [0.004, 0.004], "a figure finer than a cent shows a finer question");
  assert.deepEqual(rangeOf("polymarket", 0.01), [0.01, 0.01]);
  assert.deepEqual(rangeOf("polymarket", 0.001), [0, 0.001]);
  assert.deepEqual(rangeOf("crypto", 0), [0, 0], "a figure that is worked out has no lowest price");
});

test("PredictIt's 1 cent backs no Yes at a fifth of a cent, and still backs a No", () => {
  const n = news({ "u/predictit": mids(0.01) }), rows = [row("predictit", "crowd", 0.01)];
  const old = outsideView("polymarket", focus(0.002), { rows: newestRows(rows, HERE, null, n).rows, state: "same" }, null, NOW);
  assert.equal(old.verdict, "higher", "version 2 leans Yes on it");
  assert.deepEqual([both(rows, focus(0.002), n).v.verdict, both(rows, focus(0.002), n).v.beyond], ["agree", false]);
  const no = both(rows, focus(0.2), n);
  assert.deepEqual([no.v.verdict, no.v.chance, no.v.range], ["lower", 0.01, [0, 0.01]]);
  assert.match(no.p.said.join(" "), /no price under 1¢, so its figure means 1% or less\. It can back a No, never a Yes\./);
  const top = news({ "u/predictit": mids(0.99) });
  assert.equal(both([row("predictit", "crowd", 0.99)], focus(0.998), top).v.beyond, false, "99 cents backs no No");
  assert.equal(both([row("predictit", "crowd", 0.99)], focus(0.8), top).v.verdict, "higher");
});

test("a field is scaled with its choices' ranges, and with none at an end it is version 2's figure", () => {
  const plain = fieldRange(mids(0.5, 0.3, 0.3), "Ann")!;
  assert.ok(Math.abs(plain.range[0] - 0.5 / 1.1) < 1e-12 && plain.range[0] === plain.range[1] && plain.atEnd === 0);
  const f = fieldRange(mids(0.6, 0.3, ...Array(20).fill(0.01)), "Ann")!;
  assert.ok(Math.abs(f.range[0] - 0.6 / 1.1) < 1e-12 && Math.abs(f.range[1] - 0.6 / 0.9) < 1e-12, String(f.range));
  assert.equal(f.atEnd, 20);
  const low = fieldRange(mids(0.01, 0.9, 0.05), "Ann")!;
  assert.ok(low.range[0] === 0 && Math.abs(low.range[1] - 0.01 / 0.96) < 1e-12);
});

test("with every source a point, the joined view is version 2's to the letter", () => {
  for (const price of [0.1, 0.3, 0.42, 0.5, 0.9]) {
    const rows = [row("kalshi", "exchange", 0.44), row("crypto", "reference", 0.4)];
    const n = news(), p = newestRows(rows, HERE, null, n);
    assert.deepEqual(both(rows, focus(price), n).v, outsideView("polymarket", focus(price), { rows: p.rows, state: "same" }, null, NOW));
  }
});

test("no bar is lower than version 2's: a lean of version 3 is a lean of version 2, on the same side, and both programs give the same ends", () => {
  let seed = 7, leans = 0, ranges = 0, gone = 0;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, cent = () => (rnd() < 0.35 ? 0.01 : rnd() < 0.1 ? 0.99 : Math.round(rnd() * 98 + 1) / 100);
  for (let i = 0; i < 6000; i++) {
    const field = mids(...Array.from({ length: 1 + Math.floor(rnd() * 6) }, cent)), n = news({ "u/predictit": field }), play = cent(), ex = rnd() < 0.3 ? 0.004 : cent(), ref = rnd();
    const rows: OutsideRow[] = [], b: SourceB[] = [];
    if (rnd() < 0.8) { rows.push(row("predictit", "crowd", field.choices[0].chance!)); b.push({ is: "predictit", name: "predictit", at: AT, mine: 0, quotes: field.choices.map((c) => ({ mid: c.chance, last: null })) }); }
    if (rnd() < 0.4) { rows.push(row("manifold", "crowd", play, { traders: 40 })); b.push({ is: "play", name: "manifold", p: play, at: AT, traders: 40 }); }
    if (rnd() < 0.3) { rows.push(row("kalshi", "exchange", ex)); b.push({ is: "exchange", name: "kalshi", p: ex, at: AT }); }
    if (rnd() < 0.2) { rows.push(row("crypto", "reference", ref)); b.push({ is: "reference", name: "crypto", p: ref, at: AT, passed: false }); }
    const f = focus(Math.min(0.995, Math.max(0.002, rnd() < 0.5 ? rnd() * 0.05 : rnd()))), { v } = both(rows, f, n), old = outsideView("polymarket", f, { rows: newestRows(rows, HERE, null, n).rows, state: "same" }, null, NOW);
    const two = endsJoinedB(AT, b, NOW), ends = v.chance == null ? null : v.range ?? [v.chance, v.chance];
    assert.equal(two == null, ends == null);
    if (two && ends) assert.ok(Math.abs(two.lo - ends[0]) < 0.00011 && Math.abs(two.hi - ends[1]) < 0.00011, `${JSON.stringify(two)} ${ends}`);
    if (v.range) ranges++;
    if (v.beyond) assert.deepEqual([old.beyond, old.verdict], [true, v.verdict]);
    if (v.beyond) { leans++; assert.ok(v.verdict === "higher" ? v.range == null || v.chance === v.range[0] : v.range == null || v.chance === v.range[1]); }
    else if (old.beyond) gone++;
  }
  assert.ok(leans > 500 && ranges > 500 && gone > 20, `${leans} ${ranges} ${gone}`);
});

test("the same question: what is not stored is said, what pays on something else is not counted", () => {
  const q = (r: OutsideRow, here: Partial<Here> = {}, words = {}, points?: Parameters<typeof sameQuestion>[3]) => sameQuestion(r, { ...HERE, ...here }, words, points);
  assert.equal(q(row("predictit", "crowd", 0.3)).known, "not stored");
  assert.match(q(row("predictit", "crowd", 0.3)).said!, /PredictIt's own rule is not stored/);
  assert.equal(q(row("crypto", "reference", 0.3)).known, "ours");
  assert.equal(q(row("sports", "reference", 0.3)).known, "not stored");
  assert.equal(q(row("kalshi", "exchange", 0.3), {}, {}, []).known, "same");
  const pays = q(row("kalshi", "exchange", 0.3), {}, {}, [{ kind: "pays", point: "shared", words: "They pay a tie differently." }]);
  assert.deepEqual([pays.known, /^Not counted: Kalshi's question pays on something else/.test(pays.said!)], ["different", true]);
  assert.equal(q(row("kalshi", "exchange", 0.3), {}, {}, [{ kind: "open", point: "shared", words: "One is silent." }]).known, "open");
  assert.equal(q(row("predictit", "crowd", 0.3, { question: "Who wins in 2028?" }), { event: "Who wins in 2027?" }).known, "different");
  assert.equal(q(row("predictit", "crowd", 0.3, { question: "Pardoned in 2026?" }), { event: "Pardoned before 2027?" }).known, "not stored", "one and the same end");
  const rule = "If the prize is shared, this market resolves to No.", mine = "If the prize is shared, this market resolves to Yes.";
  const words = { "u/manifold": { rule } }, r = row("manifold", "crowd", 0.3, { question: "Best film award" });
  const got = q(r, { event: "Best film award", rule: mine }, words);
  assert.notEqual(got.known, "not stored");
  assert.ok(!/\bKalshi\b/.test(got.said ?? ""), got.said ?? "");
});

test("the one different source is left out of the joined chance, and the row says so", () => {
  const rows = [row("predictit", "crowd", 0.3, { question: "Who wins in 2029?" }), row("manifold", "crowd", 0.5, { traders: 400 })];
  const p = rangedRows(rows, { ...HERE, event: "Who wins in 2027?" }, null, news({ "u/predictit": mids(0.3) }), {});
  assert.deepEqual([p.rows.map((r) => r.source), p.known], [["manifold"], { predictit: "different", manifold: "not stored" }]);
  assert.ok(p.said.some((s) => /another month or year/.test(s)));
});

test("months are read with their capital, and a date before is the date it ends on", () => {
  assert.deepEqual([...datesIn("It may march on").months], []);
  assert.ok(datesIn("before March 2027").months.has("Feb"));
  assert.ok(datesIn("before January 1, 2027").years.has("2026"));
  assert.ok(datesIn("before 2027").years.has("2026"));
  assert.deepEqual([...datesIn("by March 31, 2027").months], ["Mar"]);
});

test("the sources' own words come from answers already fetched, and the newest 400 are kept", () => {
  assert.deepEqual(manifoldWords({ url: "https://manifold.markets/a/b", textDescription: " Ends\n Yes if it does. " }), { url: "https://manifold.markets/a/b", rule: "Ends Yes if it does." });
  assert.equal(manifoldWords({ url: "https://manifold.markets/a/b" }), null);
  assert.equal(manifoldWords({ url: "https://example.com/a", textDescription: "x" }), null);
  const open = { status: "Open", dateEnd: "2027-11-02T00:00:00", bestSellYesCost: 0.01, bestBuyYesCost: 0.02 };
  assert.deepEqual(predictItWords({ markets: [{ status: "Open", url: "u", contracts: [open, { ...open, status: "Closed" }, { ...open, dateEnd: "N/A", bestSellYesCost: null }] }] }, NOW).markets, { u: { ends: ["2027-11-02T00:00:00"], quotes: [[0.01, 0.02], [null, 0.02]] } });
  let kept = {};
  for (let i = 0; i < 410; i++) kept = withWords(kept, { url: `u${i}`, rule: "r" }, NOW + i * 1000);
  assert.deepEqual([Object.keys(kept).length, "u409" in kept, "u0" in kept], [400, true, false]);
});
