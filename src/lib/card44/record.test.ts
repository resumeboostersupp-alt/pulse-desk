// card37 to 41, on made-up cards only: the sums of the made-up $100 in two programs and beside the judge's own, the words of every
// answer, and how big luck is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PAST } from "../card13/ids.ts";
import { practiceCurve, type Row } from "../kpm157/judge.server.ts";
import { hardWords } from "../kpm157/words.ts";
import { behindAfter, LUCK_TITLE, luckWords } from "./luck.ts";
import { nearOnes, sumsOf, type Ended } from "./record.ts";
import { nearWords, ON_THE_DAY, OWN_100, partWords, saidWords, WAIT, waitWords, type KindSaid, type PartSaid, type RecordLine } from "./words.ts";

const read = (f: string) => JSON.parse(readFileSync(new URL(`../../../research/card44/${f}`, import.meta.url), "utf8"));
const cases = read("cases.json") as Record<string, Ended[]>, second = read("second.json") as { sums: Record<string, unknown>; near: Record<string, unknown>; luck: Array<{ n: number; behind: number }> };

test("the second program gives the same figures for every case: ties, called off, half filled, a lost run, $100 gone, no cards", () => {
  assert.equal(Object.keys(cases).length, 13);
  assert.deepEqual(Object.keys(second.sums), Object.keys(cases));
  for (const [name, cards] of Object.entries(cases)) {
    assert.deepEqual(sumsOf(cards), second.sums[name], name);
    assert.deepEqual(nearOnes(cards, 1), second.near[name], name);
  }
});

test("worked by hand", () => {
  const of = (n: string) => sumsOf(cases[n]);
  assert.deepEqual([of("no cards at all").end, of("no cards at all").counted, of("no cards at all").points], [null, 0, []]);
  assert.deepEqual([of("only ties and games called off").end, of("only ties and games called off").left], [null, { tie: 1, off: 1, none: 1, notBought: 0 }]);
  // 8 shares for $4.16: a win adds $3.84, a loss takes $4.16; the tie moves nothing.
  assert.deepEqual([of("a tie between a win and a loss").end, of("a tie between a win and a loss").worstFall], [99.68, 4.16]);
  const lost = of("ten losses in a row, then a win");
  assert.deepEqual([lost.end, lost.longestLosingRun, lost.worstFall, lost.goneOn], [62.24, 10, 41.6, null]);
  // 24 losses leave $0.16; the 25th card costs $4.16.
  const gone = of("$100 that ran out, and came back");
  assert.deepEqual([gone.goneOn, gone.end], [cases["$100 that ran out, and came back"][24].day, 23.44]);
  assert.deepEqual([of("exactly used up, never short").end, of("exactly used up, never short").goneOn], [0, null]);
  assert.deepEqual(nearOnes(cases["close ones both ways"], 1), { lost: 2, won: 1 });
});

test("where every card was bought whole, the judge's own curve says the same", () => {
  for (const [name, all] of Object.entries(cases)) {
    const cards = all.map(({ filled: _, ...c }) => c), a = sumsOf(cards);
    const rows = cards.map((c) => ({ what: "card", venue: "kalshi", id: c.key, side: "yes", kind: "x", unit: c.key, unit_day: c.day, ends_at: new Date(c.endsAt).toISOString(), price: c.cost1, fee: 0, shares: c.shares, cost: c.cost, edges: [], got_price: null, has: c.end !== "none", yes: c.end === "won" ? true : c.end === "lost" ? false : null }) as unknown as Row);
    const b = practiceCurve(rows);
    assert.deepEqual([b.end, b.worstFall, b.points, b.oneDollarOnEach], [a.end ?? 100, a.worstFall, a.points, a.oneDollar ?? 0], name);
  }
});

test("luck: the second program agrees, and the words say what the sum says, for the one kind with numbers in the register", () => {
  for (const x of second.luck) assert.ok(Math.abs(behindAfter(x.n, PAST.came, PAST.cost) - x.behind) < 1e-8, String(x.n));
  const words = luckWords().join(" "), register = readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8");
  assert.match(words, /After 20 cards, you would still have lost money about 4 times in 10\. After 100 cards, about 7 times in 100\./);
  assert.ok(register.includes("337 cards on 181 days, +4.6 cents a share after the fee"));
  assert.ok(Math.abs(PAST.came - PAST.cost - 0.046) < 0.002, "53 of 337 at 11 cents is the 4.6 cents of the entry");
});

const line = (o: Partial<RecordLine> = {}): RecordLine => ({ id: "hockey", name: "Hockey", on: "2027-07-01", cards: 12, late: 0, due: false, said: null, ...o });
const part = (o: Partial<PartSaid> = {}): PartSaid => ({ name: "who wins, during the game", verdict: "did not pass", counted: 100, came: 0.41, needed: 0.452, ...o });
const saidFrom = (name: string, parts: PartSaid[] = [part()]): KindSaid => { const s = sumsOf(cases[name]); return { readOn: "2027-07-01", end: s.end ?? 100, worstFall: s.worstFall, goneOn: s.goneOn, oneDollar: s.oneDollar ?? 0, points: s.points, counted: s.counted, left: s.left.tie + s.left.off + s.left.none + s.left.notBought, parts }; };

test("before the day the words hold a count, a day and the reason; on the day a loss is said as plainly as a win", () => {
  assert.equal(waitWords(line()), "12 cards so far. We look on July 1, 2027.");
  assert.equal(waitWords(line({ cards: 0 })), "No card yet. We look on July 1, 2027.");
  assert.equal(waitWords(line({ cards: 1 })), "1 card so far. We look on July 1, 2027.");
  assert.match(waitWords(line({ late: 2 })), /2 of them came after the last day of this test and will not count\./);
  assert.match(waitWords(line({ due: true })), /The answer is not here yet\./);
  assert.equal(saidWords(saidFrom("one card that won")).slice(0, 3).join(" "), "We looked on July 1, 2027. 1 card counts. The made-up $100 ended at $103.84. So it won $3.84. It never fell on the way. With $1 on each card instead, the same cards won $0.92 in all.");
  assert.match(saidWords(saidFrom("ten losses in a row, then a win")).join(" "), /ended at \$62\.24\. So it lost \$37\.76\. On the way it once fell by \$41\.60/);
  assert.match(saidWords(saidFrom("$100 that ran out, and came back")).join(" "), /The \$100 was used up on January 29, 2031\. After that we only went on counting\./);
  assert.match(saidWords(saidFrom("a long year, very bad")).join(" "), /The made-up \$100 was all lost, and \$[\d,.]+ more\. So it lost \$/);
  assert.deepEqual(saidWords(saidFrom("only ties and games called off")), ["We looked on July 1, 2027. No card had an answer that counts, so there is no sum.", "3 cards are left out: a tie, a game called off, or no answer."]);
  assert.equal(partWords(part()), "41 in 100 came true. To get the money back, about 46 in 100 had to. It did not pass its test.");
  assert.match(partWords(part({ verdict: "passed" })), /It passed its test\. That is no promise\.$/);
  assert.equal(partWords(part({ counted: 0, came: null, needed: null, verdict: "too few" })), "No card counts. Too few cards to tell if it is good or bad.");
  assert.equal(nearWords({ lost: 2, won: 1 }), "2 losses were close, and so was 1 win. A close loss costs as much as any other.");
});

test("every line keeps to the rule for easy words and promises nothing", () => {
  const all = [WAIT.lead, WAIT.why, OWN_100, ...ON_THE_DAY, LUCK_TITLE, ...luckWords(), waitWords(line({ late: 2 })), waitWords(line({ due: true })), ...Object.keys(cases).flatMap((n) => saidWords(saidFrom(n))), ...(["passed", "did not pass", "too few"] as const).map((verdict) => partWords(part({ verdict }))), nearWords({ lost: 1, won: 2 })];
  for (const s of all) { assert.deepEqual(hardWords(s), [], s); assert.doesNotMatch(s, /will win|guarantee|profit/i); }
});
