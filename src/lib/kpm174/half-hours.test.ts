// kpm174: which half hours had no read of Kalshi's list and why, the alarm, and what the one late call may do. Pure; made-up times.
//   node --test src/lib/kpm174/half-hours.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { CAUSES, HALF, HALF_HOUR, halfHours, halfHourSays, lateNames, latePlan, readNote, tally, type LateFacts, type RunRow } from "./half-hours.ts";
import { LANE_MS, laneWindowOpen } from "../jobs/lanes.ts";

const T0 = Date.UTC(2026, 11, 31), MIN = 60_000, at = (half: number, min: number) => T0 + half * HALF_HOUR + min * MIN;
const good = "bets stored 21957 Kalshi (14 pages, partial) and 8515 Polymarket (400 most traded events); 43 closed bets taken off in 29s · gaps: 27 open, Kalshi books 42 of 42";
const refused = "bets stored 0 Kalshi (0 pages, partial) and 11360 Polymarket (550 most traded events); an exchange refused a request; 9 closed bets taken off in 13s · gaps not checked: Kalshi refused a request a short while ago";

test("the exchanges' note: pages, a refusal, and whether the regular check asked by name", () => {
  assert.deepEqual(readNote(good), { pages: 14, refused: false, notAsked: false });
  assert.deepEqual(readNote(refused), { pages: 0, refused: true, notAsked: true });
  assert.deepEqual(readNote("bets: nothing read (an exchange refused the request); the stored list is kept"), { pages: 0, refused: true, notAsked: false });
  assert.deepEqual(readNote("bets: nothing read (Kalshi did not answer); the stored list is kept · gaps not checked: no pairs"), { pages: 0, refused: false, notAsked: false });
  for (const s of [null, "", "bets fresh", "bets refresh tried recently · x"]) assert.equal(readNote(s), null);
});

test("each half hour has one answer and one cause; one still going is not judged", () => {
  const runs: RunRow[] = [
    { end: at(0, 11), note: good }, { end: at(1, 12), note: refused }, { end: at(2, 11), note: refused }, { end: at(3, 11), note: refused },
    { end: at(5, 11), note: "bets refresh skipped: too little time left in this run" }, { end: at(6, 11), note: "bets: nothing read (Kalshi did not answer); the stored list is kept" }, { end: at(7, 12), note: refused },
  ];
  const lanes = [0, 1, 2, 3, 5, 6, 7, 8].map((h) => ({ slot: at(h, 0), began: at(h, 8.4), status: "degraded", note: h === 8 ? "14 steps; none skipped; left running at the deadline: bets" : "14 steps; none skipped" }));
  const refusals = [{ at: new Date(at(1, 7.8)).toISOString() }, { at: new Date(at(2, 9)).toISOString() }];
  const list = halfHours({ runs, lanes, late: [{ slot: at(7, 0), prices: 150 }], refusals }, T0, at(9, 19));
  assert.equal(list.length, 9, "the tenth has had only 19 minutes");
  // Half hour 3's own refusal is not among those kept, and the one before is 32 minutes older: too old to explain it.
  assert.deepEqual(list.map((h) => h.cause ?? h.how), ["read", "refusal before the run", "refusal during the run", "refusal, its time not kept", "not started", "time ran out", "other", "read by name", "time ran out"]);
  const left = (running: string) => `bets: out of time, left running at the lane's deadline so the lane could finish (running: ${running})`;
  const cut = halfHours({ runs: [{ end: at(0, 12), note: left("bet models for 203.1 s; before it: refresh 21.0 s, gap check 2.0 s") }, { end: at(1, 12), note: left("refresh for 170.0 s") }], lanes: [], late: [], refusals: [] }, T0, at(2, 0));
  assert.deepEqual(cut.map((h) => h.cause ?? h.how), ["not known", "time ran out"]);
  const early = halfHours({ runs: runs.slice(1, 2), lanes: [], late: [], refusals: [] }, at(1, 0), at(2, 0));
  assert.equal(early[0].cause, "refusal, its time not kept");
  const t = tally(list);
  assert.deepEqual([t.halfHours, t.read, t.readByName, t.without, t.longestInARow], [9, 1, 1, 7, 6]);
  assert.equal(Object.values(t.byCause).reduce((a, b) => a + b, 0), t.without);
  assert.deepEqual(Object.keys(t.byCause), [...CAUSES]);
});

test("the alarm: amber at two in a row at the end, not at one, not for two that are past", () => {
  const h = (s: string) => [...s].map((c, i) => ({ slot: new Date(at(i, 0)).toISOString(), how: c === "r" ? "read" as const : c === "n" ? "read by name" as const : "without a read" as const, cause: c === "x" ? "not started" as const : null }));
  for (const [s, ok] of [["rrrr", true], ["rrrx", true], ["rrxx", false], ["xxxr", true], ["xxn", true], ["x", true], ["", true]] as const) assert.equal(halfHourSays(h(s)).ok, ok, s);
  assert.match(halfHourSays(h("rrxx")).text, /none for the last 2 half hours in a row \(limit 2\); the last one: not started\. Read in 2 of the last 4 half hours\./);
});

const facts = (o: Partial<LateFacts> = {}): LateFacts => ({ now: at(0, 12), start: true, pause: true, lane: { status: "degraded" }, bets: refused, refusedAt: at(0, -1), until: at(0, 14), limit: true, ...o });
test("the late call: the lane when none began; names only after a pause's end, inside the run's own time; else nothing", () => {
  assert.deepEqual(latePlan(facts({ lane: null })), { do: "lane" });
  assert.deepEqual(latePlan(facts()), { do: "names", at: at(0, 14) });
  assert.equal(latePlan(facts({ lane: { status: "claimed" }, bets: null })).do, "wait");
  assert.equal(latePlan(facts({ lane: { status: "claimed" } })).do, "names", "the lane's later steps are not waited for");
  assert.deepEqual(latePlan(facts({ until: null })), { do: "names", at: at(0, 12) }, "the pause is over already");
  const no: Array<[string, Partial<LateFacts>, RegExp]> = [
    ["too late", { now: at(0, 13), lane: null }, /outside/], ["both off", { start: false, pause: false, lane: null }, /switched off/],
    ["start off", { start: false, lane: null }, /late start is switched off/], ["pause off", { pause: false }, /has run/],
    ["running, no refusal of late", { lane: { status: "claimed" }, bets: null, refusedAt: at(0, -30) }, /not refused of late/], ["read as usual", { bets: good }, /not stopped/], ["no note", { bets: null }, /no note/],
    ["asked by name already", { bets: `${refused.split(" · ")[0]} · gaps: 3 open` }, /allowance may be used/],
    ["a block", { limit: false }, /not a plain request limit/], ["not kept", { limit: null }, /not kept/],
    ["ends too late", { until: at(0, 22.8) }, /pause ends at 00:22:48 UTC/],
  ];
  for (const [what, o, why] of no) { const p = latePlan(facts(o)); assert.equal(p.do, "nothing", what); assert.match(p.do === "nothing" ? p.why : "", why, what); }
});

test("for every moment of a day and every end of a pause: never before the end, never past the run's own time, never a new pause over the next half hour's read", () => {
  for (let s = 0; s < 1800; s += 15) for (let end = 0; end <= 1200; end += 20) {
    const now = T0 + s * 1000, until = now + end * 1000, p = latePlan(facts({ now, until }));
    if (!laneWindowOpen(new Date(now))) { assert.equal(p.do, "nothing"); continue; }
    if (p.do !== "names") continue;
    assert.ok(p.at >= until && p.at <= now + LANE_MS - HALF.spareMs);
    // A refusal of the late read itself pauses 15 minutes: over by minute 33, before the next lane at about :38.
    assert.ok(p.at + 15 * MIN < T0 + HALF_HOUR + 3 * MIN);
  }
});

test("at most two requests of 100 names, each name once, ours first", () => {
  const coins = Array.from({ length: 130 }, (_, i) => `COIN-${i}`), soon = [...coins.slice(0, 5), ...Array.from({ length: 300 }, (_, i) => `SOON-${i}`), "bad name", "x,y"];
  const b = lateNames(coins, soon);
  assert.deepEqual(b.map((x) => x.length), [100, 100]);
  assert.deepEqual(b.flat().slice(0, 131), [...coins, "SOON-0"]);
  assert.equal(new Set(b.flat()).size, 200);
  assert.deepEqual(lateNames([], ["bad name"]), []);
});
