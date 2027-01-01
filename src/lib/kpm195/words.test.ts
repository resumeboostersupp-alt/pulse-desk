// kpm195: the words put right where a BUY is shown, and that the stored list and what a record writes stay as they were.
//   node --experimental-strip-types --test src/lib/kpm195/words.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { clashes, runsTo } from "../bet-terms.ts";
import type { ShownVerdict } from "../bets6.ts";
import { bestPickRows } from "../best-bets-record.ts";
import { shownBest } from "../best-bets-shown.ts";
import { leg, madeRow, partOf, quote, T0 } from "../kpm164/made-up.ts";
import { fromBest } from "./from.ts";
import { buyFaults } from "./trace.ts";
import { FLOOR_WORDS, buysAtSide, outsideSentence, rightWords, thinAtSide } from "./words.ts";

const S = (side: string, pct: string, one: string, market: string) => `One outside source puts ${side} at ${pct} (PredictIt ${one}) against 91.6¢ here with the fee: 3.5¢ from the market's ${market}, more than the cost to act (0.6¢) and what the quote's age can move (0.0¢) together. It rests on one source.`;

test("No's chance is set beside the market's figure for No", () => {
  assert.equal(outsideSentence(S("No", "95%", "95%", "9%"), "no"), S("No", "95%", "95%", "91% for No"));
  assert.equal(outsideSentence(S("No", "99%", "99%", "under 1%"), "no"), S("No", "99%", "99%", "over 99% for No"));
  assert.equal(outsideSentence(outsideSentence(S("No", "95%", "95%", "9%"), "no"), "no"), S("No", "95%", "95%", "91% for No"), "twice changes nothing more");
  assert.equal(outsideSentence(S("Yes", "15%", "15%", "7%"), "yes"), S("Yes", "15%", "15%", "7%"));
  assert.equal(outsideSentence(S("No", "52%", "51%", "59%"), "no"), S("No", "52%", "52%", "41% for No"), "one figure is said one way");
  const two = "2 independent outside sources put No at 52% (A 51%, B 53%) against 42¢";
  assert.equal(outsideSentence(two, "no"), two);
});

const row = (side: "yes" | "no", implied: number, sentence: string, o: object = {}) => ({ ...madeRow({ event: "Who will lead the club?", leg: leg("kalshi", "ann", side, quote(0.08, 0.1, 6)), implied, score: 0.03 }), reason: { type: "outside-view" as const, label: "Outside view differs", sentence }, wrongIf: "It is wrong if so. It would read \"agree\" if the market moved to within 0.6 points of 5%, or if the outside figures moved toward the price.", ...o });

test("Best bets as shown has the right words; the stored list and the rows of its record do not change", () => {
  const part = partOf([row("no", 0.945, S("No", "95%", "95%", "9%"))]), before = JSON.stringify(part), record = JSON.stringify(bestPickRows(part, "2031-01-01", T0));
  const [r] = shownBest(part, T0).part.rows;
  assert.match(r.reason.sentence, /from the market's 91% for No/);
  assert.match(r.wrongIf, /of 5% for Yes, or if/);
  assert.equal(JSON.stringify(part), before);
  assert.equal(JSON.stringify(bestPickRows(part, "2031-01-01", T0)), record);
  assert.match(record, /the market's 9%,/, "the record keeps the registered words");
  assert.ok(!buyFaults(fromBest(r, null)).includes("otherSide"));
  assert.ok(buyFaults(fromBest(part.rows[0], null)).includes("otherSide"), "the stored words do have the fault");
});

test("a source at its lowest price says so, and only then", () => {
  const said = (p: number, pct: string) => rightWords(row("yes", p, S("Yes", pct, pct, "under 1%")), T0).reason.sentence.includes(FLOOR_WORDS);
  assert.deepEqual([said(0.01, "1%"), said(0.005, "1%"), said(0.015, "2%")], [true, true, false]);
  assert.ok(!rightWords(row("no", 0.01, S("No", "1%", "1%", "99%")), T0).reason.sentence.includes(FLOOR_WORDS));
});

test("a rule that runs a year past the listed end: said, and the money is counted tied up until then", () => {
  const must = "This market will resolve to “Yes” if the listed individual officially announces by December 31, 2031, 11:59 PM ET.", close = "2030-12-31T00:00:00.000Z";
  assert.equal(runsTo(must, close), "2031-12-31T23:59:59.999Z");
  assert.equal(runsTo(must, "2032-01-01T04:59:00.000Z"), null);
  assert.equal(runsTo("If it wins the game, then the market resolves to Yes.", close), null);
  assert.equal(runsTo(must, null), null);
  const c = clashes({ event: "Who will announce a run before 2032?", outcome: "Ann", closesAt: close }, { must });
  assert.deepEqual(c.map((x) => x.kind), ["late"]);
  assert.match(c[0].words, /lists Dec 31, 2030 as the end, but the rule runs to Dec 31, 2031/);
  assert.deepEqual(clashes({ event: "Who will announce a run before 2032?", outcome: "Ann" }, { must }), [], "no close given, nothing claimed");
  const r = row("yes", 0.27, S("Yes", "27%", "27%", "20%"), { until: new Date(T0 + 400 * 86400_000).toISOString() });
  assert.match(rightWords(r, T0).payoff.line, /closes in 400 days/);
  assert.equal(rightWords({ ...r, until: undefined }, T0).payoff, r.payoff);
});

test("thin is the side you buy; a thin other side is said as few to sell to", () => {
  const q = { bid: 0.029, ask: 0.03, bidSize: 159_576, askSize: 60 };
  assert.deepEqual(thinAtSide(["thin: $2 resting", "closes in 3 h"], "no", q), ["little to sell to: $1 rests on the other side", "closes in 3 h"]);
  assert.deepEqual(thinAtSide(["thin: $2 resting"], "yes", q), ["thin: $1 on offer at this price"]);
  assert.deepEqual(thinAtSide(["quote 50 min old"], "no", q), ["quote 50 min old"]);
  const v = { call: "BUY NO", flags: ["thin: $2 resting"] } as unknown as ShownVerdict, none = { call: "NO BET", flags: ["thin: $2 resting"] } as unknown as ShownVerdict, rows = [{ venue: "kalshi", id: "a", ...q }, { venue: "kalshi", id: "b", ...q }];
  const map = new Map<string, ShownVerdict>([["kalshi|a", v], ["kalshi|b", none]]), out = buysAtSide(rows, map);
  assert.deepEqual([out.get("kalshi|a")?.flags, out.get("kalshi|b")?.flags], [["little to sell to: $1 rests on the other side"], ["thin: $2 resting"]]);
  assert.deepEqual(map.get("kalshi|a")?.flags, ["thin: $2 resting"], "the map the records read is not changed");
  const calm = new Map<string, ShownVerdict>([["kalshi|b", none]]);
  assert.equal(buysAtSide(rows, calm), calm, "no BUY with the line: the very same map");
});
