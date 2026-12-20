// cicd2 4: the site's own alarm for a silent GitHub Actions, and the Health pill item it makes.
//   node --experimental-strip-types --test src/lib/actions-silence.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { actionsSilence, HEALTH_ALERT_WORKFLOW } from "./actions-silence.ts";
import { healthItems } from "./site-health.ts";

const NOW = Date.now();
const H = 3_600_000;
const log = (storedAgoH: number, haAgoH: number | null) => ({ storedAt: NOW - storedAgoH * H, latest: [{ workflow: "Watch", at: NOW - storedAgoH * H }, ...(haAgoH == null ? [] : [{ workflow: HEALTH_ALERT_WORKFLOW, at: NOW - haAgoH * H }])] });
const iso = (agoH: number) => new Date(NOW - agoH * H).toISOString();

test("green while GitHub reports and the Health alert runs", () => {
  const s = actionsSilence(log(0.3, 1.5), [iso(0.2), iso(0.4)], NOW);
  assert.equal(s.level, "green");
  assert.match(s.text, /Health alert started 2 h ago/);
});

test("red when nothing from GitHub arrived for over 3 hours: no beat, no list, no run", () => {
  const s = actionsSilence(log(5, 5.5), [iso(4), null], NOW);
  assert.equal(s.level, "red");
  assert.match(s.text, /silent for 4 hours/);
  // One fresh sign is enough: a clock beat 10 minutes ago.
  assert.notEqual(actionsSilence(log(5, 1), [iso(0.17)], NOW).text.includes("silent"), true);
});

test("red when the Health alert (the issue opener) has not started for over 6 hours, though other jobs run", () => {
  const s = actionsSilence(log(0.2, 7), [iso(0.1)], NOW);
  assert.equal(s.level, "red");
  assert.match(s.text, /Health alert .* last started 7 hours ago/);
  assert.equal(actionsSilence(log(0.2, null), [iso(0.1)], NOW).level, "amber");
});

test("nothing stored yet is amber, not red (a new site)", () => {
  assert.equal(actionsSilence(null, [], NOW).level, "amber");
  assert.equal(actionsSilence(null, [iso(0.1)], NOW).level, "green");
});

test("the Health pill gets one item, job:github-silent, only when it is not green", () => {
  const body = (actions: unknown) => ({ ok: true, checks: [], clock: { level: "green", text: "ok", actions } });
  const red = healthItems(body(actionsSilence(log(5, 5), [], NOW)), 200).filter((i) => i.id === "job:github-silent");
  assert.equal(red.length, 1);
  assert.equal(red[0].level, "red");
  assert.equal(red[0].group, "jobs");
  assert.equal(healthItems(body(actionsSilence(log(0.1, 1), [iso(0.1)], NOW)), 200).filter((i) => i.id === "job:github-silent").length, 0);
  assert.equal(healthItems({ ok: true, checks: [], clock: { level: "green", text: "ok" } }, 200).filter((i) => i.id === "job:github-silent").length, 0);
});
