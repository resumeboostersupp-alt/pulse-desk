// buytest2: the 19 cautions, the stored check of the bench, and what may not be in a public file.
//   node --experimental-strip-types --test src/lib/buytest/cautions.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CANNOT, tell, twice } from "../../../scripts/buytest2-cautions.mjs";
import { ID, lines, registered } from "../../../scripts/buytest2-worlds.mjs";
import { cautionFor, cautionLine, CAUTIONS } from "./cautions.ts";
import { calendar, made } from "./worlds.ts";
import type { World } from "./bench.ts";

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8"), json = (p: string) => JSON.parse(read(p));

test("exactly the 19 marked tests have a caution, and every other test has none", () => {
  const all = json("research/buytest/open-buy-tests.json").tests as Array<{ id: string; matters: string }>;
  assert.deepEqual(Object.keys(CAUTIONS).sort(), all.filter((x) => x.matters === "big").map((x) => x.id).sort());
  assert.equal(Object.keys(CAUTIONS).length, 19);
  for (const x of all) assert.equal(cautionFor(x.id) != null, x.matters === "big", x.id);
  assert.equal(cautionFor("toString"), null);
  for (const id of Object.keys(CANNOT)) assert.ok(CAUTIONS[id].cannot, id);
});

test("each line is one or two short sentences with the stored figure, and the file says nothing of how trades did", () => {
  for (const c of Object.values(CAUTIONS)) { const s = cautionLine(c); assert.ok(s.length < 300 && !/undefined|NaN|null/.test(s), s); }
  assert.match(cautionFor("2026-12-02-cheap-growth-forward") as string, /about 25 points better.*best price in the window/);
  assert.match(cautionFor("2026-12-07-cheap-accel-forward") as string, /about 13 to 25 points better/);
  assert.match(cautionFor("2026-12-22-ratings6-lag-short-forward") as string, /under 1 point better.*cost of trading/);
  assert.ok(!/"(mean|before|after|spy|overSpy|share)"/.test(read("research/buytest/round2-cautions.json")));
});

test("a trade priced twice: the start, the cost and the way out add up, and a short turns the start round", () => {
  const T = 40, c = Array.from({ length: T }, (_, t) => (t < 20 ? 100 : t === 25 ? 150 : 110)), o = c.map((x) => x), one = new Array<number>(T).fill(100);
  const w: World = { ...calendar("2025-01-06", T), asOf: T - 1, spy: "SPY", cash: null, names: new Map([["SPY", made(one, one, { kind: "fund", sector: null, shares: 1e8 })], ["A", made(o, c)]]) };
  const r = twice(w, "A", 19, { hold: 10, best: true, cost: () => 0 });
  assert.ok(r); // 100 to 150 at best, against 110 bought and 110 sold
  assert.ok(Math.abs(r.start - 0.1) < 1e-9 && Math.abs(r.wayOut - 0.4) < 1e-9 && Math.abs(r.cost - 0.0049875) < 1e-6 && Math.abs(r.all - r.start - r.cost - r.wayOut) < 1e-12);
  assert.ok(Math.abs((twice(w, "A", 19, { hold: 10, short: true, cost: () => 0 }) as { start: number }).start + 0.1) < 1e-9);
  assert.equal(tell([r]).points, 50.5);
});

test("the stored check is the registered one, and its lines follow from its figures", () => {
  const r = json("research/buytest/round2.json"), first = json("research/buytest/round2-first.json"), e = registered();
  assert.equal(r.registerId, ID); assert.equal(first.registerId, "2026-12-30-buytest2-bench-check");
  assert.deepEqual(lines(r.parts, e.stated, r.twoPrograms), r.lines); assert.deepEqual(lines(first.parts, e.stated, first.twoPrograms), first.lines);
  assert.ok(r.lines.noLead && r.lines.agree && r.lines.found.every((x: { holds: boolean }) => x.holds));
  assert.equal(first.lines.agree, false, "the first run stays as it was: it did not pass");
  assert.ok(r.parts.length === 13 && r.parts.every((p: { runs: number }) => p.runs === 1000));
  for (const x of Object.values(r.judgedAgain) as Array<{ verdict: string; twoPrograms: { different: number } }>) { assert.equal(x.twoPrograms.different, 0); assert.match(x.verdict, /did not pass \(unchanged\)/); }
});

test("nothing about how good a paid price service is stands in this round's files", () => {
  assert.ok(!("asked" in json("research/buytest/round2.json").judgedAgain.results) && !JSON.stringify(json("research/buytest/round2.json").judgedAgain.results).includes("refused"));
});
