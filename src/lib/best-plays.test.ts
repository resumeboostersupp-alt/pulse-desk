// Best plays (src/lib/best-plays.ts): nothing is called best until a signal passes on companies that later failed and
// survives the whole-register correction; the candidates are labelled "not tested yet".
//
//   node --experimental-strip-types --test src/lib/best-plays.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { bestPlaysState, CHEAP_ROUTE, SURVIVOR_FREE_TESTS, volMatchedLine } from "./best-plays.ts";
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

test("a survivor-free pass alone, or a correction survivor alone, earns nothing; a register id that is not a survivor-free test earns nothing", () => {
  const survivor = m6RegisterFdr.perEntry.find((e) => e.word === "survives the whole-register correction")!;
  assert.equal(bestPlaysState(m6RegisterFdr, m6NextOpenResults, [{ registerId: SURVIVOR_FREE_TESTS[0], verdict: "passed" }]).earned.length, 0);
  // models7 G2: before the arms had a route, the only way to earn was a fake like this one (the survivor's own id read
  // as a survivor-free test); it no longer earns anything.
  assert.equal(bestPlaysState(m6RegisterFdr, m6NextOpenResults, [{ registerId: survivor.registerId, verdict: "passed" }]).earned.length, 0);
});

const means = (r1: number) => ({ mean: { jump: 0.02, drop: 0.01, r1 }, se: { jump: 0.01, r1: 0.003 } });
const arm = (id: string, jumpVerdict: string, returnVerdict: string) => ({ id, jumpVerdict, returnVerdict, whole: means(0.004), first: means(0.008), second: means(0.001) });
const allFree = (v: string) => SURVIVOR_FREE_TESTS.map((registerId) => ({ registerId, verdict: registerId === CHEAP_ROUTE.survivorFree ? v : "not yet run" }));

test("models7 G2/G3: the Under $10 arms earn a place only with the correction, a return edge against matched volatility AND a survivor-free pass", () => {
  assert.equal(m6RegisterFdr.perEntry.find((e) => e.word === "survives the whole-register correction")!.registerId, CHEAP_ROUTE.original);
  const jumpOnly = { registerId: CHEAP_ROUTE.volMatched, arms: [arm("A", "PASS ON HISTORY", "NO EDGE"), arm("B", "PASS ON HISTORY", "NO EDGE")] };
  const withReturn = { registerId: CHEAP_ROUTE.volMatched, arms: [arm("A", "NO EDGE", "NO EDGE"), arm("B", "PASS ON HISTORY", "PASS ON HISTORY")] };
  assert.deepEqual(bestPlaysState(m6RegisterFdr, m6NextOpenResults, allFree("passed"), jumpOnly).earned, []);
  assert.deepEqual(bestPlaysState(m6RegisterFdr, m6NextOpenResults, allFree("not yet run"), withReturn).earned, []);
  const both = bestPlaysState(m6RegisterFdr, m6NextOpenResults, allFree("passed"), withReturn);
  assert.deepEqual(both.earned, [CHEAP_ROUTE.original]);
  assert.match(both.head, /waits on a registered composite/);
});

test("models7 G3: the reason says the one survivor is a bigger-swings result, and each candidate carries its matched line", () => {
  const s = bestPlaysState(m6RegisterFdr, m6NextOpenResults, notRun);
  assert.match(s.reason, /bigger-swings result: their flags also fell 30% more often/);
  assert.ok(s.candidates.every((c) => /Against stocks of the same recent volatility: registered, not run yet\./.test(c.line)));
  const v = { registerId: CHEAP_ROUTE.volMatched, arms: [arm("A", "NO EDGE", "NO EDGE"), arm("B", "PASS ON HISTORY", "NO EDGE")] };
  const b = bestPlaysState(m6RegisterFdr, m6NextOpenResults, notRun, v).candidates.find((c) => c.id === "B")!;
  assert.match(b.line, /30% rises \+2\.0 points \(0\.0 to 4\.0\), passed; 30% falls \+1\.0 points; return after costs \+0\.4 points per 20 sessions \(-0\.2 to 1\.0\) \(earlier half \+0\.8, later half \+0\.1\), did not pass, it must beat them in both halves\./);
  assert.ok(s.candidates.every((c) => c.tag === "not tested yet"));
  const noEdge = bestPlaysState(m6RegisterFdr, m6NextOpenResults, notRun, { registerId: CHEAP_ROUTE.volMatched, arms: [arm("A", "NO EDGE", "NO EDGE"), arm("B", "PASS ON HISTORY", "NO EDGE")] });
  assert.ok(noEdge.candidates.every((c) => c.tag === "no rise edge"));
  assert.equal(volMatchedLine(undefined), "Against stocks of the same recent volatility: registered, not run yet.");
});
