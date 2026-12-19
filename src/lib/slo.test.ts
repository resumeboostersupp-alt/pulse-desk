import { test } from "node:test";
import assert from "node:assert/strict";
import { FAST_BURN, SLOS, freshSample, judgeSlo, judgeSlos, liveCheckSamples, type SloSample } from "./slo.ts";
import { healthItems } from "./site-health.ts";
import { cleanLiveCheck } from "./live-check.ts";

const NOW = Date.parse("2026-12-19T12:00:00Z");
const DAY = 86_400_000;
const def = (id: string) => SLOS.find((s) => s.id === id)!;

test("a live check gives a load sample (p95 under 4 s) and an errors sample (loads without a failing finding)", () => {
  const s = liveCheckSamples({ at: "2026-12-19T10:00:00Z", loads: 512, failingLoads: 3, firstContentMs: { p95: 1816 } });
  assert.deepEqual(s.map((x) => [x.sli, x.good, x.total]), [["load", 1, 1], ["errors", 509, 512]]);
  assert.equal(liveCheckSamples({ at: "2026-12-19T10:00:00Z", loads: 512, failingLoads: null, firstContentMs: { p95: 4100 } }).map((x) => `${x.sli}:${x.good}`).join(), "load:0", "an older summary without failingLoads gives no errors sample");
  assert.deepEqual(liveCheckSamples(null), []);
});

test("the stored live-check summary keeps failingLoads, never above the loads", () => {
  const base = { at: "2026-12-19T10:00:00Z", loads: 10, hard: 2, level: "red" };
  assert.equal(cleanLiveCheck({ ...base, failingLoads: 2 }, NOW)?.failingLoads, 2);
  assert.equal(cleanLiveCheck({ ...base, failingLoads: 99 }, NOW)?.failingLoads, 10);
  assert.equal(cleanLiveCheck(base, NOW)?.failingLoads, null);
});

test("the fresh sample counts blocks within cadence among the known ones", () => {
  const s = freshSample([{ blocks: [{ level: "fresh" }, { level: "amber" }, { level: "unknown" }] }, { blocks: [{ level: "fresh" }, { level: "red" }] }], NOW);
  assert.deepEqual(s, { at: NOW, sli: "fresh", good: 2, total: 4 });
  assert.equal(freshSample([{ blocks: [{ level: "unknown" }] }], NOW), null);
});

test("budget: 99% kept against 99% leaves none; 99.5% leaves half; old samples fall out of the window", () => {
  const at = (d: number) => NOW - d * DAY;
  const errs = (good: number, d = 10): SloSample => ({ at: at(d), sli: "errors", good, total: 1000 });
  assert.equal(judgeSlo(def("errors"), [errs(995), errs(995, 12), errs(995, 14)], NOW).budgetLeft?.toFixed(2), "0.50");
  const spent = judgeSlo(def("errors"), [errs(990), errs(990, 12), errs(990, 14)], NOW);
  assert.ok(Math.abs(spent.budgetLeft ?? 1) < 1e-9);
  assert.equal(spent.level, "red");
  assert.equal(judgeSlo(def("errors"), [errs(500, 40)], NOW).level, "unknown");
});

test("a fast burn over the last 3 days is red even with budget left; one bad sample alone is never red", () => {
  const good = Array.from({ length: 20 }, (_, i) => ({ at: NOW - (5 + i) * DAY, sli: "load" as const, good: 1, total: 1 }));
  const bad = [NOW - DAY, NOW - 2 * DAY].map((at) => ({ at, sli: "load" as const, good: 0, total: 1 }));
  const j = judgeSlo(def("load"), [...good, ...bad], NOW);
  assert.ok((j.burnFast ?? 0) >= FAST_BURN);
  assert.ok((j.budgetLeft ?? 0) > 0, "2 of 22 misses leave some of a 10% budget");
  assert.equal(j.level, "red");
  const one = judgeSlo(def("load"), [{ at: NOW - DAY, sli: "load", good: 0, total: 1 }], NOW);
  assert.notEqual(one.level, "red");
});

test("the health alert gets one item per amber or red service level, in their own group", () => {
  const bad = Array.from({ length: 4 }, (_, i) => ({ at: NOW - i * 3600_000, sli: "errors" as const, good: 50, total: 100 }));
  const slo = judgeSlos(bad, NOW);
  assert.equal(slo.level, "red");
  const items = healthItems({ checks: [], slo }).filter((i) => i.group === "slo");
  assert.deepEqual(items.map((i) => [i.id, i.level]), [["slo:errors", "red"]]);
  assert.match(items[0].text, /Pages work: 50\.0% over 30 days/);
  const stale = judgeSlos(bad.map((b) => ({ ...b, sli: "fresh" as const })), NOW);
  assert.equal(stale.level, "amber", "the fresh level is measured, amber at worst, until its objective is set");
  assert.deepEqual(healthItems({ checks: [], slo: judgeSlos([], NOW) }).filter((i) => i.group === "slo"), []);
});
