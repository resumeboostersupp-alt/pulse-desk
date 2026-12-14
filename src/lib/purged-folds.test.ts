// Purged, embargoed walk-forward folds (src/lib/purged-folds.ts).
//
//   node --experimental-strip-types --test src/lib/purged-folds.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { foldIsClean, purgedFolds } from "./purged-folds.ts";

test("a 20-session label with a 5-session embargo: training stops 25 sessions before each test window", () => {
  const f = purgedFolds(300, { horizon: 20, embargo: 5, firstTest: 100, testLen: 50 });
  assert.deepEqual(f.map((x) => x.test), [[100, 149], [150, 199], [200, 249], [250, 279]]);
  assert.deepEqual(f.map((x) => x.trainEnd), [74, 124, 174, 224]);
  assert.ok(f.every((x) => foldIsClean(x, 20, 5)));
  // The last test row's label ends on the last session.
  assert.equal(f[f.length - 1].test[1] + 20, 299);
});

test("no leak by brute force: no kept training label touches a test row or the embargo", () => {
  for (const h of [1, 5, 20, 60]) {
    for (const embargo of [0, 3]) {
      for (const fold of purgedFolds(400, { horizon: h, embargo, firstTest: 120, testLen: 37 })) {
        for (let i = 0; i <= fold.trainEnd; i++) {
          // Label sessions i+1..i+h must end before the embargo that precedes the test window.
          assert.ok(i + h < fold.test[0] - embargo, `h ${h} e ${embargo} row ${i} test ${fold.test[0]}`);
        }
        assert.equal(fold.trainEnd + 1 + h + embargo, fold.test[0], "and nothing more is purged than needed");
      }
    }
  }
});

test("a fold with too little training is skipped; bad arguments throw", () => {
  assert.equal(purgedFolds(200, { horizon: 20, embargo: 0, firstTest: 30, testLen: 10, trainMin: 20 })[0].test[0], 40);
  assert.throws(() => purgedFolds(100, { horizon: 0, embargo: 0, firstTest: 10, testLen: 5 }));
});
