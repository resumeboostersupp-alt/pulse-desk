// What the live cards showed, labelled (betsmedia3 stage C): the 300-pair re-measure of the relevance filter, pinned so
// a matcher change that moves it is seen. node --experimental-strip-types --test src/lib/bet-media/shown-eval.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { scoreShownLive, type LiveFile, type ShownCards } from "./shown-eval.ts";

const read = <T,>(f: string) => JSON.parse(readFileSync(new URL(`../../../data/fixtures/${f}`, import.meta.url), "utf8")) as T;

test("300 live pairs: version 2 out of sample, the current matcher in sample", () => {
  const f = read<LiveFile>("betsmedia3-relevance-live.json");
  const s = scoreShownLive(f, read<ShownCards>("betsmedia3-live-shown-2026-12-12.json"));
  assert.equal(s.labelled, 300, "every drawn pair is labelled");
  assert.equal(new Set(f.pairs.map((p) => `${p.card}|${p.url}`)).size, 300, "no pair twice");
  assert.deepEqual([s.v2.relevant, s.v2.right, s.v2.precision], [271, 245, 0.817]);
  assert.equal(s.v2Weighted.precision, 0.926);
  assert.deepEqual([s.v2BySubject.Weather.shown, s.v2BySubject.Weather.relevant], [13, 0]);
  assert.equal(s.v2BySubject.Sports.precision, 0.775);
  assert.equal(s.current.version, 4);
  assert.deepEqual(s.current.dropped, { relevant: 0, not: 13 }, "version 3 drops the 13 weather pairs and no relevant one; version 4 keeps that");
  assert.equal(s.current.precision.precision, 0.854);
});
