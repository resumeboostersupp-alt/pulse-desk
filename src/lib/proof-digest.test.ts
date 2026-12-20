// The weekly digest (src/lib/proof-digest.ts; nextlevel bet 4, proof builder 2026-12-14).
//
//   node --experimental-strip-types --test src/lib/proof-digest.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { AMBER_DAYS, FIRST_DIGEST, RED_DAYS, composeDigest, digestDue, digestHealth, digestWeek, readDigest, type Digest, type DigestInputs } from "./proof-digest.ts";
import { DIRECTION_WORDS, type HoldsUpLine, type HoldsUpView } from "./holds-up.ts";

test("due only on Sunday 18:00-18:59 New York, in winter (UTC-5) and summer (UTC-4) alike", () => {
  assert.ok(digestDue(Date.parse("2026-12-20T23:02:00Z")), "18:02 EST");
  assert.ok(!digestDue(Date.parse("2026-12-20T22:02:00Z")), "17:02 EST");
  assert.ok(digestDue(Date.parse("2027-06-13T22:02:00Z")), "18:02 EDT");
  assert.ok(digestDue(Date.parse("2027-06-13T23:02:00Z")), "19:02 EDT: a late start the same evening still writes (jobs1)");
  assert.ok(digestDue(Date.parse("2026-12-21T04:40:00Z")), "23:40 EST Sunday: a start GitHub made hours late still writes");
  assert.ok(!digestDue(Date.parse("2026-12-21T05:01:00Z")), "00:01 EST Monday: too late, the upkeep's forced run writes last week's");
  assert.ok(!digestDue(Date.parse("2026-12-21T23:02:00Z")), "a Monday");
});

test("the week is named by the latest Sunday whose 18:00 has passed; a mid-week run covers last week", () => {
  assert.deepEqual(digestWeek(Date.parse("2026-12-20T23:02:00Z")), { week: "2026-12-20", from: "2026-12-14", to: "2026-12-20" });
  assert.equal(digestWeek(Date.parse("2026-12-20T15:00:00Z")).week, "2026-12-13", "Sunday morning: last week");
  assert.equal(digestWeek(Date.parse("2026-12-23T12:00:00Z")).week, "2026-12-20", "Wednesday");
  assert.equal(digestWeek(Date.parse("2026-12-27T04:00:00Z")).week, "2026-12-20", "Saturday 23:00 New York");
});

const line = (id: string, n: number | null, state: HoldsUpLine["record"]["state"]): HoldsUpLine => ({ id, group: "size", point: 1, claim: `claim ${id}`, registerId: `reg-${id}`, live: { board: id }, caveat: null, verdict: "passed", result: "r.", correction: "correction not yet computed", record: { state, text: `live ${id}`, n, lastGraded: null } });
const view = (over: Partial<HoldsUpView> = {}): HoldsUpView => ({ size: [line("a", 120, "holding"), line("b", 40, "too few")], price: [line("c", 10, "below")], noLive: [line("d", null, "none yet")], dropped: [], direction: "Nothing holds up for direction or return.", crowd: null, retired: [{ id: "s1", name: "S1", testId: "t1", why: "w", tabs: [], from: "registered test" }], notes: [], ...over });
const inputs = (over: Partial<DigestInputs> = {}): DigestInputs => ({
  at: Date.parse("2026-12-27T23:05:00Z"),
  holds: view(),
  previous: null,
  register: [
    { id: "old", registered: "2026-12-10", claim: "older", verdict: "did not pass" },
    { id: "new1", registered: "2026-12-22", claim: "new one", verdict: "passed" },
    { id: "new2", registered: "2026-12-27", claim: "new two", verdict: "not yet run" },
  ],
  bets: [{ kind: "crowd", name: "Exchange prices", whose: "the exchange's price", n: 812, said: 0.371, happened: 0.38 }],
  health: [{ name: "Accuracy check", level: "green", text: "ok" }, { name: "Live check", level: "red", text: "bad" }],
  changelog: [{ date: "2026-12-24", title: "A release" }, { date: "2026-12-14", title: "Earlier" }],
  ...over,
});

test("the first digest: the week's register entries and releases only, no weekly change claimed", () => {
  const d = composeDigest(inputs());
  assert.equal(d.week, "2026-12-27");
  assert.deepEqual(d.register.map((r) => r.id), ["new1", "new2"]);
  assert.deepEqual(d.shipped.map((s) => s.title), ["A release"]);
  assert.ok(d.holds.every((h) => h.gradedThisWeek === null));
  assert.equal(d.noLive, 1);
  assert.deepEqual(d.newlyRetired, []);
  assert.equal(d.headline.length, 3);
  assert.match(d.headline[0], /3 claims .*1 holding live, 1 below backtest; first digest, so no weekly change yet\./);
  assert.match(d.headline[1], /2 tests written down this week; 1 judged so far, 1 passed at least in part\./);
  assert.match(d.headline[2], /Exchange prices said 37%, happened 38% of 812.*1 red \(Live check\); 1 release shipped\./);
  for (const h of d.headline) assert.doesNotMatch(h, DIRECTION_WORDS);
});

test("a later digest counts this week's new live grades against the previous one and names newly retired readings", () => {
  const prev = composeDigest(inputs({ at: Date.parse("2026-12-20T23:05:00Z"), holds: view({ retired: [] }) }));
  const now = composeDigest(inputs({ previous: prev, holds: view({ size: [line("a", 200, "holding"), line("b", 40, "too few")] }) }));
  assert.equal(now.holds.find((h) => h.id === "a")!.gradedThisWeek, 80);
  assert.equal(now.holds.find((h) => h.id === "b")!.gradedThisWeek, 0);
  assert.deepEqual(now.newlyRetired, ["s1"]);
  assert.match(now.headline[0], /80 new live grades this week/);
  assert.match(now.headline[1], /1 reading newly retired\./);
});

test("a stored digest reads back; anything else is null", () => {
  const d = composeDigest(inputs());
  assert.deepEqual(readDigest(JSON.stringify(d)), d);
  assert.deepEqual(readDigest(d), d);
  assert.equal(readDigest({ v: 2 }), null);
  assert.equal(readDigest("not json"), null);
});

test("the health item is content-free and goes amber, then red, when the digest is late", () => {
  assert.equal(digestHealth(null, Date.parse("2026-12-15T00:00:00Z")).level, "green");
  assert.equal(digestHealth("2026-12-20", Date.parse("2026-12-24T00:00:00Z")).level, "green");
  assert.equal(digestHealth("2026-12-20", Date.parse(`2026-12-${20 + AMBER_DAYS + 2}T00:00:00Z`)).level, "amber");
  assert.equal(digestHealth("2026-12-20", Date.parse("2027-01-20T00:00:00Z")).level, "red");
  assert.equal(digestHealth(null, Date.parse("2027-01-20T00:00:00Z")).level, "red");
  const h = digestHealth("2026-12-20", Date.parse("2026-12-24T00:00:00Z"));
  assert.match(h.text, /^The weekly digest was last written for the week ending 2026-12-20 \(\d+ days ago; amber after 8, red after 15\)\.$/);
  assert.ok(RED_DAYS > AMBER_DAYS && FIRST_DIGEST === "2026-12-20");
});

test("the digest stores nothing that is not in its fixed shape", () => {
  const d: Digest = composeDigest(inputs());
  assert.deepEqual(Object.keys(d).sort(), ["at", "bets", "direction", "from", "headline", "health", "holds", "newlyRetired", "noLive", "register", "retired", "shipped", "to", "v", "week"]);
});
