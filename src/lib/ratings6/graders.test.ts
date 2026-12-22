import assert from "node:assert/strict";
import { test } from "node:test";
import * as L from "./lag-short.ts";
import * as G from "./insider-grade.ts";
import { knownSession } from "./insider-grade.server.ts";

const near = (a: number | null, b: number, e = 1e-9) => assert.ok(a != null && Math.abs(a - b) < e, `${a} vs ${b}`);

test("the short reading: borrowable from the stored row, SPY minus the names, less cost and borrow; placebo as the baseline", () => {
  assert.equal(L.borrowable(["A", 10, 0.005, 1]), true);
  assert.equal(L.borrowable(["A", 10, 0.01, 1]), false);
  assert.equal(L.borrowable(["A", 4, 0.005, 1]), false);
  const rows: L.ListRow[] = Array.from({ length: 12 }, (_, i) => [`L${i}`, 10, 0.005, -1] as const);
  const plac: L.ListRow[] = Array.from({ length: 12 }, (_, i) => [`P${i}`, 10, 0.0075, 0] as const);
  const closes = new Map<string, [number | null, number | null]>([...rows.map((r) => [r[0], [10, 9]] as [string, [number, number]]), ...plac.map((r) => [r[0], [10, 11]] as [string, [number, number]])]);
  const o = L.gradeShort("2027-01-04", rows, plac, closes, [100, 105]);
  const borrow = (0.03 * 120) / 252;
  near(o.S, 0.05 + 0.1 - 0.005 - borrow);
  near(o.Sany, 0.05 - 0.1 - 0.0075 - borrow);
  near(o.gap, (o.S as number) - (o.Sany as number));
  near(o.S2x, (o.S as number) - borrow);
  assert.equal(o.hit, 1);
  const thin = L.gradeShort("2027-01-04", rows.slice(0, 9), plac, closes, [100, 105]);
  assert.equal(thin.S, null);
  assert.match(String(thin.left), /9 borrowable/);
  const noPlac = L.gradeShort("2027-01-04", rows, plac.slice(0, 3), closes, [100, 105]);
  assert.equal(noPlac.Sany, null);
  assert.equal(noPlac.gap, null);
});

test("the short reading's judgement: too few under 12 lists; conditions 1-3 leave the whole-register check to the integrator", () => {
  const mk = (i: number, S: number, gap: number): L.ShortOutcome => ({ day: `2027-${String(1 + (i % 12)).padStart(2, "0")}-0${1 + Math.floor(i / 12)}`, names: 20, labelled: 20, spy: 0, S, S2x: S, Sany: S - gap, gap, hit: 0.6, left: null });
  assert.equal(L.judgeShort([mk(0, 0.1, 0.1)], "2029-12-31").verdict, "too few to tell");
  const good = Array.from({ length: 24 }, (_, i) => mk(i, 0.05 + (i % 3) * 0.01, 0.03 + (i % 2) * 0.01));
  assert.equal(L.judgeShort(good, "2028-12-31").verdict, "conditions 1-3 hold: the whole-register check decides");
  const bad = good.map((o, i) => ({ ...o, S: i % 2 ? 0.05 : -0.06 }));
  assert.equal(L.judgeShort(bad, "2028-12-31").verdict, "did not pass");
  assert.equal(L.isDue("2028-01-01", 24), true);
  assert.equal(L.isDue("2028-01-01", 23), false);
  assert.equal(L.isDue("2029-12-31", 3), true);
});

test("insider clusters: a purchase is known at the later of acceptance and storage, the session after a late filing", () => {
  // accepted 2027-01-05 15:00 ET (20:00Z), seen 2027-01-06 02:00Z: known from the seen time -> the next session
  assert.equal(knownSession("2027-01-05T20:00:00Z", "2027-01-05", "2027-01-06T02:00:00Z"), "2027-01-06");
  // accepted before the close, seen the same minute -> that session
  assert.equal(knownSession("2027-01-05T15:00:00Z", "2027-01-05", "2027-01-05T15:00:00Z"), "2027-01-05");
  // no acceptance time: the session after the filing day
  assert.equal(knownSession(null, "2027-01-05", "2027-01-05T15:00:00Z"), "2027-01-06");
});

test("insider clusters: nets, month-clustered t, the record and the judgement", () => {
  near(G.netOf(10, 11, 100, 102, 0.005), 0.1 - 0.02 - 0.005);
  assert.equal(G.eligible(1, 1e6), true);
  assert.equal(G.eligible(0.9, 1e7), false);
  const t = G.clusteredT([{ month: "a", v: 1 }, { month: "a", v: 1 }, { month: "b", v: 1 }]);
  assert.equal(t.mean, 1);
  assert.equal(t.t, null);
  const outs: G.ClusterOutcome[] = Array.from({ length: 60 }, (_, i) => ({ symbol: `S${i}`, day: `2027-${String(1 + (i % 10)).padStart(2, "0")}-15`, close: 20, dv: 1e7, cost: 0.0075, h20: { net: 0.02 + (i % 5) * 0.004, base: 0 }, h60: { net: 0.05 + (i % 4) * 0.01, base: 0.01 } }));
  const r = G.cellRecord(outs, "C60");
  assert.equal(r.graded, 60);
  assert.ok((r.tNet ?? 0) > 2);
  assert.equal(G.judgeCell(outs, "C60").verdict, "conditions 1-3 and 5 hold: the whole-register check decides");
  assert.equal(G.judgeCell(outs.slice(0, 30), "C60").verdict, "void");
  assert.equal(G.judgeCell(outs.map((o) => ({ ...o, dv: 1e6 })), "C60").verdict, "did not pass");
  assert.equal(G.isDue("2027-12-31", 3), true);
  assert.equal(G.isDue("2027-06-01", 150), true);
  assert.equal(G.isDue("2027-06-01", 149), false);
});

test("both graders are pinned to their register entries: a changed entry fails here before any run", async () => {
  const { readFileSync } = await import("node:fs");
  const { createHash } = await import("node:crypto");
  const r = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8"));
  const es: Array<{ id: string }> = Array.isArray(r) ? r : (r.entries ?? r.register);
  for (const g of [L.LS, G.IC]) {
    const e = es.find((x) => x.id === g.registerId);
    assert.ok(e, g.registerId);
    assert.equal(createHash("sha256").update(JSON.stringify(e)).digest("hex"), g.entrySha256, g.registerId);
  }
});
