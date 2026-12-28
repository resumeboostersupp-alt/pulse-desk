import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BARS, CELLS, countCells, fencesOf, readCells, REGISTER_ID, resultOf, unitOf, type Mark, type Tick, type Unit } from "./cells.ts";

const H = 3_600_000;
const at = (s: string) => Date.parse(s);
const mark = (day: string, markedAt: string | null, closesAt: string): Mark => ({ day, markedAt: markedAt ? at(markedAt) : null, closesAt: at(closesAt), category: "Sports" });
const tick = (t: string, bid = 0.6, ask = 0.62, bidSize = 500, askSize = 500): Tick => ({ at: at(t), bid, ask, bidSize, askSize });

test("the cells, bars and id are the registered ones", () => {
  const reg = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string; cells?: string[]; countsFirst?: string }> };
  const e = reg.entries.find((x) => x.id === REGISTER_ID);
  assert.ok(e);
  assert.deepEqual(CELLS.map((c) => c.name), e.cells);
  assert.match(e.countsFirst ?? "", new RegExp(`at least ${BARS.contracts} allowed contracts on at least ${BARS.days} UTC close days`));
});

test("a contract of an open forward test is left out whole, for each test", () => {
  const close = at("2026-12-20T22:00:00Z");
  assert.deepEqual(fencesOf([mark("2026-12-20", "2026-12-20T12:00:00Z", "2026-12-20T22:00:00Z")], [tick("2026-12-20T12:00:00Z")], close, false), []);
  assert.deepEqual(fencesOf([mark("2026-12-19", "2026-12-19T23:59:00Z", "2026-12-20T18:00:00Z")], [], at("2026-12-20T18:00:00Z"), false), ["price bands"], "a mark dated the day before, though written 18 hours before");
  assert.deepEqual(fencesOf([mark("2026-12-03", "2026-12-03T01:00:00Z", "2026-12-05T01:00:00Z")], [], at("2026-12-05T01:00:00Z"), false), ["wide quotes"]);
  assert.deepEqual(fencesOf([], [tick("2026-12-19T23:00:00Z")], close, false), ["late drift"]);
  assert.deepEqual(fencesOf([], [], close, true), ["trade tape"]);
  assert.deepEqual(fencesOf([mark("2026-12-01", null, "2026-12-04T01:00:00Z")], [], at("2026-12-04T01:00:00Z"), false), [], "before any of them began");
});

test("one contract is one unit: its first quote with 100 on offer on both sides, before the close", () => {
  const close = at("2026-12-20T22:00:00Z");
  const u = unitOf("a", "q", "Sports", close, [tick("2026-12-20T14:00:00Z", 0.3, 0.33, 200, 2000), tick("2026-12-20T12:00:00Z", 0.3, 0.32, 99, 500), tick("2026-12-20T13:00:00Z", 0.3, 0.32, 5000, 100)]);
  assert.equal(u?.hours, 9);
  assert.equal(u?.dearYes, false);
  assert.ok(Math.abs((u?.dearPrice ?? 0) - 0.69) < 1e-9);
  assert.equal(u?.size, 100);
  assert.equal(unitOf("a", "q", "Sports", close, [tick("2026-12-20T22:00:00Z")]), null, "not at or after the close");
  assert.equal(unitOf("a", "q", "Sports", close, [{ ...tick("2026-12-20T12:00:00Z"), bidSize: null }]), null, "no size, no unit");
});

test("the price paid is the ask with the fee, never the middle", () => {
  const u: Unit = { id: "a", question: "q", closeDay: "2026-12-20", family: "Sports", hours: 5, dearYes: true, dearPrice: 0.61, size: 100, bid: 0.6, ask: 0.62 };
  const fee = (p: number) => Math.ceil(7 * p * (1 - p) * 100 - 1e-9) / 100 / 100;
  assert.ok(Math.abs(resultOf(u, "dearer", true) - (1 - 0.62 - fee(0.62))) < 1e-9);
  assert.ok(Math.abs(resultOf(u, "cheaper", true) - (0 - 0.4 - fee(0.4))) < 1e-9);
  assert.ok(Math.abs(resultOf(u, "cheaper", false) - (1 - 0.4 - fee(0.4))) < 1e-9);
});

/** Made-up contracts, `perDay` a day over `days` days, all Sports; `won(i)` says whether the dearer side won. */
function made(days: number, perDay: number, won: (day: number, i: number) => boolean) {
  const units: Unit[] = [];
  const yes = new Map<string, boolean>();
  for (let d = 0; d < days; d++)
    for (let i = 0; i < perDay; i++) {
      const id = `${d}-${i}`;
      units.push({ id, question: id, closeDay: new Date(at("2026-12-01T00:00:00Z") + d * 24 * H).toISOString().slice(0, 10), family: "Sports", hours: 5, dearYes: true, dearPrice: 0.61, size: 500, bid: 0.6, ask: 0.62 });
      yes.set(id, won(d, i));
    }
  return { units, yesOf: (id: string) => yes.get(id) === true };
}

test("a cell short of 300 contracts or 30 days never has an outcome read", () => {
  const forbidden = () => { throw new Error("an outcome was read"); };
  for (const [days, perDay] of [[29, 50], [40, 7]] as const) {
    const { units } = made(days, perDay, () => true);
    assert.ok(countCells(units).every((c) => !c.open));
    assert.ok(readCells(units, forbidden).every((r) => r.word === "TOO FEW TO TELL" && r.p === 1 && r.find === null));
  }
});

test("a real gap survives, a fair price does not, and a gap that ends is found but not confirmed", () => {
  const word = (won: (d: number, i: number) => boolean) => {
    const { units, yesOf } = made(40, 50, won);
    return readCells(units, yesOf).find((r) => r.cell === "family Sports");
  };
  assert.equal(word((d, i) => i < 38 + (d % 5))?.word, "SURVIVES");
  assert.equal(word((d, i) => i < 28 + (d % 5))?.word, "NOT CARRIED");
  const ended = word((d, i) => i < (d < 24 ? 38 : 28) + (d % 5));
  assert.equal(ended?.word, "DID NOT SURVIVE");
  assert.ok((ended?.find ?? 0) > 0 && (ended?.check ?? 0) < 0);
});
