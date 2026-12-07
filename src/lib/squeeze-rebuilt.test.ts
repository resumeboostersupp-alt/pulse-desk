// The rebuilt squeeze score (2026-12-07-squeeze-rebuilt-history): its parts, its label, the one plain answer, and that
// the page can only call "likely" a tested call when the results file says passed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { REBUILT_ID, R_LINES, R_PARTS, callFromV2, downAt, rebuiltParts, squeezeCall, stagePlain, svPart, upNetAt, type RebuiltHistory } from "./squeeze-rebuilt.ts";
import { squeezeRebuiltHistory } from "./squeeze-rebuilt-results.ts";
import { NO_PARTS } from "./squeeze-v2.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));

test("the short-sale volume part is r5 - r20 clipped to ±0.2, and missing when not read", () => {
  assert.deepEqual(svPart(null), { svRise: 0, svMissing: 1 });
  assert.deepEqual(svPart({ r5: 0.6, r20: 0.5, n5: 5, n20: 20, from: "a", to: "b" }), { svRise: 0.1, svMissing: 0 });
  assert.deepEqual(svPart({ r5: 0.9, r20: 0.4, n5: 5, n20: 20, from: "a", to: "b" }), { svRise: 0.2, svMissing: 0 });
  assert.deepEqual(svPart({ r5: 0.1, r20: 0.5, n5: 5, n20: 20, from: "a", to: "b" }), { svRise: -0.2, svMissing: 0 });
});

test("a row with days to cover or the chart unread gets no parts and says what is missing", () => {
  const a = rebuiltParts({ dtcRank: null, sv: null, brk20: true, rvol2in5: false });
  assert.equal(a.parts, null);
  assert.match(a.missing.join(" "), /days to cover/);
  const b = rebuiltParts({ dtcRank: 0.86, sv: null, brk20: 1, rvol2in5: 0 });
  assert.deepEqual(b.parts, { dtc: 0.9, svRise: 0, svMissing: 1, brk20: 1, rvol2in5: 0 });
  assert.deepEqual(R_PARTS, ["dtc", "svRise", "svMissing", "brk20", "rvol2in5"]);
});

test("the label is +25.5% on some close within 10 sessions (25% after a 0.5% round trip); the down label is -25%", () => {
  const flat = Array.from({ length: 12 }, () => 10);
  assert.equal(upNetAt(flat, 0), 0);
  assert.equal(upNetAt([...flat.slice(0, 5), 12.55, ...flat.slice(6)], 0), 1);
  assert.equal(upNetAt([...flat.slice(0, 5), 12.5, ...flat.slice(6)], 0), 0, "+25% exactly is not enough after the cost");
  assert.equal(upNetAt(flat, 5), null, "bars do not reach 10 sessions");
  assert.equal(downAt([...flat.slice(0, 3), 7.5, ...flat.slice(4)], 0), 1);
  assert.equal(R_LINES.h, 10);
});

const fake = (verdict: RebuiltHistory["verdict"]): Pick<RebuiltHistory, "status" | "verdict" | "fit"> => ({ status: "scored", verdict, fit: { month: "2026-10", a: -3.6, w: [0.5, 1, 0, 1.2, 0.8], base: 0.03 } });

test("the answer: likely at twice the base rate or more; tested only when the file says passed", () => {
  const hot = { dtcRank: 0.95, sv: { r5: 0.7, r20: 0.5, n5: 5, n20: 20, from: "a", to: "b" }, brk20: true, rvol2in5: true };
  const cold = { dtcRank: 0.1, sv: null, brk20: false, rvol2in5: false };
  const p = squeezeCall(hot, fake("passed"));
  assert.equal(p.word, "likely");
  assert.equal(p.tested, true);
  assert.ok(p.chance! >= 2 * 0.03);
  const f = squeezeCall(hot, fake("did not pass"));
  assert.equal(f.word, "likely");
  assert.equal(f.tested, false);
  assert.match(f.trust, /Failed its history test/);
  assert.match(f.trust, /Description only/);
  assert.equal(squeezeCall(cold, fake("did not pass")).word, "unlikely");
  const nd = squeezeCall({ dtcRank: 0.5, sv: null, brk20: null, rvol2in5: true }, fake("passed"));
  assert.equal(nd.word, "not enough data");
  assert.equal(callFromV2(null, null, fake("passed")).word, "not enough data");
  assert.equal(callFromV2({ ...NO_PARTS, dtc: 0.9, brk20: 0, rvol2in5: 1 }, null, fake("passed")).word === "not enough data", false);
});

test("stages read in plain words, never as codes", () => {
  const st = [
    { id: "accumulation", on: true, why: "" },
    { id: "supply", on: false, why: "" },
    { id: "catalyst", on: null, why: "" },
    { id: "initiation", on: true, why: "" },
    { id: "acceleration", on: false, why: "" },
  ];
  const w = stagePlain(st);
  assert.equal(w, "stage 2 of 5: short sellers piling in, price and volume picking up (1 not read)");
  assert.doesNotMatch(w, /ACCUM|SUPPL|CATAL|INITI|ACCEL/);
  assert.equal(stagePlain(st.map((s) => ({ ...s, on: false }))), "stage 0 of 5");
});

test("the results file belongs to the register entry and its verdict decides whether the page may call", () => {
  const reg = JSON.parse(readFileSync(`${root}research/register.json`, "utf8")).entries as Array<{ id: string }>;
  assert.ok(reg.some((e) => e.id === REBUILT_ID));
  const h = squeezeRebuiltHistory;
  assert.equal(h.registerId, REBUILT_ID);
  assert.ok(["passed", "did not pass", "too few to tell", "void", "pending"].includes(h.verdict));
  if (h.status === "scored") {
    assert.ok(h.fit && h.fit.w.length === R_PARTS.length, "the newest fit has one weight per part");
    const c = squeezeCall({ dtcRank: 0.9, sv: null, brk20: true, rvol2in5: true }, h);
    assert.equal(c.tested, h.verdict === "passed");
  }
});
