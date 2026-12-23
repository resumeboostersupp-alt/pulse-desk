import { test } from "node:test";
import assert from "node:assert/strict";
import { challengerLines, scorecardRows, standing, trackLine, worstGap, type Results } from "./track-record.ts";
import { models8Results } from "../models8-results.ts";

const res = models8Results as Results | null;

test("standing reads the stored loss's sign: positive t means the model was worse", () => {
  const base = { n: 1000, days: 10, brier: { model: 0.2, baseline: 0.19 }, baseline: "the price" };
  assert.equal(standing({ ...base, tVsBaseline: 3 }).word, "worse");
  assert.equal(standing({ ...base, tVsBaseline: -3 }).word, "better");
  assert.equal(standing({ ...base, tVsBaseline: 1 }).word, "close");
  assert.equal(standing({ ...base, n: 100, tVsBaseline: 9 }).word, "few");
});

test("worst gap ignores thin bands", () => {
  assert.ok(Math.abs((worstGap([{ lo: 0, hi: 0.2, n: 5, said: 0.1, happened: 0.9 }, { lo: 0.2, hi: 0.4, n: 40, said: 0.3, happened: 0.25 }]) ?? 0) - 5) < 1e-9);
});

test("the kept read: the bet cards' own chance says the price has been closer, Bitcoin says it beat the plain rate", { skip: !res }, () => {
  const ours = trackLine(res, "crowd-ours");
  assert.match(ours ?? "", /the exchange's price has been closer/);
  assert.match(trackLine(res, "btc15") ?? "", /closer than the earlier windows' rate/);
  assert.equal(trackLine(res, "no-such-kind"), null);
  const rows = scorecardRows(res);
  assert.equal(rows[0].whose, "the site's model");
  assert.ok(rows.every((r) => r.n > 0));
});

test("no held-out challenger passed, so every one is a shadow record and nothing shown changes", { skip: !res }, () => {
  const lines = challengerLines(res);
  assert.equal(lines.length, 3);
  for (const l of lines) {
    assert.notEqual(l.verdict, "passed");
    assert.match(l.line, /shadow record/);
  }
});
