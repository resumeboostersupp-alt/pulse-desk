import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { advisoriesOf, judgeAudit } from "./dep-audit-lib.mjs";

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
