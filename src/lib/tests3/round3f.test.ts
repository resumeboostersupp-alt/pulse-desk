// tests3-f: the rerun as published gives back every published figure, the words on the pages come from the rerun and say
// whether an answer moved, two programs agree or the difference is in the open, and each planted mistake is caught.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { catalystAfterNews, catalystStudy } from "../catalyst-study-results.ts";
import { readingsHistory } from "../drivers-readings-results.ts";
import { historyTag } from "../drivers-live.ts";
import { recordWords } from "../catalyst-study.ts";
import { round3fResults as T } from "./round3f-results.ts";
import * as W from "./round3f.ts";

const C = T.catalyst, D = T.readings, src = (f: string) => readFileSync(fileURLToPath(new URL(`../../components/${f}.tsx`, import.meta.url)), "utf8");

test("run as published, every figure is the published one", () => {
  assert.deepEqual([C.plain.verdict, C.plain.after, C.plain.all.n, C.plain.all.share25], [catalystStudy.verdict, catalystAfterNews.verdict, catalystStudy.all.n, catalystStudy.all.share25]);
  catalystStudy.cells.forEach((c, i) => { const x = C.plain.cells[i]; assert.deepEqual([x.type, x.bucket, x.n, x.share25, x.ordinary, x.verdict], [c.type, c.bucket, c.figures.n, c.figures.share25, c.h1.base, c.h1.verdict]); });
  catalystAfterNews.parts.forEach((p, i) => assert.deepEqual([C.plain.parts[i].n, C.plain.parts[i].mean, C.plain.parts[i].verdict], [p.r20.events, p.r20.mean, p.verdict]));
  readingsHistory.rules.forEach((r, i) => { const x = D.plain.readings[i]; assert.deepEqual([x.key, x.verdict, x.h5, x.h20, x.t20], [r.key, r.verdict, r.horizons[0].gross, r.horizons[1].gross, r.horizons[1].tGross]); });
});

test("on prices as they traded no verdict moves, and the two programs agree on every limit", () => {
  assert.deepEqual(C.traded.cells.map((c) => c.verdict), C.plain.cells.map((c) => c.verdict));
  assert.deepEqual(C.traded.parts.map((p) => p.verdict), C.plain.parts.map((p) => p.verdict));
  assert.deepEqual(D.traded.readings.map((x) => x.verdict), D.plain.readings.map((x) => x.verdict));
  for (const x of [C.differ, D.differ]) assert.deepEqual([x.plain.length, x.traded.length], [0, 0]);
});

test("every planted mistake breaks a registered limit", () => {
  assert.deepEqual([Object.keys(C.planted).sort(), Object.keys(D.planted).sort()], [["late", "level", "moved"], ["late", "moved"]]);
  for (const x of [...Object.values(C.planted), ...Object.values(D.planted)]) assert.ok(x > 0);
});

test("the pages carry the new figure beside the older one, and never call it a new pass", () => {
  for (const [f, w] of [["catalyst-study", "{CATALYST_TRADED}"], ["catalyst-study", "{AFTER_TRADED}"], ["catalyst-explode", "{CATALYST_TRADED}"]] as const) assert.ok(src(f).includes(w), `${f}: ${w}`);
  for (const r of readingsHistory.rules) assert.ok(historyTag(r.key)!.note.includes(W.READING_TRADED[r.key]), r.key);
  const shown = `${(W.group(C.traded, "any", "under $10").share25! * 100).toFixed(1)}%`;
  assert.ok(recordWords("earnings", "", { price: 4 }).long.includes(`On prices as they really traded it is ${shown}`));
  assert.ok(!recordWords("earnings", "", { dollarVolume: 5e6, price: 4 }).long.includes("as they really traded"), "groups by dollars traded do not mind splits");
  for (const o of [W.catalystLedger(), W.driversLedger()]) { assert.match(o.said, /nothing here is a new pass/); assert.doesNotMatch(o.said, /undefined|NaN|null|–/); }
  assert.match(W.driversLedger().said, /combined drivers model, the other half of this entry, has not been run/);
});
