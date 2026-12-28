// algo7: the Weather family's one correction (family-v1), on made-up days only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { boundaries } from "../bp7/sequential.ts";
import { clustered } from "../bp2/scoreboard.ts";
import { dayT, memberWord, readFamily, seeded, stepDown, type FamilyRow } from "./family.ts";
import { weatherFamily as F } from "./params.ts";

const V = ["joint", "width", "models"];
const S = { level: F.level, plannedRows: 1400, minRows: 300, flips: 400, seed: 11 };
const LAST = "2027-12-31";
/** Two normals from the seeded generator. */
const normal = (u: () => number) => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
/** `days` made-up due days of 10 rows; members share the day's luck, plus their own; `gain` is each member's true mean. */
function made(days: number, gain: number[], seed: number, from = 0, share = 0.7): FamilyRow[] {
  const u = seeded(seed), rows: FamilyRow[] = [];
  for (let i = 0; i < from + days; i++) {
    const common = normal(u), own = gain.map(() => normal(u));
    for (let k = 0; k < 10; k++) rows.push({ day: new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10), d: gain.map((g, j) => g + share * common + Math.sqrt(1 - share * share) * own[j] + 0.5 * normal(u)) });
  }
  return rows;
}
const looksOf = (rows: FamilyRow[]) => [["2027-03-31", 300], ["2027-06-30", 650], ["2027-09-30", 1000], [LAST, 1400]].map(([date, n]) => ({ date: String(date), rows: rows.slice(0, Number(n)) }));

test("family: every frozen figure is the register entry's, and each member's own entry is untouched by it", () => {
  const entries = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries as Array<{ id: string; sequential?: { plannedRows: number; minRows: number; alpha: number; checkpoints: Array<{ date: string }> } }>;
  const said = JSON.stringify(entries.find((e) => e.id === F.registerId));
  for (const w of ["0.025 over the whole family", "0.020 for the primary, 0.005 for the others", "20,000 sign flips", "14,000", "Fewer than 3,000 common units", "at 0.025 from the look"]) assert.ok(said.includes(w), w);
  assert.ok(Math.abs(F.level.primary + F.level.others - F.level.whole) < 1e-12);
  for (const m of [F.primary, ...F.others]) {
    assert.ok(said.includes(m.registerId) && said.includes(m.version), m.version);
    const d = entries.find((e) => e.id === m.registerId)!.sequential!;
    assert.deepEqual([d.checkpoints.map((c) => c.date), d.plannedRows, d.minRows, d.alpha], [[...F.looks], F.plannedRows, F.minRows, F.level.whole]);
  }
});

test("family: the day-sum t is the register's clustered t", () => {
  const rows = made(12, [0.1], 3);
  const by = new Map<string, number[]>();
  for (const r of rows) by.set(r.day, [...(by.get(r.day) ?? []), r.d[0]]);
  const v = [...by.values()];
  const t = dayT(v.map((x) => x.reduce((a, b) => a + b, 0)), v.map((x) => x.length), rows.length);
  assert.ok(Math.abs(t! - clustered(by)!.t!) < 1e-9);
});

test("family: with no true gain, all looks together confirm anything in at most 2.5% of runs", () => {
  let any = 0;
  const runs = 400; // a run reads all four looks
  for (let i = 0; i < runs; i++) any += readFamily(looksOf(made(140, [0, 0, 0], 1000 + i)), V, S, LAST).at(-1)!.confirmedSoFar.length > 0 ? 1 : 0;
  // 2.5% of 400 is 10; three standard errors more is 19.
  assert.ok(any <= 19, `${any} of ${runs}`);
});

test("family: members that move together are corrected less than by counting them, and never less than alone", () => {
  const sumsOf = (share: number) => {
    const rows = made(60, [0.3, 0.3, 0.3, 0.3], 5, 0, share);
    const days = [...new Set(rows.map((r) => r.day))];
    return { sums: [0, 1, 2, 3].map((j) => days.map((d) => rows.filter((r) => r.day === d).reduce((a, r) => a + r.d[j], 0))), counts: days.map(() => 10), n: rows.length };
  };
  const { sums, counts, n } = sumsOf(0.95);
  const together = stepDown(sums, counts, n, 4000, 1);
  const alone = sums.map((s) => stepDown([s], counts, n, 4000, 1)[0]);
  const best = alone.indexOf(Math.min(...alone));
  assert.ok(together[best] >= alone[best]);
  assert.ok(together[best] < 4 * alone[best], `${together[best]} against ${alone[best]} alone`);
});

test("family: a true primary is confirmed, opens the whole level to the others, and is one finding", () => {
  const reads = readFamily(looksOf(made(140, [0.6, 0.45, 0.02], 21)), V, S, LAST);
  const end = reads.at(-1)!;
  assert.ok(end.confirmedSoFar.includes("joint"));
  assert.match(end.said, /^one finding: joint/);
  const at = reads.findIndex((r) => r.confirmedSoFar.includes("joint"));
  const ts = [300, 650, 1000].map((x) => x / 1400).concat(1);
  assert.ok(Math.abs(reads[at].members[1].bound - boundaries(ts.slice(0, at + 1), 0.025, "obf").bounds[at]) < 1e-3);
  if (at > 0) assert.ok(Math.abs(reads[at - 1].members[1].bound - boundaries(ts.slice(0, at), 0.005, "obf").bounds[at - 1]) < 1e-3);
  assert.equal(memberWord(end, "models", true), "passed alone, not confirmed in the family");
  assert.equal(memberWord(end, "joint", true), "passed, and confirmed in the family");
  assert.equal(memberWord(end, "models", false), null);
});

test("family: another member can be confirmed without the primary, at the stricter level only", () => {
  const end = readFamily(looksOf(made(140, [0, 0.7, 0], 33)), V, S, LAST).at(-1)!;
  assert.deepEqual(end.confirmedSoFar, ["width"]);
  assert.match(end.said, /^one finding: width$/);
  assert.ok(Math.abs(end.members[1].bound - boundaries([300 / 1400, 650 / 1400, 1000 / 1400, 1], 0.005, "obf").bounds[3]) < 1e-3);
});

test("family: too few common rows is no look; the same rows give the same answer; a look needs more rows than the last", () => {
  const rows = made(140, [0.1, 0.1, 0.1], 8);
  const [early] = readFamily([{ date: "2027-03-31", rows: rows.slice(0, 290) }], V, S, LAST);
  assert.deepEqual([early.look, early.members.length], [false, 0]);
  assert.match(early.said, /290 common rows of 300/);
  assert.match(readFamily([{ date: LAST, rows: rows.slice(0, 290) }], V, S, LAST)[0].said, /no Weather version of ours confirmed/);
  assert.deepEqual(readFamily(looksOf(rows), V, S, LAST), readFamily(looksOf(rows), V, S, LAST));
  assert.throws(() => readFamily([{ date: "2027-03-31", rows: rows.slice(0, 600) }, { date: "2027-06-30", rows: rows.slice(0, 500) }], V, S, LAST), /no more rows/);
});
