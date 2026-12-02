import test from "node:test";
import assert from "node:assert/strict";
import { crowdPick, ourPick, type PickOutcome } from "./econ-pick.ts";

const fed: PickOutcome[] = [
  { label: "Hold", crowd: 0.7, ticker: "F-H", strike: null },
  { label: "Cut 25bps", crowd: 0.28, ticker: "F-C", strike: null },
  { label: "Hike 25bps", crowd: 0.02, ticker: "F-K", strike: null },
];
const cpi: PickOutcome[] = [
  { label: "Above 2.8%", crowd: 0.9, ticker: "C-28", strike: 2.8 },
  { label: "Above 2.9%", crowd: 0.6, ticker: "C-29", strike: 2.9 },
  { label: "Above 3.0%", crowd: 0.3, ticker: "C-30", strike: 3.0 },
];
const src = (chanceFor: string, chance: number, id = "fed-futures") => ({ id, source: "Rate futures", url: "https://example.com/x", chance, chanceFor });

test("crowd pick: favourite of a choice set, middle of a ladder", () => {
  assert.deepEqual(crowdPick(false, fed), { kind: "favorite", label: "Hold", chance: 0.7 });
  const c = crowdPick(true, cpi);
  assert.equal(c?.kind, "middle");
  assert.ok(c && c.kind === "middle" && Math.abs(c.value - 2.9333) < 0.001);
  assert.equal(crowdPick(false, []), null);
});

test("with no outside source the site's pick is the crowd's, and says so", () => {
  const p = ourPick(false, fed, []);
  assert.equal(p?.basis, "crowd");
  assert.equal(p?.label, "Hold");
  assert.equal(p?.agrees, true);
  assert.equal(ourPick(true, cpi, [{ id: "x", source: "s", url: "https://e.com", chance: 0.5, chanceFor: "Something else" }])?.basis, "crowd");
});

test("a source that weighs the outcomes can agree or name a different one", () => {
  const agree = ourPick(false, fed, [src("Hold", 0.8), src("Cut 25bps", 0.2)]);
  assert.equal(agree?.basis, "source");
  assert.equal(agree?.label, "Hold");
  assert.equal(agree?.agrees, true);
  assert.equal(agree?.byTicker["F-C"], 0.2);
  const differ = ourPick(false, fed, [src("hold", 0.4), src("Cut 25bps", 0.6)]);
  assert.equal(differ?.label, "Cut 25bps");
  assert.equal(differ?.chance, 0.6);
  assert.equal(differ?.agrees, false);
});

test("a chance for one long shot alone does not make it the pick", () => {
  const p = ourPick(false, fed, [src("Hike 25bps", 0.05)]);
  assert.equal(p?.label, "Hold");
  assert.equal(p?.basis, "source");
  assert.equal(p?.agrees, true);
  assert.equal(p?.byTicker["F-K"], 0.05);
  assert.equal(p?.partial, true);
  assert.equal(ourPick(true, cpi, [src("Above 2.8%", 0.93, "cleveland")])?.partial, true);
});

test("ladder: the source's own middle, and the rung where it and the crowd split", () => {
  const p = ourPick(true, cpi, [src("Above 2.8%", 0.8, "cleveland"), src("Above 2.9%", 0.4, "cleveland"), src("Above 3.0%", 0.1, "cleveland")]);
  assert.equal(p?.kind, "middle");
  assert.ok(p?.value != null && Math.abs(p.value - 2.875) < 1e-9);
  assert.equal(p?.agrees, false);
  assert.equal(p?.split?.label, "Above 2.9%");
  const same = ourPick(true, cpi, [src("Above 2.8%", 0.95, "cleveland"), src("Above 2.9%", 0.55, "cleveland"), src("Above 3.0%", 0.2, "cleveland")]);
  assert.equal(same?.agrees, true);
  assert.equal(same?.split, null);
});

test("the source speaking on the most outcomes is used; bad chances are ignored", () => {
  const p = ourPick(false, fed, [src("Cut 25bps", 0.9, "one"), src("Hold", 0.75, "two"), src("Cut 25bps", 0.25, "two"), { id: "bad", source: "b", url: "https://e.com", chance: 7, chanceFor: "Hold" }]);
  assert.equal(p?.label, "Hold");
  assert.equal(p?.chance, 0.75);
});
