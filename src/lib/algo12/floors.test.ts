// algo12: a final look with enough rows on too few due days prints the entry's own words. Pure; the register is read from disk.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { finishLook, type Cell } from "../algo7/looks.ts";
import { dueDayFloors } from "../algo7/params.ts";
import { designOf, type Look } from "../bp7/sequential.ts";

type Entry = { id: string; registered: string; passRule?: string; sequential?: unknown };
const entries = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Entry[] }).entries.filter((e) => e.sequential);

test("the floors are every one the register's sequential entries name for their final look, and no other", () => {
  const said = Object.fromEntries(entries.flatMap((e) => {
    const m = /(?:TOO FEW TO TELL under|Under) [\d,]+ [a-z ]+ or (\d+) (?:due )?days at the final look/.exec(String(e.passRule));
    return m ? [[e.id, Number(m[1])]] : [];
  }));
  assert.deepEqual(said, dueDayFloors);
  assert.ok(entries.filter((e) => / or \d+ (?:due )?days/.test(String(e.passRule))).every((e) => e.id in dueDayFloors));
});

for (const id of Object.keys(dueDayFloors)) test(`${id}: enough rows on one day too few is TOO FEW TO TELL, on the floor it is judged`, () => {
  const entry = entries.find((e) => e.id === id)!, d = designOf(entry), last = d.checkpoints.length - 1, floor = dueDayFloors[id];
  const prior: Look[] = d.checkpoints.slice(0, last).map((c, i) => ({ checkpoint: i, date: c.date, rows: c.rows!, z: 0.5, otherBarsOk: false }));
  const cell = (dueDays: number, z: number): Cell => ({ rows: d.plannedRows, dueDays, meanD: 0.01, t: z, z, halves: [0.01, 0.01], barsOk: dueDays >= floor });
  const verdict = (dueDays: number, z: number) => finishLook(entry, prior, { checkpoint: last, date: d.checkpoints[last].date, cell: cell(dueDays, z) }, [], d.checkpoints[last].date).outcome;
  assert.deepEqual([verdict(floor - 1, 5).verdict, verdict(floor - 1, 5).p], ["TOO FEW TO TELL", null]);
  assert.deepEqual([verdict(floor, 5).verdict, verdict(floor, 0.2).verdict], ["PASSES", "DID NOT PASS"]);
  // An interim look on too few days only goes on.
  assert.equal(finishLook(entry, [], { checkpoint: 0, date: d.checkpoints[0].date, cell: { ...cell(floor - 1, 5), rows: d.checkpoints[0].rows! } }, [], d.checkpoints[0].date).outcome.verdict, "CONTINUE");
});
