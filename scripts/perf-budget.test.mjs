// nextlevel bet 6 (integrator go 2026-12-14): the performance budget in the live check. Amber (soft), never red.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PERF_BUDGET, budgetFindings, budgetSummary, judgeLoad, summarize, markdown } from "./smoke-lib.mjs";

const allow = { active: [], expired: [], bad: [] };
const base = { target: "cheap/all", viewport: "wide", status: 200, textLength: 5000, text: "fine " .repeat(1000) };

test("budget defaults: integrator default, owner may change", () => {
  assert.deepEqual(PERF_BUDGET, { firstContentP95Ms: 2500, dataP95Ms: 4000, firstRenderWords: 15000, phoneHeightPx: 12000 });
});

test("a load inside the budget has no budget finding", () => {
  assert.deepEqual(budgetFindings({ ...base, firstContentMs: 900, dataMs: 2100, domWords: 8000, pageHeightPx: 9000 }), []);
});

test("each limit gives one plain soft finding; a missing measure gives none", () => {
  const f = budgetFindings({ ...base, firstContentMs: 3100, dataMs: 10_400, domWords: 64_635, pageHeightPx: 30_000 });
  assert.equal(f.length, 3, "phone height is judged on the phone only");
  assert.ok(f.some((t) => /first content after 3\.1 s \(budget 2\.5 s\)/.test(t)));
  assert.ok(f.some((t) => /data settled after 10\.4 s \(budget 4\.0 s\)/.test(t)));
  assert.ok(f.some((t) => /64,635 words in the first render \(budget 15,000\)/.test(t)));
  const phone = budgetFindings({ ...base, viewport: "phone", pageHeightPx: 33_405 });
  assert.deepEqual(phone, ["page 33,405 px tall on a phone before any fold is opened (budget 12,000)"]);
  assert.deepEqual(budgetFindings({ ...base }), []);
});

test("budget findings are soft (amber), never hard (red)", () => {
  const j = judgeLoad({ ...base, firstContentMs: 3100, dataMs: 9000, domWords: 60_000 });
  assert.equal(j.hard.length, 0);
  assert.equal(j.soft.filter((f) => f.kind === "budget").length, 3);
  const s = summarize([{ ...base, firstContentMs: 3100, dataMs: 9000, domWords: 60_000 }], { at: "2026-12-14T12:00:00Z", allow });
  assert.equal(s.level, "amber");
});

test("run summary: p95s against the budget, counts over, worst pages first", () => {
  const recs = [];
  for (let i = 0; i < 9; i++) recs.push({ ...base, target: `p${i}`, firstContentMs: 1000, dataMs: 2000, domWords: 1000, pageHeightPx: 3000 });
  recs.push({ ...base, target: "exploder/all", firstContentMs: 4000, dataMs: 10_000, domWords: 53_492 });
  recs.push({ ...base, target: "options", viewport: "phone", firstContentMs: 1200, dataMs: 2500, domWords: 2000, pageHeightPx: 33_405 });
  const b = budgetSummary(recs);
  assert.equal(b.limits.firstContentP95Ms, 2500);
  assert.equal(b.firstContentP95Ms, 4000);
  assert.equal(b.dataP95Ms, 10_000);
  assert.equal(b.firstContentOk, false);
  assert.equal(b.dataOk, false);
  assert.deepEqual(b.over, { firstContent: 1, data: 1, words: 1, height: 1 });
  assert.equal(b.worst[0].where, "exploder/all@wide");
  assert.ok(b.worst.some((w) => w.where === "options@phone" && /33,405 px/.test(w.text)));
  const s = summarize(recs, { at: "2026-12-14T12:00:00Z", allow });
  assert.deepEqual(s.budget.over, b.over);
  assert.ok(s._all.soft.some((f) => f.kind === "budget" && f.where === "run" && /95th percentile/.test(f.text)), "a p95 over the line is itself a finding");
  assert.match(markdown(s), /Performance budget/);
});

test("a run inside the budget says so and adds no run finding", () => {
  const recs = [{ ...base, firstContentMs: 1000, dataMs: 2000, domWords: 1000 }];
  const s = summarize(recs, { at: "2026-12-14T12:00:00Z", allow });
  assert.equal(s.budget.firstContentOk, true);
  assert.equal(s.budget.dataOk, true);
  assert.ok(!s._all.soft.some((f) => f.kind === "budget"));
});
