// algo17: the drift alarm on made-up rows. No network, no database.
//   node --experimental-strip-types --test src/lib/algo17/drift.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { answer, careful, daysOf, DRIFT, scoreOf, walk, type FirstRow } from "./drift.ts";
import { JUDGE_FENCE } from "../algo1/params.ts";

const D0 = Date.parse("2026-01-01T00:00:00Z"), DAY = 86_400_000;
const at = (d: number, h = 0) => new Date(D0 + d * DAY + h * 3_600_000).toISOString();
/** `n` contracts due on day `d`: the price says 0.5, ours says `ours`, and all of them happen. */
const dayRows = (d: number, ours: number, n = 20, over: Partial<FirstRow> = {}): FirstRow[] =>
  Array.from({ length: n }, (_, i) => ({ subject: `W-${d}-${i}`, group: "Weather", due: at(d, 12), quoted: 0.5, ours, hit: true, gradedAt: at(d, 20), ...over }));
/** Ordinary days that go up and down around 0.5, in a fixed order. */
const usual = (d: number) => 0.5 + 0.02 * (((d * 7) % 11) - 5) / 5;
const LATER = D0 + 400 * DAY;

test("the entry's numbers are the code's numbers", () => {
  const reg = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, any>> }).entries;
  const e = reg.find((x) => x.id === DRIFT.registerId)!;
  assert.deepEqual([e.alarm.version, e.alarm.minimumDays, e.alarm.minimumRowsADay], [`${DRIFT.version}, frozen`, DRIFT.minDays, DRIFT.minRows]);
  assert.match(e.alarm.rule, new RegExp(`S \\+ z - ${DRIFT.allowance}\\).*ALARM when S reaches ${DRIFT.bar}\\.`));
  const first = reg.find((x) => x.id === "2026-12-28-algo17-drift-alarm-own-chance")!;
  assert.deepEqual(first.families.covered, [...DRIFT.families]);
  assert.match(first.measure, new RegExp(`${DRIFT.waitHours} hours`));
  assert.match(first.clears, new RegExp(`last ${DRIFT.clearDays} read days`));
  const named = first.offLimits.rows.join(" ");
  for (const f of JUDGE_FENCE) if (!f.kind) assert.ok(new RegExp(`\\b${f.field}\\b`).test(named), f.field);
});

test("a day is read only when it is graded or 72 hours old, in order; voids and thin days are left out", () => {
  const rows = [...dayRows(0, 0.4), ...dayRows(1, 0.4), ...dayRows(2, 0.4, 19), ...dayRows(3, 0.4)];
  rows.push({ ...dayRows(1, 0.9, 1)[0], subject: "void", hit: null });
  rows.push({ ...dayRows(1, 0.9, 1)[0], subject: "no price", quoted: null }, { ...dayRows(1, 0.9, 1)[0], subject: "other", group: "Props" });
  const waiting = [...rows, { ...dayRows(1, 0.9, 1)[0], subject: "late", hit: null, gradedAt: null }];
  const full = daysOf(rows, "Weather", LATER);
  assert.deepEqual([full.days.map((d) => d.rows), full.thin, full.waitingDay], [[20, 20, 20], 1, null]);
  assert.ok(Math.abs(full.days[0].gap - (0.36 - 0.25)) < 1e-12, "above 0: the price was closer");
  const soon = daysOf(waiting, "Weather", Date.parse(at(4)));
  assert.deepEqual([soon.days.length, soon.waitingDay], [1, at(1).slice(0, 10)], "day 3 does not jump ahead of day 1");
  const past = daysOf(waiting, "Weather", LATER);
  assert.deepEqual([past.days.length, past.late], [3, 1]);
  // A grade that arrives after the 72 hours never changes a day already read.
  const changed = waiting.map((r) => (r.subject === "late" ? { ...r, hit: false, gradedAt: at(9) } : r));
  assert.deepEqual(daysOf(changed, "Weather", LATER).days, past.days);
});

test("the score is the rank and nothing else", () => {
  const s = [1, 2, 3];
  assert.ok(scoreOf(s, 9) > 0 && Math.abs(scoreOf(s, 9) + scoreOf(s, 0)) < 1e-6 && Math.abs(scoreOf(s, 2)) < 1e-6);
  const xs = Array.from({ length: 60 }, (_, d) => usual(d) + (d >= 30 ? 0.05 : 0));
  assert.deepEqual(walk(xs), walk(xs.map((x) => Math.exp(5 * x))), "any stretching of the misses gives the same alarm");
});

const history = (bad: (d: number) => number, n: number) => Array.from({ length: n }, (_, d) => dayRows(d, usual(d) - bad(d))).flat();

test("steady days never alarm; a real slip does, names its start and count, and only holds back", () => {
  const calm = answer(history(() => 0, 200), "Weather", LATER);
  assert.deepEqual([calm.state, calm.alarms, calm.words, calm.would], ["watching", [], null, careful(false)]);
  const slip = answer(history((d) => (d >= 60 ? 0.1 : 0), 90), "Weather", LATER);
  assert.equal(slip.state, "slipped");
  assert.equal(slip.alarms.length, 1);
  assert.ok(slip.alarms[0].since >= at(58).slice(0, 10) && slip.alarms[0].since <= at(60).slice(0, 10), slip.alarms[0].since);
  assert.ok(slip.alarms[0].raisedOn < at(75).slice(0, 10));
  assert.deepEqual(slip.would, { newBuys: "none", rangeTimes: 2 });
  assert.match(slip.words!, /^Our own Weather chances have done worse against the price than they used to since (Feb|Mar) \d+, 2026: \d+ contracts over \d+ days\./);
  assert.doesNotMatch(slip.words!, /NaN|undefined|null|Infinity|profit|guarantee/i);
});

test("getting better is never an alarm, and nothing it can answer allows more than before", () => {
  const better = answer(history((d) => (d >= 60 ? -0.2 : 0), 150), "Weather", LATER);
  assert.deepEqual([better.state, better.alarms.length], ["watching", 0]);
  for (const on of [true, false]) { const c = careful(on); assert.ok(c.rangeTimes >= 1 && (c.newBuys === "none" || c.newBuys === "as before")); }
});

test("it clears after 14 ordinary days and not before, and the bad days do not become the new normal", () => {
  const upTo = (n: number) => answer(history((d) => (d >= 60 && d < 85 ? 0.1 : 0), n), "Weather", LATER);
  assert.equal(upTo(85).state, "slipped");
  assert.equal(upTo(90).state, "slipped");
  const later = upTo(130);
  assert.equal(later.state, "watching");
  assert.ok(later.alarms[0].clearedOn! >= at(92).slice(0, 10) && later.alarms[0].clearedOn! <= at(110).slice(0, 10), later.alarms[0].clearedOn!);
  const twice = answer(history((d) => ((d >= 60 && d < 85) || d >= 130 ? 0.1 : 0), 160), "Weather", LATER);
  assert.equal(twice.alarms.length, 2, "a second slip is seen again");
});

test("under 16 due days it says too few days, whatever the days hold", () => {
  const few = answer(history((d) => (d >= 5 ? 0.3 : 0), 15), "Weather", LATER);
  assert.deepEqual([few.state, few.watched, few.words], ["too few days", 0, null]);
  assert.equal(answer([], "Climate", LATER).state, "too few days");
});
