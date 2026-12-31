// sent3: one view counted once, what a page says of the views, the judge's bar (register
// 2026-12-31-sent3-who-says-what-and-why). Made-up headlines only.
import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeViews, wilson90, type Label } from "./judge.ts";
import { countOnce, sameWords, type Said } from "./once.ts";
import { beforeSaid, leanSaid, moveBefore, viewsLine, viewsPart, type ClassScore, type Passed } from "./part.ts";
import type { ViewRead } from "./types.ts";

const NOW = Date.UTC(2026, 11, 30, 12), H = 3_600_000, D = 24 * H;
let n = 0;
const say = (title: string, hoursAgo: number, read: Partial<ViewRead> = {}, outlet = "Daily Paper"): Said => ({ title, url: `https://example.org/${++n}`, at: new Date(NOW - hoursAgo * H).toISOString(), outlet, read: { holds: "view", speaker: "analyst", name: null, direction: "up", reason: "none", span: "none", sure: "none", action: false, ...read } });
const ok = (right = 40, of = 44): ClassScore => ({ n: of, right, low: 0.8, passed: true, labelled: 50, found: right });
const ALL: Passed = Object.fromEntries(["holds:view", "direction:up", "direction:down", "direction:mixed", "speaker:analyst", "speaker:fund", "reason:results", "reason:price"].map((k) => [k, ok()]));

test("the same view in ten outlets is one; copies are the same words, whoever ran them", () => {
  const ten = Array.from({ length: 10 }, (_, i) => say("Bigbank lifts Acme target to $50", 10 - i, { name: "Bigbank", action: true }, `Outlet ${i}`));
  const c = countOnce(ten, NOW);
  assert.deepEqual([c.voices.length, c.headlines, c.voices[0].copies, c.voices[0].outlet, c.voices[0].who], [1, 10, 9, "Outlet 0", "Bigbank"]);
});
test("a named house counts once, by its newest view; both ways on one day is mixed", () => {
  const a = say("Bigbank likes Acme", 50, { name: "Bigbank" }), b = say("Bigbank turns on Acme", 3, { name: "bigbank", direction: "down", action: true });
  assert.deepEqual(countOnce([a, b], NOW).voices.map((v) => v.read.direction), ["down"]);
  const c = say("Bigbank says Acme can rise", 2, { name: "Bigbank" });
  assert.deepEqual(countOnce([b, c], NOW).voices.map((v) => v.read.direction), ["mixed"]);
});
test("an outlet speaking for itself is one voice; speakers without a name are joined only when their words are alike", () => {
  const own = { speaker: "journalist" as const };
  assert.equal(countOnce([say("3 reasons to buy Acme", 5, own), say("Acme could double", 30, own), say("Acme is a bargain", 9, own, "Other Paper")], NOW).voices.length, 2);
  const x = say("Analysts see Acme profit rising next year", 5), y = say("Analysts see Acme profit rising sharply next year", 9), z = say("Wall Street warms to the chip maker Acme", 8);
  assert.ok(sameWords(x.title, y.title) >= 0.5 && sameWords(x.title, z.title) < 0.5);
  assert.equal(countOnce([x, y, z], NOW).voices.length, 2);
});
test("told again: the same speaker and direction in the 30 days before is no new view, unless a rating or target is new", () => {
  const old = say("Bigbank likes Acme", 10 * 24, { name: "Bigbank" }), again = say("Why Bigbank still likes Acme", 5, { name: "Bigbank" });
  const c = countOnce([old, again], NOW);
  assert.deepEqual([c.voices.length, c.toldAgain], [0, 1]);
  assert.equal(countOnce([old, { ...again, read: { ...again.read, action: true } }], NOW).voices.length, 1);
  assert.equal(countOnce([old, { ...again, read: { ...again.read, direction: "down" } }], NOW).voices.length, 1);
});
test("a company about itself, a fact, a later headline and one over seven days old are not counted", () => {
  const c = countOnce([say("We will grow, says Acme", 4, { speaker: "company" }), say("Acme falls 3%", 4, { holds: "fact" }), say("Bigbank likes Acme", -4, { name: "Bigbank" }), say("Smallbank likes Acme", 8 * 24, { name: "Smallbank" })], NOW);
  assert.deepEqual([c.voices.length, c.headlines, c.toldAgain], [0, 0, 0]);
});

const three = () => [say("Bigbank lifts Acme after results", 5, { name: "Bigbank", reason: "results" }), say("Smallbank lifts Acme after results", 6, { name: "Smallbank", reason: "results" }), say("Acme is too dear, says Fund One", 7, { name: "Fund One", speaker: "fund", direction: "down", reason: "price" })];
test("the page part: a side's main reasons with source and link; only classes that passed", () => {
  const p = viewsPart(three(), NOW, ALL)!;
  assert.deepEqual([p.total, p.up.n, p.down.n, p.enough, leanSaid(p)], [3, 2, 1, true, "Most are good."]);
  assert.deepEqual([p.up.reasons.map((r) => [r.reason, r.n]), p.down.reasons[0].line.kind, p.up.others.length], [[["results", 2]], "investor", 1]);
  assert.match(viewsLine(p), /^3 views from outside in the last 7 days: 2 good, 1 bad\.$/);
  const noReason = viewsPart(three(), NOW, { ...ALL, "reason:results": undefined, "speaker:fund": undefined })!;
  assert.deepEqual([noReason.up.reasons, noReason.up.others.length, noReason.down.reasons[0].line.kind], [[], 2, null]);
  const noWay = viewsPart(three(), NOW, { ...ALL, "direction:down": undefined })!;
  assert.deepEqual([noWay.lean, noWay.up.n, noWay.noDirection, leanSaid(noWay)], [false, 0, 3, ""]);
  assert.equal(viewsPart(three(), NOW, { ...ALL, "holds:view": { ...ok(), passed: false } }), null, "nothing at all when the view itself did not pass");
});
test("under three independent views the page says so and draws no lean", () => {
  const p = viewsPart(three().slice(0, 2), NOW, ALL)!;
  assert.match(viewsLine(p), /^Not enough people have said anything/);
  assert.equal(leanSaid(p), "");
});

test("the move before a view ends with the last close of an earlier day", () => {
  const day = (i: number) => new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10);
  const closes = Array.from({ length: 10 }, (_, i) => [day(i), i === 9 ? 500 : 100 + i * 2] as const);
  const m = moveBefore(closes, [`${day(9)}T15:00:00.000Z`])!;
  assert.equal(m.mean.toFixed(4), (116 / 106 - 1).toFixed(4), "the close of the view's own day is not used");
  assert.equal(moveBefore(closes, [`${day(3)}T15:00:00.000Z`]), null, "too few closes before");
  assert.equal(moveBefore(closes, [`${day(25)}T15:00:00.000Z`]), null, "a chart that stopped long before");
  assert.match(beforeSaid({ mean: 0.081, views: 2 }, 3)!, /already risen 8\.1% on average in the five trading days before these views \(2 of 3 had prices\)/);
});

test("the bar: 80 in 100, a low end of 70 and at least 20 pairs; a direction without a view is wrong", () => {
  const L = (o: Partial<Label> = {}): Label => ({ holds: "view", speaker: "analyst", direction: "up", reason: "none", span: "none", sure: "none", ...o });
  const pair = (label: Label, read: Label, k: number) => Array.from({ length: k }, () => ({ label, read }));
  const r = judgeViews([...pair(L(), L(), 45), ...pair(L({ holds: "fact" }), L(), 5), ...pair(L({ direction: "down" }), L({ direction: "down" }), 19)]);
  assert.deepEqual([r["holds:view"].n, r["holds:view"].right, r["holds:view"].passed], [69, 64, true]);
  assert.deepEqual([r["direction:up"].n, r["direction:up"].right, r["direction:up"].passed], [50, 45, true]);
  assert.equal(r["direction:down"].passed, false, "19 pairs are too few");
  assert.equal(judgeViews(pair(L({ speaker: "company" }), L({ speaker: "company" }), 30))["holds:view"].n, 0, "a company about itself is no outside view");
  assert.equal(wilson90(45, 54)!.toFixed(2), "0.73");
});
