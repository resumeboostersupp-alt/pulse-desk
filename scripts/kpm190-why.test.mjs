// kpm190 (register 2027-01-01-kpm190-long-shots-why-read): the kept figures agree with card13's, with each other and with what the
// Tests list says. Kept files and made-up rows only. No clock, no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { chance, lead, nightly, stat, tenths } from "../research/kpm190/sums.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8"), json = (p) => JSON.parse(read(p));
const ID = "2027-01-01-kpm190-long-shots-why-read";
const why = json("research/kpm190/why.json"), made = json("research/kpm190/made.json"), power = json("research/kpm190/power.json"), card13 = json("research/card13/judge.json");

test("the picks are card13's own: the same number and the same mean in each of the three months", () => {
  const was = card13.beside.parts["long-shot"].byMonth, months = ["2025-01", "2025-02", "2025-03"];
  assert.equal(why.sameAsCard13.longShots, months.reduce((a, m) => a + was[m].n, 0));
  for (const m of months) assert.equal(why.sameAsCard13.byMonth[m], was[m].mean, m);
  assert.equal(why.sameAsCard13.others, months.reduce((a, m) => a + card13.beside.parts.high.byMonth[m].n, 0));
});

test("only days from January to March 2025 were read, and the script keeps no other line", () => {
  assert.deepEqual(why.days, ["2025-01-01", "2025-03-31"]);
  const script = read("research/kpm190/why.mjs");
  assert.ok(script.includes('FROM = "2025-01-01", TO = "2025-03-31"'));
  assert.equal(script.match(/inDays\(/g).length, 3, "the middles, the readings and the contracts; endings and trades follow the contracts kept");
});

test("the mend as registered: w from the older half is under 0.05, so no pick stays", () => {
  assert.equal(why.mend.w, why.q2.older.w);
  assert.ok(why.mend.w < 0.05);
  for (const half of Object.values(why.mend.half)) assert.equal(half.mended.n, 0);
  assert.equal(why.mend.half.older.asIs.n + why.mend.half.newer.asIs.n, why.q1.picks.n);
});

test("no other fault explains a quarter of the gap", () => {
  const p = why.q3.picksSaid, gap = p.asIs - why.q1.picks.came;
  for (const [k, v] of Object.entries(p)) assert.ok(Math.abs(v - p.asIs) < gap / 4, k);
});

test("made-up nights: an honest chance looks at least twice too high once the long shots are picked", () => {
  for (const m of made) {
    assert.ok(m.worstTenthOnFixedRanges < 0.01, "honest by construction");
    assert.ok(m.said / m.came > 2, JSON.stringify(m));
    if (!m.weKnowSomethingOfOurOwn) assert.ok(Math.abs(m.came - m.cost) < 0.01, "nothing of our own: a pick comes true as often as it costs");
  }
});

test("the dates follow from card13's printed error, and none lies in 2027", () => {
  const all = card13.parts["long-shot"].all, spread = all.se * Math.sqrt(all.days);
  assert.equal(power.rows.length, 12);
  for (const r of power.rows) {
    const z = r.bar.includes("3.66") ? 3.66 : 2.5;
    assert.equal(r.nightsWithABet, Math.ceil((((z + 0.8416) * spread) / (r.cents / 100)) ** 2));
    assert.ok(r.lastNight > "2028-01-01", r.lastNight);
  }
});

test("the sums on made-up rows", () => {
  const l = [{ day: "a", p: 0.4, price: 0.1, won: 1 }, { day: "a", p: 0.4, price: 0.1, won: 0 }, { day: "b", p: 0.4, price: 0.1, won: 0 }, { day: "c", p: 0.4, price: 0.1, won: 0 }];
  assert.equal(lead(l).w, 0.5); // a quarter came true: 15 over the price, of the 30 we said
  assert.equal(stat(l, (s) => s.won - s.price).mean, 0.15);
  assert.equal(nightly(l, (s) => s.won - s.price).mean, 0.066667); // nights weigh the same: 40, -10, -10
  assert.ok(Math.abs(chance(50, 2, -Infinity, 47) + chance(50, 2, 48, 52) + chance(50, 2, 53, Infinity) - 1) < 1e-12);
  assert.deepEqual(tenths([{ p: 1, y: 1 }])[9], { tenth: 9, rows: 1, said: 1, came: 1 });
});

test("the entry asked for a live record only if it could answer; none was entered, and the Tests list says so", () => {
  const ids = json("research/register.json").entries.map((e) => e.id).filter((id) => id.includes("-kpm190-"));
  assert.deepEqual(ids, [ID]);
  const row = read("src/lib/test-ledger.ts").split("\n").find((x) => x.startsWith(`  "${ID}"`));
  for (const s of ["107", "37 in 100", "16 came true", "no bet"]) assert.ok(row.includes(s), s);
});
