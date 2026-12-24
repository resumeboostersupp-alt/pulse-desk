import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { advisoriesOf, judgeAudit, WARN_DAYS } from "./dep-audit-lib.mjs";

const audit = {
  vulnerabilities: {
    a: { via: [{ name: "a", url: "https://github.com/advisories/GHSA-aaaa-bbbb-cccc", severity: "critical", title: "A" }, "b"] },
    b: { via: [{ name: "b", url: "https://github.com/advisories/GHSA-dddd-eeee-ffff", severity: "moderate", title: "B" }] },
    c: { via: [{ name: "c", url: "https://github.com/advisories/GHSA-gggg-hhhh-iiii", severity: "high", title: "C" }] },
  },
};

test("only high and critical fail; an excuse needs the advisory, the package, a reason and a near expiry", () => {
  const adv = advisoriesOf(audit);
  assert.equal(adv.length, 3);
  const none = judgeAudit(adv, [], "2026-12-19");
  assert.deepEqual(none.failing.map((f) => f.id), ["GHSA-aaaa-bbbb-cccc", "GHSA-gggg-hhhh-iiii"]);
  assert.equal(none.ok, false);
  const allow = [
    { id: "GHSA-aaaa-bbbb-cccc", package: "a", reason: "never reached by any route the site serves", until: "2027-01-31" },
    { id: "GHSA-gggg-hhhh-iiii", package: "c", reason: "never reached by any route the site serves", until: "2027-01-31" },
  ];
  assert.equal(judgeAudit(adv, allow, "2026-12-19").ok, true);
  assert.equal(judgeAudit(adv, allow, "2027-02-01").ok, false, "an expired excuse fails");
  assert.equal(judgeAudit(adv, [{ ...allow[0], until: "2027-12-31" }, allow[1]], "2026-12-19").bad.length, 1, "too far out");
  assert.equal(judgeAudit(adv, [{ ...allow[0], reason: "fine" }, allow[1]], "2026-12-19").ok, false, "too short a reason");
  assert.equal(judgeAudit(adv, [{ ...allow[0], package: "zzz" }, allow[1]], "2026-12-19").ok, false, "wrong package");
});

test("the repository's excuses are well formed and within the limit today", () => {
  const allow = JSON.parse(readFileSync(new URL("./audit-allow.json", import.meta.url), "utf8"));
  const j = judgeAudit([], allow, "2026-12-19");
  assert.deepEqual(j.bad, []);
});

test("weak5: an excuse within 14 days of its end is listed as ending (a warning), never as failing", () => {
  const adv = advisoriesOf(audit);
  const allow = [
    { id: "GHSA-aaaa-bbbb-cccc", package: "a", reason: "never reached by any route the site serves", until: "2027-01-31" },
    { id: "GHSA-gggg-hhhh-iiii", package: "c", reason: "never reached by any route the site serves", until: "2027-03-19" },
  ];
  assert.equal(WARN_DAYS, 14);
  // Before: 15 days out, nothing is said.
  assert.deepEqual(judgeAudit(adv, allow, "2027-01-16").ending, []);
  // After: 14 days out it is named, and the run still passes.
  const j = judgeAudit(adv, allow, "2027-01-17");
  assert.deepEqual(j.ending, [{ id: "GHSA-aaaa-bbbb-cccc", package: "a", until: "2027-01-31" }]);
  assert.equal(j.ok, true);
  // On its last day it is still named and passes; the day after it fails as expired, as before.
  assert.equal(judgeAudit(adv, allow, "2027-01-31").ok, true);
  assert.equal(judgeAudit(adv, allow, "2027-02-01").ok, false);
  const src = readFileSync(new URL("./dep-audit.mjs", import.meta.url), "utf8");
  assert.match(src, /for \(const e of j\.ending\) console\.log\(`::warning title=Dependency audit::/);
});
