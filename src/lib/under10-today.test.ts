// node --experimental-strip-types --test src/lib/under10-today.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { armBHistory, buildToday, recordLine, u10Counts, type Rescore } from "./under10-today.ts";
import { m6NextOpenResults } from "./m6-next-open-results.ts";

test("arm B's history: ranges from the stored standard errors, falls beside rises, survivors said, no point claim alone", () => {
  const h = armBHistory(m6NextOpenResults as unknown as Rescore, "survives the whole-register correction")!;
  assert.match(h.says, /19\.3% of this rule's 7,763 picks rose 30% within 20 trading days of the next morning's open, against 12\.0%/);
  // excess 7.26 points, se 0.768: 5.8 to 8.8
  assert.match(h.ranges, /5\.8 to 8\.8 points more 30% rises/);
  // return gap 1.64 points, se 0.49: 0.7 to 2.6
  assert.match(h.ranges, /0\.7 to 2\.6 points more average return/);
  assert.match(h.falls, /fell 30% more often: 10\.7% of picks against 5\.9%/);
  assert.match(h.falls, /median\) ended −2\.0%/);
  assert.match(h.costs, /twice those costs the average was \+0\.8% against −0\.8%/);
  assert.match(h.caveat, /companies that failed are missing/);
  assert.match(h.verdict, /survives the whole-register correction/);
  assert.match(h.verdict, /Not a live result/);
  assert.doesNotMatch(Object.values(h).join(" "), /\bbuy\b|\bsell\b|should/i);
  assert.equal(armBHistory(null, null), null);
  assert.doesNotMatch(armBHistory(m6NextOpenResults as unknown as Rescore, null)!.verdict, /survives/);
});

test("record line: counts only, and too few to tell under 300", () => {
  assert.match(recordLine({ written: 116, graded: 0, jumps: 0, drops: 0, statusNote: null }), /116 picks written down since 2026-12-02, none graded yet/);
  assert.match(recordLine({ written: 300, graded: 40, jumps: 9, drops: 5, statusNote: null }), /40 of 300 picks graded; 9 rose 30%, 5 fell 30%\. Too few to tell yet/);
  assert.equal(recordLine(null), "Live record: not read.");
});

test("counts across the ten", () => {
  const v = buildToday({
    day: "d",
    flags: [
      { arm: "B", symbol: "X", name: "X", close: 2, ret20: 0.5, volumeMultiple: 1, rank: 1 },
      { arm: "B", symbol: "Y", name: "Y", close: 7, ret20: 0.4, volumeMultiple: 1, rank: 2 },
    ],
    wide: new Map(),
    setup: new Map(),
    record: null,
  });
  assert.equal(u10Counts(v.rows), "2 names · 1 under $5 · 0 with a risk on file · 2 not yet read for risks");
});

test("fdrWordFor reads each arm's word from models6's survivor list", async () => {
  const { fdrWordFor } = await import("./under10-today.ts");
  const { m6RegisterFdr } = await import("./m6-register-fdr-results.ts");
  assert.equal(fdrWordFor(m6RegisterFdr, "B"), "survives the whole-register correction");
  assert.equal(fdrWordFor(m6RegisterFdr, "A"), "does not survive the whole-register correction");
  assert.equal(fdrWordFor(null, "B"), null);
});
