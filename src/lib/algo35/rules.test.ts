// algo35: the rules on the 16 kept refusals and the lost half hours of 30 December 2026 to 1 January 2027. Made-up clock throughout.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HALF_HOUR, type HalfHour } from "../kpm174/half-hours.ts";
import { CATCH, costs, days, filled, mayRead, overPace, owed, replayAges, share, type CatchFacts, type Moment } from "./rules.ts";

const MIN = 60_000, T = (s: string) => Date.parse(`${s}:00.000Z`), iso = (t: number) => new Date(t).toISOString();
const MOMENTS = JSON.parse(readFileSync(new URL("../../../research/algo35/refusals.json", import.meta.url), "utf8")) as Array<Moment & { own10s: number }>;
/** Half hours without a read, 30 December 11:00 to 1 January 03:00 UTC: by a refusal, and never started. */
const BY_REFUSAL = ["30T16:30", "30T20:30", "30T22:00", "30T22:30", "31T02:30", "31T07:30", "31T17:30", "31T18:00", "31T18:30", "31T22:30", "31T23:00"].map((s) => T(`2026-12-${s}`)).concat(T("2027-01-01T02:30"));
const NOT_STARTED = ["31T08:00", "31T19:30"].map((s) => T(`2026-12-${s}`)).concat(T("2026-12-30T14:00"));
const FROM = T("2026-12-30T11:00"), TO = T("2027-01-01T03:00");
const SLOTS = Array.from({ length: (TO - FROM) / HALF_HOUR + 1 }, (_, i) => FROM + i * HALF_HOUR);
const halves = (lost: readonly number[], upTo = TO + HALF_HOUR): HalfHour[] => SLOTS.filter((s) => s < upTo).map((s) => ({ slot: iso(s), how: lost.includes(s) ? "without a read" : "read", cause: lost.includes(s) ? "refusal during the run" : null }));

test("each lost half hour but the three never started follows from one kept refusal and its pause, and no other refusal cost one", () => {
  assert.equal(MOMENTS.length, 16);
  const cost = MOMENTS.filter((m) => costs(m.at) !== "no run").map((m) => { const t = Date.parse(m.at), s = Math.floor(t / HALF_HOUR) * HALF_HOUR; return (t - s) / MIN > 23 ? s + HALF_HOUR : s; });
  // 02:29:17 stopped the run of 02:30; the others the run of their own half hour.
  assert.deepEqual(cost, BY_REFUSAL);
  assert.equal(MOMENTS.filter((m) => costs(m.at) === "the run it fell in").length, 5);
  assert.equal(costs("2026-12-31T18:08:49.000Z", true), "no run", "once the list is read a refusal in the run costs nothing");
});

test("what the refused moments share is not a fast pace", () => {
  assert.equal(overPace(MOMENTS, 12), 3);
  assert.equal(overPace(MOMENTS, 4), 11, "five came with four requests or fewer");
  assert.ok(MOMENTS.every((m) => m.sent10s! <= 25), "the site's own pace, an eighth of the 200 we noted for ten seconds, held every time");
  assert.equal(MOMENTS.filter((m) => m.by.includes("run") || m.by.includes("job")).filter((m) => m.by === "half-hourly run" && m.askers! > 1).length, 0, "no run was asking at the same time as a page");
});

test("every page load that was refused came while our own live check of the site was running, and five boards it need not ask for made up eight", () => {
  const kept = MOMENTS as Array<Moment & { liveCheck: boolean }>, pages = kept.filter((m) => !/run|job/.test(m.by));
  assert.deepEqual([kept.filter((m) => m.liveCheck).length, pages.length, pages.filter((m) => m.liveCheck).length], [12, 10, 10]);
  // kpm175's switch answers these from the stored copy for our check: they stopped four of the six half hours lost to a page load.
  const spared = pages.filter((m) => /^(Politics|Weather|Economy|Props) page/.test(m.by));
  assert.equal(spared.length, 8);
  assert.deepEqual([pages, spared].map((l) => l.filter((m) => costs(m.at) !== "no run").length), [6, 4]);
});

test("the replay: at half the pace prices would be older, with the catch-up they are as young as without a loss", () => {
  const lost = [...BY_REFUSAL, ...NOT_STARTED], mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const play = (gone: readonly number[], pages: number, catching: boolean) => {
    const made: Record<string, number> = {};
    let extra = 0;
    const runs = SLOTS.map((slot) => {
      if (gone.includes(slot)) return { slot, pages: 0 };
      const list = catching ? owed(halves(gone, slot), made, slot) : [], more = Math.min(CATCH.pages, list.reduce((s, o) => s + o.pages, 0));
      for (const [s, n] of Object.entries(share(list, more))) made[s] = (made[s] ?? 0) + n;
      extra += more;
      return { slot, pages: pages + more };
    });
    return { age: mean(replayAges(90, runs, pages)), extra };
  };
  const today = play(lost, 15, false), caught = play(lost, 15, true), never = play([], 15, false);
  // Three of the refusals came above twelve requests in ten seconds: half the pace would at best have saved those three half hours.
  const over = ["2026-12-31T18:30", "2026-12-31T22:30", "2026-12-31T23:00"].map(T), slow = play(lost.filter((s) => !over.includes(s)), 8, false);
  assert.equal(caught.extra, lost.length * CATCH.pages, "each lost half hour is made good once, no more");
  assert.ok(today.age - never.age > 15 && caught.age - never.age < 5, `${today.age} today, ${caught.age} caught up, ${never.age} with none lost`);
  assert.ok(slow.age > today.age + 30, `${slow.age} at half the pace`);
});

const facts = (x: Partial<CatchFacts> = {}): CatchFacts => ({ on: true, read: { pages: 15, refused: false }, owed: [{ slot: iso(FROM), pages: 15 }], until: null, now: FROM + 40 * MIN, leftMs: 90_000, sentDay: 6000, limitDay: 7000, ...x });
test("nothing more is read while switched off, paused, refused, late, over the day's limit, or with nothing lost", () => {
  assert.equal(mayRead(facts()).pages, 15);
  const none: Array<Partial<CatchFacts>> = [{ on: false }, { owed: [] }, { read: null }, { read: { pages: 0, refused: true } }, { read: { pages: 4, refused: true } }, { until: FROM + 41 * MIN }, { leftMs: 44_000 }, { limitDay: null }, { sentDay: 7000 }, { sentDay: 8000 }];
  for (const x of none) assert.equal(mayRead(facts(x)).pages, 0, JSON.stringify(x));
  assert.equal(mayRead(facts({ sentDay: 6995 })).pages, 5, "only what the limit leaves");
  assert.equal(mayRead(facts({ owed: [{ slot: "a", pages: 15 }, { slot: "b", pages: 15 }] })).pages, 15, "never more than one ordinary run's pages at once");
});

test("a lost half hour is owed for three hours, less what was made good", () => {
  const list = halves([FROM], FROM + 10 * HALF_HOUR);
  assert.deepEqual(owed(list, {}, FROM + HALF_HOUR), [{ slot: iso(FROM), pages: 15 }]);
  assert.deepEqual(owed(list, { [iso(FROM)]: 9 }, FROM + HALF_HOUR), [{ slot: iso(FROM), pages: 6 }]);
  assert.deepEqual(owed(list, { [iso(FROM)]: 15 }, FROM + HALF_HOUR), []);
  assert.equal(owed(list, {}, FROM + 6 * HALF_HOUR).length, 1);
  assert.equal(owed(list, {}, FROM + 7 * HALF_HOUR).length, 0);
  assert.deepEqual(share([{ slot: "a", pages: 6 }, { slot: "b", pages: 15 }], 10), { a: 6, b: 4 });
});

test("a day's figure: a half hour without a reading is the one before plus 30 minutes, and a day is whole only from its first half hour", () => {
  const d = T("2027-01-02T00:00"), readings = Array.from({ length: 48 }, (_, i) => i).filter((i) => i !== 5).map((i) => ({ slot: iso(d + i * HALF_HOUR), half: 100, nine: 150 }));
  assert.deepEqual(filled(readings, d + 48 * HALF_HOUR)[5], { slot: iso(d + 5 * HALF_HOUR), half: 130, nine: 180, read: false });
  const list: HalfHour[] = [{ slot: iso(d + 5 * HALF_HOUR), how: "without a read", cause: "not started" }];
  assert.deepEqual(days(list, readings, [{ slot: iso(d + 6 * HALF_HOUR), pages: 15 }], d + 48 * HALF_HOUR), [{ day: "2027-01-02", whole: true, lost: 1, half: 100, nineInTen: 150, readings: 47, caughtUp: 15 }]);
  assert.equal(days(list, readings.slice(3), [], d + 48 * HALF_HOUR)[0].whole, false);
  assert.deepEqual(days([], [], [], d), []);
});

test("the catch-up is the run's very last part, so no record that the run writes is read later for it", () => {
  const src = readFileSync(new URL("../ledger.server.ts", import.meta.url), "utf8"), run = src.slice(src.indexOf("export async function runBets("), src.indexOf("/** Totals of the price store"));
  const parts = [...run.matchAll(/part\(trail, "([^"]+)"/g)].map((m) => m[1]);
  assert.equal(parts.at(-1), "catch-up");
  assert.ok(parts.indexOf("strategy") === parts.length - 2, parts.join(", "));
});
