// node --experimental-strip-types --test src/lib/version-check.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TAB_SWITCH_CHECK_GAP_MS, TAB_SWITCH_EVENT, versionAction, versionCheckDue } from "./version-check.ts";

test("a tab switch asks at most once a minute; the timer and coming back always ask", () => {
  const now = Date.parse("2026-12-13T15:00:00Z");
  assert.equal(versionCheckDue("tab-switch", null, now), true, "first switch asks");
  assert.equal(versionCheckDue("tab-switch", now - 5_000, now), false, "a quick second switch does not");
  assert.equal(versionCheckDue("tab-switch", now - TAB_SWITCH_CHECK_GAP_MS, now), true);
  assert.equal(versionCheckDue("tab-switch", now + 3_600_000, now), true, "a clock moved back does not block it");
  for (const reason of ["timer", "visible", "back"] as const) assert.equal(versionCheckDue(reason, now - 1, now), true);
});

test("an old page notices a new build: reload when nothing is being read, otherwise the bar", () => {
  assert.equal(versionAction("old", "new", "tab-switch"), "reload", "the address already names the tab just chosen");
  assert.equal(versionAction("old", "new", "back"), "reload");
  assert.equal(versionAction("old", "new", "timer"), "notice", "mid-read: never reloaded under the reader");
  assert.equal(versionAction("old", "new", "visible"), "notice");
  assert.equal(versionAction("same", "same", "tab-switch"), "none");
  assert.equal(versionAction("old", "dev", "tab-switch"), "none");
  assert.equal(versionAction("dev", "new", "tab-switch"), "none", "a dev server never reloads itself");
  assert.equal(versionAction("old", undefined, "back"), "none", "a broken answer changes nothing");
});

test("the page announces each tab switch and the notice listens for it", () => {
  const desk = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  const push = desk.indexOf("window.history.pushState(null, \"\", next)");
  assert.ok(push > 0);
  const after = desk.slice(push, push + 400);
  assert.match(after, /dispatchEvent\(new Event\(TAB_SWITCH_EVENT\)\)/, "sent right after the address changes");
  const notice = readFileSync(new URL("../components/new-version-notice.tsx", import.meta.url), "utf8");
  assert.match(notice, /addEventListener\(TAB_SWITCH_EVENT/);
  assert.match(notice, /removeEventListener\(TAB_SWITCH_EVENT/);
  assert.match(notice, /"\/api\/version", \{ cache: "no-store" \}/, "asked past every cache");
  assert.equal(TAB_SWITCH_EVENT, "pulse-desk:tab-switch");
});
