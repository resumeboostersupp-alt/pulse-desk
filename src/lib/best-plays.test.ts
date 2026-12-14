// Best plays (src/lib/best-plays.ts): nothing is called best until a signal passes on companies that later failed and
// survives the whole-register correction; the candidates are labelled "not tested yet".
//
//   node --experimental-strip-types --test src/lib/best-plays.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { bestPlaysState, SURVIVOR_FREE_TESTS } from "./best-plays.ts";
import { m6RegisterFdr } from "./m6-register-fdr-results.ts";
import { m6NextOpenResults } from "./m6-next-open-results.ts";

const notRun = SURVIVOR_FREE_TESTS.map((registerId) => ({ registerId, verdict: "not yet run" }));

test("today: nothing has earned a place, and the reason comes from the stored files", () => {
  const s = bestPlaysState(m6RegisterFdr, m6NextOpenResults, notRun);
  assert.equal(s.head, "Nothing has earned a place yet");
  assert.deepEqual(s.earned, []);
  assert.match(s.reason, new RegExp(`${m6RegisterFdr.passes} of ${m6RegisterFdr.judged} judged tests`));
  assert.match(s.reason, /none of the survivor-free tests has run yet/);
  assert.ok(s.candidates.length >= 1 && s.candidates.every((c) => /Not tested yet on companies that later failed\.$/.test(c.line)));
  // The strongest first, and each candidate says how often its flags also fell.
  assert.ok(s.candidates.every((c, i, a) => i === 0 || a[i - 1].z >= c.z));
  assert.ok(s.candidates.every((c) => /also fell 30%/.test(c.line)));
  // Ranges, not points (integrator item 5): from the file's own month-block standard errors.
  const b = m6NextOpenResults.oneX.arms.find((a) => a.id === "B")!.whole;
  assert.match(s.candidates.find((c) => c.id === "B")!.line, new RegExp(`${((b.excess - 1.96 * b.se) * 100).toFixed(1)} to ${((b.excess + 1.96 * b.se) * 100).toFixed(1)} points more 30% rises`));
});

test("a survivor-free pass alone, or a correction survivor alone, earns nothing; both together earn a place but no list yet", () => {
  const survivor = m6RegisterFdr.perEntry.find((e) => e.word === "survives the whole-register correction")!;
  const fakeFree = [{ registerId: survivor.registerId, verdict: "passed" }];
  assert.equal(bestPlaysState(m6RegisterFdr, m6NextOpenResults, [{ registerId: SURVIVOR_FREE_TESTS[0], verdict: "passed" }]).earned.length, 0);
  const both = bestPlaysState(m6RegisterFdr, m6NextOpenResults, fakeFree);
  assert.deepEqual(both.earned, [survivor.registerId]);
  assert.match(both.head, /waits on a registered composite/);
});
