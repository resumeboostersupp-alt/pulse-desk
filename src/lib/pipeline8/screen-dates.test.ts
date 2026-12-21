// pipeline8: which contract a commodity's headline price is, why a missing session cannot be filled, and the day an analysts' target was read.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { headlineContract } from "../commodity-overview.ts";
import { gapFills, type StoredClose } from "../pipeline7/scan-repair.ts";

// Brent on 2026-12-18, as the Commodities tab held it.
const BRENT = [{ label: "Feb 2027", price: 90.02, date: "2026-12-18" }, { label: "Mar 2027", price: 87.8, date: "2026-12-18" }, { label: "Apr 2027", price: 86.1, date: "2026-12-18" }];

test("headlineContract: Brent's 87.80 is the March contract, not the curve's February", () => {
  assert.equal(headlineContract(BRENT, 87.8, "2026-12-18"), "Mar 2027");
  assert.equal(headlineContract(BRENT, 87.80000305175781, "2026-12-18"), "Mar 2027");
});

test("headlineContract: nothing is named when it is the curve's own first month, another day's price, no match or two matches", () => {
  assert.equal(headlineContract(BRENT, 90.02, "2026-12-18"), null);
  assert.equal(headlineContract(BRENT, 87.8, "2026-12-17"), null);
  assert.equal(headlineContract(BRENT, 88.4, "2026-12-18"), null);
  assert.equal(headlineContract([...BRENT, { label: "May 2027", price: 87.8, date: "2026-12-18" }], 87.8, "2026-12-18"), null);
  assert.equal(headlineContract(null, 87.8, "2026-12-18"), null);
});

test("gapFills: a session with no Marketstack bar says whether it is before, after or inside what is stored", () => {
  const days = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
  const kept: StoredClose[] = days.filter((d) => !["2026-12-02", "2026-12-08", "2026-12-10"].includes(d)).map((day) => ({ day, close: 10, factor: 1 }));
  const left = (ms: Array<[string, number]>) => gapFills(kept, new Map(ms), new Set(days)).left.map((l) => [l.day, l.why]);
  assert.deepEqual(left([["2026-12-07", 10], ["2026-12-09", 10]]), [
    ["2026-12-02", "before Marketstack's first stored bar for this stock"], ["2026-12-08", "Marketstack's stored bars skip this session"], ["2026-12-10", "after Marketstack's newest stored bar for this stock"]]);
  assert.deepEqual(new Set(left([]).map((l) => l[1])), new Set(["Marketstack holds no bar for this stock yet"]));
});

test("the analysts' target says the day it was read, the coin page dates OKX's account ratio, and the commodity card names the contract", () => {
  assert.match(readFileSync(new URL("../../components/price-target.tsx", import.meta.url), "utf8"), /Source: Nasdaq, read \{analyst\.readAt\.slice\(0, 10\)\}/);
  assert.match(readFileSync(new URL("../../components/coin-desk.tsx", import.meta.url), "utf8"), /<Src feed=\{v\.positioning\}/);
  assert.match(readFileSync(new URL("../../components/commodities.tsx", import.meta.url), "utf8"), /headlineContract\(x\.curve\?\.points/);
});
