// tabs18 item 1: the live check keeps each phone shift whole (node paths, rects, the boxes' heights then and now) and the
// report names, per load, where each moved element was and went and which box above it changed.
//   node --test scripts/shift-trace.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { forSite, markdown, shiftTraceSummary, summarize } from "./smoke-lib.mjs";

const trace = [
  { t: 3868, v: 0.6, y: 0, src: [{ path: [{ d: "main#main.mx-auto", h: 9000, was: 4000 }, { d: "section.order-1.min-w-0", h: 8566, was: 5758 }, { d: "div.relative.h-72", h: 288, was: 344 }], prev: [16, 114, 343, 344], cur: [0, 0, 0, 0], text: "7:50 AM" }] },
  { t: 2000, v: 0.02, y: 0, src: [] },
  { t: 2100, v: 0.1, y: 0, src: [] },
  { t: 2200, v: 0.05, y: 0, src: [] },
];

test("the phone loads over 0.1 with a trace, largest first, three largest shifts each, paths root first with was→now heights", () => {
  const s = shiftTraceSummary([
    { target: "markets:currency", viewport: "phone", shift: 0.755, shiftTrace: trace },
    { target: "markets:coin", viewport: "phone", shift: 0.374, shiftTrace: trace.slice(0, 1) },
    { target: "markets:coin", viewport: "wide", shift: 0.9, shiftTrace: trace },
    { target: "today/now", viewport: "phone", shift: 0.05, shiftTrace: trace },
    { target: "x", viewport: "phone", shift: 0.5 },
  ]);
  assert.deepEqual(s.map((l) => l.where), ["markets:currency@phone", "markets:coin@phone"]);
  assert.deepEqual(s[0].entries.map((e) => e.t), [3868, 2100, 2200]);
  assert.equal(s[0].entries[0].src[0].move, "y 114 h 344 → off the screen");
  assert.equal(s[0].entries[0].src[0].path, "main#main.mx-auto 4000→9000 > section.order-1.min-w-0 5758→8566 > div.relative.h-72 344→288");
});

test("the report prints the trace; the copy posted to the site leaves it out", () => {
  const rec = { target: "markets:currency", viewport: "phone", path: "/", shift: 0.755, shiftTrace: trace, consoleErrors: [], pageErrors: [], failedRequests: [], refusedTried: [], outside429: [], socketsHeld: [], outsideHosts: {}, loadingAfterLimit: [], clicks: { steps: [], errors: [] } };
  const summary = summarize([rec], { at: "2026-12-20T00:00:00Z", allow: { active: [], expired: [], bad: [] } });
  assert.equal(summary.shiftTrace.length, 1);
  const md = markdown(summary);
  assert.match(md, /## Layout shift trace on a phone/);
  assert.match(md, /@3868ms 0\.6 \(scrolled 0 px\)/);
  assert.match(md, /y 114 h 344 → off the screen: main#main\.mx-auto 4000→9000 > section/);
  assert.equal("shiftTrace" in forSite(summary), false);
});

test("the check's observer keeps the trace on phone loads", () => {
  const src = readFileSync(new URL("./smoke.mjs", import.meta.url), "utf8");
  assert.match(src, /window\.__pdShiftTrace\.push\(\{/);
  assert.match(src, /if \(vp\.name === "phone"\) rec\.shiftTrace = await page\.evaluate\(\(\) => window\.__pdShiftTrace \?\? \[\]\)/);
  assert.match(src, /if \(was != null && was !== h\) prevH\.set\(el, was\);/);
});
