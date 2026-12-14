// Squeeze-v3's pure parts: the sixteen parts, the SIGN label, what a card says, the forward record's arithmetic. No network.
//
//   node --experimental-strip-types --test src/lib/squeeze-v3.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BOTH_WAYS, V3_FORWARD_ID, V3_HISTORY_ID, V3_PARTS, aucOf, frozenV3, signAt, v3LabelsAfterDay, v3Parts, v3Reading, v3Tally, v3Vector, type V3Day, type V3History, type V3Inputs } from "./squeeze-v3.ts";

const closes = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i));
const base: V3Inputs = { dtcRank: 0.9, shares: 1.2e6, previous: 1e6, dtc: 4, dtcBefore: 2, sv: null, closes: closes(21, (i) => 10 + i * 0.1), brk20: true, gap10: false, up3: 1, rvol2in5: 0, catalyst: false };

test("v3Parts reads sixteen finite parts in V3_PARTS order", () => {
  const { parts, missing } = v3Parts(base);
  assert.deepEqual(missing, []);
  assert.ok(parts);
  assert.equal(V3_PARTS.length, 16);
  const v = v3Vector(parts!);
  assert.equal(v.length, 16);
  for (const x of v) assert.ok(Number.isFinite(x));
  assert.equal(parts!.svMissing, 1, "no short-volume trend reads as missing, level and rise 0");
  assert.equal(parts!.svLevel, 0);
  assert.ok(parts!.siChg > 0 && parts!.siIntoStrength > 0, "shorts added into a rise");
  assert.equal(parts!.dtcChg, 1, "days-to-cover change is clipped at 1");
  assert.ok(parts!.lnPrice > 0 && parts!.lnPrice <= 1);
});

test("v3Parts names what was not read and scores nothing then", () => {
  const r = v3Parts({ ...base, dtcRank: null, closes: closes(10, () => 5), catalyst: null });
  assert.equal(r.parts, null);
  assert.ok(r.missing.some((m) => m.includes("days to cover")));
  assert.ok(r.missing.some((m) => m.includes("21 daily closes")));
  assert.ok(r.missing.some((m) => m.includes("earnings")));
});

test("signAt: the first 25% crossing decides the sign; both flags are kept", () => {
  const up = [10, 11, 13, 7, 7, 7, 7, 7, 7, 7, 7];
  assert.deepEqual(signAt(up, 0), { up: 1, down: 1, sign: 1 });
  const down = [10, 9, 7, 13, 10, 10, 10, 10, 10, 10, 10];
  assert.deepEqual(signAt(down, 0), { up: 1, down: 1, sign: 0 });
  const flat = closes(11, () => 10);
  assert.deepEqual(signAt(flat, 0), { up: 0, down: 0, sign: null });
  assert.equal(signAt(flat, 1), null, "bars do not reach 10 sessions");
  assert.deepEqual(v3LabelsAfterDay(flat.map((_, i) => `d${i}`), flat, "d0"), [0, 0, -1]);
});

test("aucOf: perfect, reversed, ties and one class", () => {
  assert.equal(aucOf([{ p: 0.1, y: 0 }, { p: 0.9, y: 1 }]), 1);
  assert.equal(aucOf([{ p: 0.9, y: 0 }, { p: 0.1, y: 1 }]), 0);
  assert.equal(aucOf([{ p: 0.5, y: 0 }, { p: 0.5, y: 1 }]), 0.5);
  assert.equal(aucOf([{ p: 0.5, y: 1 }]), null);
});

const scored = (pass: boolean): Pick<V3History, "status" | "verdict" | "direction" | "fit"> => ({
  status: "scored",
  verdict: pass ? "passed" : "did not pass",
  direction: { pass } as V3History["direction"],
  fit: { month: "2026-11", a: 0, w: new Array(16).fill(0), base: 0.5 },
});

test("v3Reading shows a lean only when DIRECTION passed; otherwise the both-ways words", () => {
  const p = v3Parts(base).parts;
  const no = v3Reading(p, scored(false));
  assert.equal(no.kind, "untested");
  assert.equal(no.pUp, null);
  assert.ok(no.words.includes(BOTH_WAYS));
  const yes = v3Reading(p, scored(true));
  assert.equal(yes.kind, "forecast");
  assert.equal(yes.pUp, 0.5);
  assert.equal(yes.lean, "no lean");
  assert.equal(v3Reading(null, scored(true)).kind, "not read");
  assert.ok(v3Reading(p, { ...scored(true), status: "pending", fit: null }).words.includes(BOTH_WAYS));
  assert.equal(frozenV3(p, { status: "pending", fit: null }), null);
  assert.equal(frozenV3(p, scored(false)), 0.5, "the forward record freezes the chance whatever the history verdict");
});

const day = (i: number, rows: Array<[string, number]>): V3Day => ({ day: `2027-01-${String(i).padStart(2, "0")}`, version: "squeeze-v3", writtenAt: "", fit: "2026-11", base: 0.5, scored: rows.map(([s, p]) => [s, p, 10]), notScored: {} });

test("v3Tally collects, then judges at the bar; non-movers are not counted", () => {
  const one = v3Tally([{ rec: day(1, [["A", 0.8], ["B", 0.2], ["C", 0.9]]), out: { gradedAt: "", labels: { A: [1, 0, 1], B: [0, 1, 0], C: [0, 0, -1] }, missing: 0 } }], "2027-01-20");
  assert.equal(one.registerId, V3_FORWARD_ID);
  assert.equal(one.verdict, "COLLECTING");
  assert.equal(one.big, 2);
  assert.equal(one.auc, 1);
  const mk = (right: boolean) =>
    Array.from({ length: 60 }, (_, i) => {
      const hi = i % 2 ? 0.7 : 0.6;
      return {
        rec: day(i + 1, Array.from({ length: 6 }, (_, k) => [`S${k}`, k % 2 === (right ? 1 : 0) ? hi : 1 - hi] as [string, number])),
        out: { gradedAt: "", labels: Object.fromEntries(Array.from({ length: 6 }, (_, k) => [`S${k}`, (k % 2 ? [1, 0, 1] : [0, 1, 0]) as [0 | 1, 0 | 1, 1 | 0 | -1]])), missing: 0 },
      };
    });
  const days = mk(true);
  const t = v3Tally(days, "2027-06-01");
  assert.equal(t.big, 360);
  assert.equal(t.verdict, "PASS");
  assert.equal(v3Tally(mk(false), "2027-06-01").verdict, "NO EDGE");
  const late = v3Tally(days.slice(0, 5), "2027-12-31");
  assert.equal(late.verdict, "TOO FEW TO TELL");
});

test("both register entries exist", () => {
  const reg = JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string }> };
  const ids = new Set(reg.entries.map((e) => e.id));
  assert.ok(ids.has(V3_HISTORY_ID));
  assert.ok(ids.has(V3_FORWARD_ID));
});

// u10explode2 (owner 2026-12-14: v3's +25% chance on screen): the up chance reads the saved upFit with the script's row.
test("v3UpChance: the script's 21-number row, the saved fit, and no number unless the arm passed", async () => {
  const { V3_ONLY_PARTS, upVector, v3UpChance } = await import("./squeeze-v3.ts");
  const { PART_KEYS } = await import("./squeeze-v2.ts");
  const { squeezeV3History: h } = await import("./squeeze-v3-results.ts");
  assert.equal(PART_KEYS.length + V3_ONLY_PARTS.length, h.upFit!.w.length);
  const v2 = Object.fromEntries(PART_KEYS.map((k) => [k, 0])) as never;
  const v3 = Object.fromEntries(["dtc", "siChg", "dtcChg", "svLevel", "svRise", "svMissing", "ret5", "ret20", "brk20", "gap10", "up3", "rvol2in5", "siIntoStrength", "svFight", "catalyst", "lnPrice"].map((k) => [k, 0])) as never;
  assert.equal(upVector(v2, v3).length, 21);
  const r = v3UpChance(v2, v3, h);
  assert.equal(r.kind, "forecast");
  // All parts zero: the chance is the logistic of the intercept alone.
  assert.ok(Math.abs((r.p ?? 0) - 1 / (1 + Math.exp(-h.upFit!.a))) < 1e-9);
  assert.equal(v3UpChance(null, v3, h).kind, "not read");
  assert.equal(v3UpChance(v2, v3, { ...h, upChance: { ...h.upChance, pass: false } }).kind, "untested");
  assert.equal(v3UpChance(v2, v3, { ...h, upFit: null }).p, null);
});
