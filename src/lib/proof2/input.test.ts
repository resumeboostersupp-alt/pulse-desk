// proof2: how lists and stored rows become what the two programs read, on made-up rows; and that both programs agree on them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { after } from "../proof1/after.ts";
import { listOf } from "../proof1/lists.ts";
import { asTraded, buildInput, changesOf, endsOf, payoutsOf, pickRows, quotesOf, sessionsTo, splitsOf, throughOf, type PickRow, type Stock } from "./input.ts";
import { differences, makeResult, markdown } from "./result.ts";

const D = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-14", "2026-12-15", "2026-12-16"];
type Day = Stock["eod"][number];
const bar = (i: number, o: number | null, c: number, split: number | null = 1, payout = 0): Day => [D[i], o, Math.max(o ?? c, c), Math.min(o ?? c, c), c, split, payout];
const stock = (s: string, eod: Day[], more: Partial<Stock> = {}): Stock => ({ s, eod, daily: [], splits: [], payouts: [], found: [], ...more });
const pick = (symbol: string, more: Partial<PickRow> = {}): PickRow => ({ list: "buy", symbol, written: `${D[0]}T23:00:00.000Z`, price: 10, day: D[0], last: D[0], named: 1, alreadyThere: true, open: true, stay: 1, ...more });

test("a split told three times is one split, on the day the price took the step; one no price followed keeps its own day", () => {
  const step = [bar(0, 40, 40), bar(1, 40, 40), bar(2, 10, 10), bar(3, 10, 10)];
  assert.deepEqual(splitsOf(stock("A", step.map((r, i): Day => (i === 1 ? [...r.slice(0, 5), 4, 0] as unknown as Day : r)), { splits: [[D[1], 4]], found: [[D[2], 4]] })), [[D[2], 4]]);
  assert.deepEqual(splitsOf(stock("B", [bar(0, 40, 40), bar(1, 40, 40, 4), bar(2, 40, 40)])), [[D[1], 4]]);
  // Two different splits in one week stay two.
  assert.deepEqual(splitsOf(stock("C", step, { splits: [[D[2], 4], [D[3], 0.1]] })), [[D[2], 4], [D[3], 0.1]]);
});
test("the second store: its close as traded, a split taken out since is put back; it fills a missing day and never an open", () => {
  assert.equal(asTraded([D[0], 10, D[3]], [[D[2], 4]]), 40);
  assert.equal(asTraded([D[0], 40, D[1]], [[D[2], 4]]), 40);
  const { quotes, apart } = quotesOf(stock("A", [bar(0, 39, 40), bar(2, 10, 10, 4)], { daily: [[D[0], 10, D[3]], [D[1], 10.5, D[3]], [D[2], 10.1, D[3]], [D[3], 9, D[3]]] }));
  assert.deepEqual(quotes, { [D[0]]: [39, 40], [D[1]]: [null, 42], [D[2]]: [10, 10], [D[3]]: [null, 9] });
  assert.deepEqual(apart, []);
  assert.deepEqual(quotesOf(stock("A", [bar(0, 39, 40)], { daily: [[D[0], 44, D[0]]] })), { quotes: { [D[0]]: [39, 40] }, apart: [D[0]] });
});
test("an open outside its day's range or far from every close is left out; a day that is no session is no price", () => {
  const q = quotesOf(stock("A", [bar(0, 10, 10), [D[1], 12, 11, 10, 10, 1, 0], [D[2], 31, 31, 10, 10, 1, 0], bar(3, 1, 1, 10), ["2026-12-12", 5, 5, 5, 5, 1, 0]])).quotes;
  assert.deepEqual(q, { [D[0]]: [10, 10], [D[1]]: [null, 10], [D[2]]: [null, 10], [D[3]]: [1, 1] });
});
test("a payout told twice counts once", () => {
  assert.deepEqual(payoutsOf(stock("A", [bar(2, 10, 10, 1, 0.5)], { payouts: [[D[1], 0.5], ["2026-12-30", 0.2]] })), [[D[2], 0.5], ["2026-12-30", 0.2]]);
});
test("sessions open at 9:30 in New York in winter and in summer, and ten lie ahead", () => {
  const s = sessionsTo(D[7]);
  assert.deepEqual([s[0].day, s.find((x) => x.day === D[0])!.opens, s.filter((x) => x.day > D[7]).length], ["2026-11-25", `${D[0]}T14:30:00.000Z`, 10]);
  assert.equal(sessionsTo("2027-07-01").find((x) => x.day === "2027-07-01")!.opens, "2027-07-01T13:30:00.000Z");
});
test("the newest day counts only when nearly every stock has its close", () => {
  const prices = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`S${i}`, Object.fromEntries(D.slice(0, i < 5 ? 4 : 3).map((d) => [d, [1, 1] as [number, number]]))]));
  assert.equal(throughOf(prices, D[7]), D[2]);
  assert.equal(throughOf(prices, D[1]), D[1]);
  assert.equal(throughOf({}, D[7]), null);
});
test("a changed ticker is followed; the old one given to another company is taken; back under its own name is not", () => {
  const ev = (day: string, symbol: string, event: string, o: object = {}) => ({ day, symbol, event, ...o });
  assert.deepEqual(changesOf([ev(D[1], "OLD.A", "ticker-change", { to: "NEW" }), ev(D[1], "NEW", "ticker-change", { from: "OLD.A" }), ev(D[3], "OLD.A", "listed", { name: "Other" }), ev(D[1], "BACK", "delisted", { name: "Back Inc" }), ev(D[2], "BACK", "listed", { name: "Back Inc" }),
    ev(D[1], "GONE", "delisted", { name: "Gone Inc" }), ev(D[4], "GONE", "listed", { name: "New Inc" }), ev(D[4], "FRESH", "listed", { name: "Fresh" })]), { renames: [["OLD-A", "NEW", D[1]]], taken: [["OLD-A", D[3]], ["GONE", D[4]]] });
});
test("the end: the session after the last close once settled, else the day it left, and none while it still trades", () => {
  const left = (o: object) => ({ symbol: "A.B", leftOn: D[3], lastDay: D[2], stoppedOn: null, why: null, ...o });
  assert.deepEqual(endsOf([left({}), left({ stoppedOn: D[4], why: "bought" }), left({ lastDay: D[5] }), left({ lastDay: null })]), [["A-B", D[3], null], ["A-B", D[5], "bought"], ["A-B", D[3], null]]);
});
test("picks made after a list left the page are a background list; a window is a pick of its own", () => {
  const l = listOf("best-older")!, w = (day: string, ...names: string[]) => ({ day, at: `${day}T23:00:00.000Z`, names: names.map((s) => [s, 5] as const) });
  const rows = pickRows([[l, [w("2026-12-24", "AAA"), w("2026-12-28", "AAA", "BBB")]]], [{ symbol: "AAA", day: D[0], at: `${D[0]}T23:00:00.000Z`, price: 3 }, { symbol: "AAA", day: D[0], at: `${D[0]}T23:00:00.000Z`, price: 3 }]);
  assert.deepEqual(rows.map((r) => [r.list, r.symbol, r.named]), [["best-older", "AAA", 2], ["best-older (background)", "BBB", 1], ["buying-window", "AAA", 1], ["buying-window", "AAA", 1]]);
});
test("from stored rows to the kept result: rises and falls by the same marks, both programs the same, no price and no average kept", () => {
  const run = (s: string, closes: number[]) => stock(s, closes.map((c, i) => bar(i, i ? closes[i - 1] : c, c)));
  const stocks = [run("UPUP", [10, 10, 11, 13, 13, 13, 13, 13]), run("DOWN", [10, 10, 9, 7.9, 8, 8, 8, 8]), run("CALM", [10, 10, 10, 10, 10, 10, 10, 10]), run("STEP", [10, 10, 10, 20, 20, 20, 20, 20])];
  const rows = [...["UPUP", "DOWN", "CALM", "STEP"].map((s) => pick(s)), pick("CALM", { list: "growers" }), pick("NONE"), pick("CALM", { written: `${D[7]}T23:00:00.000Z`, day: D[7] })];
  const parts = { picks: rows, stocks, events: [], left: [], lastClosed: D[7] }, { input } = buildInput(parts), a = after(input), r = makeResult({ through: input.through, readAt: "", rows, answer: a, unsettled: 1 });
  assert.equal(input.openChecked, true);
  const t = r.lists[0].table[5];
  assert.deepEqual([t.picks, t.n, t.up, t.down, t.neither, t.doubt, t.notBought, t.waiting], [6, 3, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(r.lists.map((l) => [l.list, l.seen]), [["buy", "shown"], ["growers", "background"]]);
  assert.deepEqual(r.picks[0].slice(0, 7), [0, "UPUP", D[0], 1, "followed", D[1], "open"]);
  assert.deepEqual((r.picks[0][15] as unknown[])[1], ["Ou", 30]);
  assert.match(markdown(r.lists, 5), /\| Stock BUY \| shown \| 6 \| 3 \| 1 \| 1 \|/);
  assert.doesNotMatch(JSON.stringify(r).replace("no pass or fail", ""), /average|mean return|passed|failed|we knew/i);
  const settled = buildInput({ ...parts, settled: { real: [{ symbol: "STEP", day: D[3], from: "made up" }], splits: [] } });
  assert.equal(after(settled.input).table.buy[5].up, 2);
  const py = spawnSync("python3", [fileURLToPath(new URL("../../../research/proof/second/after.py", import.meta.url))], { input: JSON.stringify(input), encoding: "utf8" });
  if (py.error) return; // no python here: the stored answers in proof1's test still stand for the second program
  assert.equal(py.status, 0, py.stderr);
  assert.deepEqual(differences(a, JSON.parse(py.stdout)), []);
  assert.equal(differences({ x: [1, null] }, { x: [1.1, "a"] }).length, 2);
});
