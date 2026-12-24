import test from "node:test";
import assert from "node:assert/strict";
import { OWN_PICK_LINE, PRICE_PICK, SAY, differsYesNo, ownCallWord, sayFor, stackRanges, stackYesNo, topRange, weatherShownPick } from "./stack.ts";

test("at weight 0 the mix is exactly the crowd's chance; each page shows the site's own call", () => {
  assert.equal(stackYesNo(0.62, 0.2, 0), 0.62);
  assert.equal(stackYesNo(0.62, null, 0.4), 0.62);
  assert.deepEqual(stackRanges([0.5, 0.3, 0.2], [0.1, 0.1, 0.8], 0), [0.5, 0.3, 0.2]);
  for (const [group, s] of Object.entries(SAY)) assert.equal(s.b, PRICE_PICK[group] ? 0 : 1, `${group}: our pick is the site's own call (amendment 1) except where the owner chose the price`);
});

test("a weight moves the chance part of the way, and all the way at 1", () => {
  const half = stackYesNo(0.6, 0.2, 0.5);
  assert.ok(half < 0.6 && half > 0.2);
  assert.ok(Math.abs(stackYesNo(0.6, 0.2, 1) - 0.2) < 1e-9);
  const r = stackRanges([0.5, 0.3, 0.2], [0.1, 0.1, 0.8], 0.5);
  assert.ok(Math.abs(r.reduce((a, x) => a + x, 0) - 1) < 1e-9);
  assert.ok(r[2] > 0.2 && r[0] < 0.5);
});

test("a pick is named as different only past the registered margins", () => {
  assert.equal(differsYesNo(0.52, 0.49), false);
  assert.equal(differsYesNo(0.52, 0.44), true);
  assert.equal(differsYesNo(0.7, 0.6), false);
  assert.deepEqual(topRange([0.4, 0.38, 0.22], [0.39, 0.4, 0.21]), { crowdTop: 0, shownTop: 0 });
  assert.deepEqual(topRange([0.4, 0.38, 0.22], [0.35, 0.45, 0.2]), { crowdTop: 0, shownTop: 1 });
});

test("owner 2026-12-24 (weak3): every page's pick is the site's own call again, Weather included", () => {
  assert.deepEqual(sayFor("Weather"), { b: 1, test: "owner decision, 2026-12-24: our own forecast", since: "2026-12-24" });
  for (const g of ["Weather", "Props", "Economy", "Politics", "NFL"]) assert.equal(sayFor(g).b, 1, g);
  assert.deepEqual(PRICE_PICK, {});
  // At b = 1 the stacked chance is our own whatever the price says.
  assert.ok(Math.abs(stackYesNo(0.31, 0.9, sayFor("Weather").b) - 0.9) < 1e-9);
  assert.equal(OWN_PICK_LINE.Weather, "Our pick is our own forecast; live it has been less accurate than the price (Brier 0.125 vs 0.101) - we are working to improve it");
  assert.equal(ownCallWord("Weather"), "our pick");
  assert.equal(ownCallWord("Props"), "our pick");
});

test("owner 2026-12-24 (weak3): the Weather card's pick is our forecast's range, outlined when it differs, the price beside it", () => {
  const pct = (p: number) => `${Math.round(p * 100)}%`;
  const crowd = { label: "40° to 41°", crowd: 0.42 };
  const differ = weatherShownPick(crowd, { label: "42° to 43°", ours: 0.37 }, false, pct);
  assert.equal(differ.ours, "42° to 43°");
  assert.equal(differ.differs, true);
  assert.equal(differ.oursSub, "37% by our corrected three-model forecast; the price's range is 40° to 41°, 42%");
  assert.equal(differ.note, OWN_PICK_LINE.Weather);
  const same = weatherShownPick(crowd, { label: "40° to 41°", ours: 0.5 }, false, pct);
  assert.equal(same.ours, "40° to 41°");
  assert.equal(same.differs, false);
  assert.equal(weatherShownPick(crowd, null, false, pct).oursSub, "the crowd's: we have no forecast for this day");
  const settled = weatherShownPick(crowd, { label: "42° to 43°", ours: 0.37 }, true, pct);
  assert.equal(settled.ours, "40° to 41°");
  assert.equal(settled.note, null);
});

test("owner 2026-12-24 (weak3): the Weather page shows our own pick and still shows our forecast and the price", async () => {
  const { readFileSync } = await import("node:fs");
  const desk = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(desk, /weatherShownPick\(crowdTop, oursTop\?\.ours != null/);
  assert.match(desk, /Our pick below is still our own forecast/);
  assert.doesNotMatch(desk, /follows the exchange price/);
  assert.match(desk, /crowdSub=\{`\$\{crowdPct\(crowdTop\.crowd\)\} at today's prices`\}/);
  // The forecast stays on the card: its centre line and the table's "Ours" column.
  assert.match(desk, /ours \{temp\(forecast\.center\)\}/);
  assert.match(desk, /row\.ours == null \? "—" : crowdPct\(row\.ours\)/);
});
