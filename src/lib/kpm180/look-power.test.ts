// kpm180: the bar a new result really meets, and the rule that a new test with several looks is planned with it.
//
// A NEW ENTRY of the register with more than one look (registered from 1 January 2027 on) carries `lookPower`:
//   "lookPower": { "plan": { "from": day, "perDay": cases a day, "tie": 0 to 1, "spread": dollars }, "registerP": p, "rows": [ ... ] }
// `registerP` is printed by scripts/kpm180-bar.mjs; `rows` is lookPower(design, plan, registerP) of ./look-power.ts. The test below
// works the rows out again, and asks that the first look stays small enough for a later one to pass, or that the entry says
// "laterLooksCannotPass": true in so many words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { seqEntries } from "../algo11/params.ts";
import { bhOfFirst } from "../algo7/looks.ts";
import { designOf } from "../bp7/sequential.ts";
import { firstLookCeiling, lookPower, registerP, zOf, type LookRow, type Plan } from "./look-power.ts";

const OTHERS = [1e-9, ...Array.from({ length: 792 }, (_, i) => (i + 1) / 793)], P = registerP(OTHERS), WX = designOf(seqEntries.feesWeather);
type New = { id: string; registered: string; sequential?: { checkpoints: unknown[] }; lookPower?: { plan: Plan; registerP: number; rows: LookRow[] }; laterLooksCannotPass?: boolean };
/** What is wrong with an entry's plan; null when nothing is. */
function wrong(e: New): string | null {
  if (!e.sequential || e.sequential.checkpoints.length < 2 || e.registered < "2027-01-01") return null;
  if (!e.lookPower) return "no lookPower: work it out with src/lib/kpm180/look-power.ts (the head of look-power.test.ts says how)";
  const d = designOf(e), { plan, registerP: p, rows } = e.lookPower, again = lookPower(d, plan, p);
  if (p > 0.0002) return `registerP ${p} is easier than the register was on 31 December 2026`;
  if (again.length !== rows.length || again.some((r, i) => r.date !== rows[i].date || (r.needs == null) !== (rows[i].needs == null) || Math.abs((r.needs ?? 0) - (rows[i].needs ?? 0)) > 0.02 || Math.abs((r.cents ?? 0) - (rows[i].cents ?? 0)) > 0.2)) return "its rows are not what lookPower gives";
  // Half as many rows again as planned: the register's older entries got more rows than they expected, and lost their later looks by it.
  const first = again.find((r) => r.bound != null), generous = 1.5 * (first?.rows ?? 0);
  if (!e.laterLooksCannotPass && generous > firstLookCeiling(d, p)) return `its first look may hold ${generous} rows, over the ${firstLookCeiling(d, p)} that leave a later look able to pass: plan more rows, or say laterLooksCannotPass`;
  return null;
}

test("the register's bar is worked out, not remembered: near 3.7 for the register of 31 December 2026, harder as it grows", () => {
  assert.ok(bhOfFirst([P, ...OTHERS]) <= 0.05 && bhOfFirst([P * 1.01, ...OTHERS]) > 0.05);
  assert.ok(zOf(P) > 3.6 && zOf(P) < 3.7, String(zOf(P)));
  assert.ok(registerP([...OTHERS, ...OTHERS.slice(1)]) < P);
  assert.ok(registerP([]) > 0.049);
});

test("temperatures: at the counted rate the first look is the only one that can pass; with few rows the second still can", () => {
  const at = (perDay: number) => lookPower(WX, { from: "2026-12-29", perDay, tie: 0.0067, spread: 0.469 }, P);
  const now = at(41);
  assert.deepEqual(now.map((r) => r.needs != null), [true, false, false]);
  assert.ok(now[0].cents! > 3.7 && now[0].cents! < 4.1, String(now[0].cents));
  assert.match(now[1].why!, /it cannot pass/);
  assert.deepEqual(at(25).map((r) => r.needs != null).slice(0, 2), [true, true]);
  assert.match(at(10)[0].why!, /short of its rows/);
  assert.ok(firstLookCeiling(WX, P) > 2500 && firstLookCeiling(WX, P) < 3700, String(firstLookCeiling(WX, P)));
});

test("every new entry with several looks carries its own sum, and the sum is right", () => {
  const entries = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries as New[];
  assert.deepEqual(entries.flatMap((e) => { const w = wrong(e); return w ? [`${e.id}: ${w}`] : []; }), []);
  // The rule itself, on a made-up entry.
  const e = { ...(seqEntries.feesWeather as unknown as New), id: "made-up", registered: "2027-01-05" }, plan: Plan = { from: "2027-01-06", perDay: 41, tie: 0.0067, spread: 0.469 };
  assert.match(wrong(e)!, /no lookPower/);
  const rows = lookPower(WX, plan, P);
  assert.match(wrong({ ...e, lookPower: { plan, registerP: P, rows } })!, /leave a later look able to pass/);
  assert.equal(wrong({ ...e, lookPower: { plan, registerP: P, rows }, laterLooksCannotPass: true }), null);
  assert.match(wrong({ ...e, lookPower: { plan, registerP: 0.0019, rows } })!, /easier than the register/);
  assert.match(wrong({ ...e, lookPower: { plan: { ...plan, perDay: 20 }, registerP: P, rows } })!, /not what lookPower gives/);
});
