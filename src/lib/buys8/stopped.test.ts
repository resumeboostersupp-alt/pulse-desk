// buys8: what is kept of a listing after it leaves, and why it left (rule endings-v1).
//   node --experimental-strip-types --test src/lib/buys8/stopped.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import * as K from "./stopped.ts";

const day = (n: number) => K.plusDays("2026-12-14", n);
const LEFT = "2026-12-14";
const acc = (n: number) => `0000000001-26-${String(n).padStart(6, "0")}`;
const f = (form: string, off: number, items = "", n = off + 500): K.Filing => [form, day(off), items, acc(n)];
const why = (filings: K.Filing[], o: { name?: string; flag?: string } = {}) => K.endingOf({ name: o.name ?? "Acme Tools Inc.", flag: o.flag ?? "", leftOn: LEFT, filings }).ending;

test("why a company left: the registered order, first match wins", () => {
  assert.equal(why([f("8-K", -40, "1.03,9.01"), f("8-K", 0, "2.01,3.01,5.01")]), "bankrupt", "bankruptcy comes before a sale");
  assert.equal(why([], { flag: "DQ" }), "bankrupt");
  assert.equal(why([f("8-K", 0, "2.01,3.01,3.03,5.01")]), "bought");
  assert.equal(why([f("8-K", 0, "2.01,3.01")]), "bought", "a sale completed and a delisting in one report");
  assert.equal(why([f("8-K", 0, "2.01")]), "none", "buying something is not being bought");
  assert.equal(why([f("8-K", -200, "5.01")]), "none", "a change of control long before is not the ending");
  assert.equal(why([f("DEFM14A", -60), f("25-NSE", 0)]), "bought");
  assert.equal(why([f("DEFM14A", -60)]), "none", "a merger vote alone does not say it closed");
  assert.equal(why([f("8-K", -90, "3.01"), f("25-NSE", 0)]), "notice");
  assert.equal(why([f("8-K", -5, "3.01"), f("25", 0)]), "dark", "the notice of its own withdrawal, days before, is not an exchange notice");
  assert.equal(why([], { flag: "D" }), "notice");
  assert.equal(why([f("15-12G", 12)]), "dark");
  assert.equal(why([f("25-NSE", 1)], { name: "Harbor Acquisition Corp. II" }), "blank-check");
  assert.equal(why([]), "none");
  assert.equal(why([f("25-NSE", 200)]), "none", "a filing outside the window is not read");
});

test("only the forms the rule reads are kept, once an accession", () => {
  const got = K.endingFilings([f("4", -3), f("8-K", -3, "7.01"), f("8-K", -2, "3.01", 7), f("8-K", -2, "3.01", 7), f("25-NSE", 0)], LEFT);
  assert.deepEqual(got.map((x) => x[0]), ["8-K", "25-NSE"]);
  const list = { filings: { recent: { form: ["25-NSE", "4", "8-K"], filingDate: [day(0), day(0), "bad"], items: ["", "", "5.01"], accessionNumber: [acc(1), acc(2), acc(3)] } } };
  assert.deepEqual(K.filingsOfList(list, LEFT), [["25-NSE", day(0), "", acc(1)]]);
  assert.deepEqual(K.filingsOfList(null, LEFT), []);
});

const C = (from: number, closes: number[], store: K.Closes["store"] = "pack"): K.Closes => ({ d: closes.map((_, i) => day(from + i)), c: closes, v: closes.map(() => 100), basis: store === "pack" ? "as stored" : "adjusted", store });

test("a ticker given to another company never touches the kept closes", () => {
  const mine = C(-3, [10, 11, 12]);
  assert.equal(K.replaces(null, mine), true);
  assert.equal(K.replaces(mine, C(-3, [10, 11, 12, 12.5])), true, "one more close of the same company");
  assert.equal(K.replaces(mine, C(-3, [10, 11])), false, "shorter");
  assert.equal(K.replaces(mine, C(-3, [50, 51, 52, 53])), false, "another company's past under the same ticker");
  assert.equal(K.replaces(mine, C(5, [50, 51])), false);
  assert.equal(K.replaces(mine, null), false);
  assert.equal(K.bestCloses([C(-3, [10, 11, 12]), C(-3, [10, 11, 12, 13], "daily")], null)!.store, "daily", "the one that reaches further");
  assert.deepEqual(K.bestCloses([C(-3, [10, 11, 12])], day(-1))!.c, [10, 11], "nothing from the newcomer's first day on");
  assert.equal(K.bestCloses([null, null], null), null);
});

test("back under its own name is not stopped; another name's first day is the cut", () => {
  assert.deepEqual(K.afterLeaving("Acme Inc.", LEFT, [{ day: day(3), name: "ACME  Inc." }]), { backOn: day(3), cut: null });
  assert.deepEqual(K.afterLeaving("Acme Inc.", LEFT, [{ day: day(-3), name: "Acme Inc." }, { day: day(9), name: "Other Corp" }]), { backOn: null, cut: day(9) });
  assert.deepEqual(K.afterLeaving("Acme Inc.", LEFT, []), { backOn: null, cut: null });
});

test("the stopped-on day is set once 45 days bring no new close, or at once when the ticker is reused", () => {
  const o = { leftOn: LEFT, lastDay: day(-1), backOn: null, cut: null };
  assert.deepEqual(K.settle({ ...o, today: day(45) }), { settled: false, stoppedOn: null });
  assert.deepEqual(K.settle({ ...o, today: day(46) }), { settled: true, stoppedOn: day(-1) });
  assert.deepEqual(K.settle({ ...o, lastDay: day(30), today: day(46) }), { settled: false, stoppedOn: null }, "still trading over the counter");
  assert.deepEqual(K.settle({ ...o, cut: day(5), today: day(6) }), { settled: true, stoppedOn: day(-1) });
  assert.deepEqual(K.settle({ ...o, backOn: day(2), today: day(99) }), { settled: true, stoppedOn: null });
});

test("no share of bad endings under 20 explained companies; blank checks and unexplained ones stay out of it", () => {
  const few = K.mixOf(["bought", "bankrupt", "none", "blank-check"]);
  assert.deepEqual([few.companies, few.explained, few.bad, few.badShare], [4, 2, 1, null]);
  const m = K.mixOf([...Array(15).fill("bought"), ...Array(3).fill("notice"), "dark", "bankrupt", ...Array(40).fill("none")] as K.Ending[]);
  assert.equal(m.explained, 20);
  assert.equal(m.badShare, 0.25);
  assert.ok(m.low! > 0.1 && m.low! < 0.25 && m.high! > 0.25 && m.high! < 0.5);
});
