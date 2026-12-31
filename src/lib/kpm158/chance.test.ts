// kpm158: the two programs of our own coin chance agree, and the chance behaves as a chance. Made-up prices only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { groupOf, HOUR, ownChance, pastOf, VERSION, type Band } from "./chance.ts";
import { secondProgram } from "./chance-b.ts";
import { CHOSEN, FITTED, SHOWN } from "./fitted.ts";
import { coinsOwnHistory as H } from "./history-results.ts";
import { FORWARD, HISTORY_ENTRY } from "./ids.ts";

const AT = Date.parse("2027-01-12T09:37:00Z");
/** Half-hourly prices for 31 days, with holes, from a fixed row of numbers. */
function prices(seed: number, holes: number, vol = 0.004) {
  let s = seed, x = 60000;
  const u = () => (s = (s * 48271) % 2147483647) / 2147483647, out: Array<{ at: number; price: number }> = [];
  for (let k = 62 * 24; k >= 0; k--) { x *= Math.exp(vol * Math.sqrt(-2 * Math.log(u())) * Math.cos(6.283185307 * u())); if (k === 0 || u() >= holes) out.push({ at: AT - k * 30 * 60_000 - (k ? Math.floor(u() * 6) * 60_000 : 0), price: x }); }
  return { pts: out, last: x };
}

test("two programs that share only the frozen numbers agree to 0.0005 on over 4,000 made-up cases", () => {
  let n = 0, worst = 0, none = 0;
  for (let k = 0; k < 20; k++) {
    const { pts, last } = prices(11 + k * 7, (k % 4) * 0.1, 0.002 + (k % 5) * 0.002), past = pastOf(pts)!, second = secondProgram(pts, FITTED);
    assert.equal(past.at, AT);
    const held = [30, 61, 90, 185, 360, 365, 725, 1440, 1445, 2885, 4320, 4325, 5760, 7205, 10080, 10081, 14000];
    for (const min of held) for (const pct of [-12, -4, -1.5, -0.5, 0, 0.4, 1.7, 5, 11]) for (const kind of [0, 1]) {
      const lo = last * (1 + pct / 100), band: Band = kind === 0 ? { lo, hi: null } : { lo, hi: lo * 1.012 }, end = AT + min * 60_000;
      const a = ownChance(CHOSEN, band, past, end, FITTED);
      const b = second(band.lo, band.hi, end);
      n++;
      assert.equal(a == null, b == null, `${min} min`);
      if (a && b != null) worst = Math.max(worst, Math.abs(a.p - b)); else none++;
    }
  }
  assert.ok(n >= 4000 && none > 0 && worst < 0.0005, `${n} cases, ${none} without, ${worst}`);
});

test("above and below add to one, a higher level is never likelier, ranges split it, and the range holds the chance", () => {
  const { pts, last } = prices(5, 0.05), past = pastOf(pts)!, end = AT + 13 * HOUR, of = (b: Band) => ownChance(CHOSEN, b, past, end, FITTED)!;
  assert.ok(Math.abs(of({ lo: last, hi: null }).p + of({ lo: null, hi: last }).p - 1) < 1e-9);
  assert.ok(Math.abs(of({ lo: last, hi: null }).p - 0.5) < 1e-9, "at the price itself it is even");
  let before = 1;
  for (let k = -12; k <= 12; k++) { const c = of({ lo: last * (1 + k / 100), hi: null }); assert.ok(c.p <= before + 1e-12); before = c.p; assert.ok(c.low <= c.p - 0.03 + 1e-9 || c.low === 0); assert.ok(c.high >= c.p + 0.03 - 1e-9 || c.high === 1); }
  const parts = of({ lo: null, hi: last * 0.98 }).p + of({ lo: last * 0.98, hi: last * 1.02 }).p + of({ lo: last * 1.02, hi: null }).p;
  assert.ok(Math.abs(parts - 1) < 1e-9);
  // A calm day behind gives a smaller chance of a far level than a wild one.
  const calm = pts.map((x, i) => ({ ...x, price: i > pts.length - 50 ? last * (1 + (i % 2) * 1e-4) : x.price })), quiet = pastOf([...calm.slice(0, -1), { at: AT, price: last }])!;
  assert.ok(ownChance(CHOSEN, { lo: last * 1.04, hi: null }, quiet, end, FITTED)!.p < of({ lo: last * 1.04, hi: null }).p);
});

test("no chance when it cannot be worked out", () => {
  const { pts, last } = prices(5, 0), past = pastOf(pts)!, b = { lo: last, hi: null };
  assert.equal(pastOf([]), null);
  assert.equal(ownChance(CHOSEN, b, past, AT + 59 * 60_000, FITTED), null, "under an hour");
  assert.equal(ownChance(CHOSEN, b, past, AT + 169 * HOUR, FITTED), null, "over a week");
  assert.equal(ownChance(CHOSEN, { lo: null, hi: null }, past, AT + 9 * HOUR, FITTED), null);
  assert.equal(ownChance(CHOSEN, { lo: 5, hi: 5 }, past, AT + 9 * HOUR, FITTED), null);
  assert.equal(ownChance(CHOSEN, b, pastOf(pts.slice(-300))!, AT + 9 * HOUR, FITTED), null, "six days of prices");
  assert.equal(ownChance(CHOSEN, b, pastOf([...pts.slice(0, -40), pts[pts.length - 1]])!, AT + 9 * HOUR, FITTED), null, "the last day is missing");
  assert.deepEqual([0.9, 1, 6, 6.1, 24, 24.1, 72, 72.1, 168, 168.1].map(groupOf), [-1, 0, 0, 1, 1, 2, 2, 3, 3, -1]);
});

test("the frozen numbers and the stored result go together, as registered", () => {
  const entries = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, any>> }).entries, of = (id: string) => entries.find((e) => e.id === id)!;
  assert.equal(H.registerId, HISTORY_ENTRY);
  assert.equal(CHOSEN, H.chosen);
  assert.deepEqual([...SHOWN], H.keptAside.groups.map((g) => g.calibrated && H.keptAside.notWorse));
  assert.ok(of(HISTORY_ENTRY).chosen.includes(`'${VERSION}'`) && of(FORWARD.id).chance.includes(`'${VERSION}'`));
  assert.deepEqual(of(FORWARD.id).sequential, FORWARD.sequential);
  assert.equal(FITTED.week.length, 168);
  assert.ok(Math.abs(FITTED.week.reduce((a, b) => a + b, 0) / 168 - 1) < 1e-3);
  // The verdict words follow from the figures by the entry's bars.
  const k = H.keptAside, bars = [1, 2, 3, 4, 5];
  assert.equal(k.better, k.whole.gain > 0 && k.whole.t >= 2 && k.halves.every((h) => h.gain > 0) && k.coins.every((c) => c.gain > 0) && k.brier.gain >= 0);
  for (const g of k.groups) assert.equal(g.calibrated, g.bands.filter((b) => b.enough).length >= 3 && g.bands.every((b, i) => !b.enough || Math.abs(b.off) <= bars[i]));
});
