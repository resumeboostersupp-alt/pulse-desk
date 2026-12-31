// audit33: a day the register names has somebody who acts on it. Nothing here compares a register day with today's date: a
// day that goes by never turns this file red. The Data status page says so instead (the last tests, on made-up entries).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import type { Entry } from "../algo10/calendar.ts";
import { judgedBy, notJudged } from "../algo11/judges.ts";
import { routeIds } from "../algo21/counted.server.ts";
import type { Sql } from "../db.ts";
import { DATASETS } from "../data-status/registry.ts";
import { verdictFor, verdictState } from "../test-ledger.ts";
import { migratedDb } from "../test-pglite.ts";
import { DAYS_ALARM_SQL, lookDaysOf, NOT_THEIR_DAY, ownDays, passedDays, READINGS, type Reading } from "./dated.ts";
import { keepPassedDays, testDays } from "./dated.server.ts";

const root = (p: string) => new URL(`../../../${p}`, import.meta.url);
const register = (JSON.parse(readFileSync(root("research/register.json"), "utf8")) as { entries: Entry[] }).entries;
const state = new Map<string, string>();
for (const e of register) state.set(e.id, verdictState((await verdictFor(e.id, register)).verdict));
const lookDays = lookDaysOf(register);
const placed = new Set([...(await routeIds(Date.parse("2026-12-31T12:00:00Z"))), ...judgedBy.flatMap(([, , ids]) => ids), ...notJudged.flatMap(([, ids]) => ids), ...READINGS.map((r) => r.id), ...NOT_THEIR_DAY.flatMap(([, ids]) => ids)]);
const namesADay = (e: Entry) => ownDays(e, lookDays).length > 0 || (lookDays.get(e.id)?.size ?? 0) > 0;
const lost = (list: readonly Entry[]) => list.filter((e) => ["open", "record"].includes(state.get(e.id) ?? "open") && !placed.has(e.id) && namesADay(e)).map((e) => e.id);

test("every entry still open, and every described record, that names a day has a judge, a call or a reason", () => {
  assert.deepEqual(lost(register), [], "name who reads it: a judge in algo11, a line in READINGS, or NOT_THEIR_DAY with the reason (audit33/dated.ts)");
});

test("a new entry with a day and nobody to read it fails; one that repeats another entry's day does not", () => {
  const e = (id: string, words: Record<string, unknown>): Entry => ({ id, registered: "2027-01-05T10:00Z", ...words });
  assert.deepEqual(lost([
    e("2027-01-05-a-forward", { passRule: "Judged once on 2027-06-30." }),
    e("2027-01-05-b-described", { describes: "No pass or fail.", test: "None. Read once after 20 sessions (or on 2027-03-01 if fewer)." }),
    e("2027-01-05-c-expected", { expected: "At least one row is kept by 2027-02-01." }),
    e("2027-01-05-d-in-a-list", { rules: ["Nothing else.", "Decided from 2027-02-01 on."] }),
  ]), ["2027-01-05-a-forward", "2027-01-05-b-described", "2027-01-05-c-expected", "2027-01-05-d-in-a-list"]);
  assert.deepEqual(lost([
    e("2027-01-05-e-no-day", { passRule: "Judged at 300 rows." }),
    e("2027-01-05-f-its-own-day", { rule: "Rows written before 2027-01-05 are not read." }),
    e("2027-01-05-g-change", { amends: "2026-12-06-h10-gap-sightings", rule: "The one reading on 2027-03-06 is given by rule." }),
    e("2027-01-05-h-looks-back", { why: "It was to be read on 2027-02-01.", unchanged: "Judged on 2027-06-30." }),
  ]), []);
});

test("the lists hold: known entries, one place each, and every named call exists in the code", () => {
  const ids = [...READINGS.map((r) => r.id), ...NOT_THEIR_DAY.flatMap(([, x]) => x)];
  assert.deepEqual(ids.filter((id, i) => !state.has(id) || ids.indexOf(id) !== i), []);
  const text = (p: string) => readFileSync(root(p), "utf8");
  const files: Record<string, string> = { "/api/jobs": text("src/routes/api/jobs.ts"), "/api/bets14": text("src/routes/api/bets14.ts"), "/api/collect": text("src/routes/api/collect.ts") + text("src/lib/audit1/audit1.server.ts") + text("src/lib/e2e4/checks.server.ts") + text("src/lib/e2e9/checks.server.ts") };
  for (const r of READINGS) {
    assert.match(r.from, /^20\d\d-\d\d-\d\d$/, r.id);
    assert.ok(!r.to || r.to > r.from, r.id);
    if (r.heldUntil) assert.ok(/^20\d\d-\d\d-\d\d$/.test(r.heldUntil) && r.heldUntil > r.from, r.id);
    if (r.written) assert.ok(existsSync(root(r.written)), `${r.id}: ${r.written} is not there`);
    if (!r.call) continue;
    const [path, query] = r.call.split("?");
    for (const [k, v] of new URLSearchParams(query ?? "")) assert.ok((files[path] ?? "").includes(`"${v}"`) && (files[path] ?? "").includes(`"${k}"`), `${r.call}: ${k}=${v} is not in the code`);
  }
  for (const [why] of NOT_THEIR_DAY) assert.ok(why.length > 40, why);
  // "Nothing in the code reads it" is for what was found on 2026-12-31. A later entry brings its reader with it.
  assert.deepEqual(READINGS.filter((r) => !r.call && r.id.slice(0, 10) > "2026-12-31").map((r) => r.id), []);
});

const made: Entry[] = [
  { id: "2027-01-01-one-day", registered: "2027-01-01", passRule: "Judged once on 2027-03-01." },
  { id: "2027-01-01-two-looks", registered: "2027-01-01", sequential: { checkpoints: [{ date: "2027-02-01" }, { date: "2027-04-01" }] } },
  { id: "2027-01-01-described", registered: "2027-01-01", passRule: "None: descriptive." },
  { id: "2027-01-01-by-count", registered: "2027-01-01", passRule: "Judged at 300 rows." },
];
const calls: Reading[] = [{ id: "2027-01-01-described", from: "2027-02-10", call: "/api/jobs?mode=x", how: "Read it." }];
const named = (today: string, over: { open?: string[]; written?: number; kept?: boolean; calls?: Reading[] } = {}) =>
  passedDays(made, today, (id) => (over.open ?? made.map((e) => e.id)).includes(id), () => over.written ?? 0, () => over.kept ?? false, over.calls ?? calls).map((p) => `${p.id.slice(11)} ${p.day}`);

test("a passed day is named after a week, until its answer is written down", () => {
  assert.deepEqual(named("2027-02-07"), []);
  assert.deepEqual(named("2027-02-08"), ["two-looks 2027-02-01"]);
  assert.deepEqual(named("2027-02-17"), ["two-looks 2027-02-01", "described 2027-02-10"]);
  assert.deepEqual(named("2027-03-08", { written: 1 }), ["described 2027-02-10"], "the first look of each is written down; the second is not due");
  assert.deepEqual(named("2027-04-08", { written: 1, calls: [{ ...calls[0], written: "research/x.md" }] }), ["two-looks 2027-04-01"]);
  assert.deepEqual(named("2027-04-08", { open: [], calls: [{ ...calls[0], written: "research/x.md" }] }), [], "with every verdict written there is nothing to name");
  assert.deepEqual(named("2027-04-08", { written: 1, calls: [{ ...calls[0], heldUntil: "2027-06-01" }] }), ["two-looks 2027-04-01"], "a reading whose contracts another test still holds is not late");
  assert.deepEqual(named("2027-06-08", { open: ["2027-01-01-described"], calls: [{ ...calls[0], heldUntil: "2027-06-01" }] }), ["described 2027-02-10"]);
  const why = (kept: boolean) => passedDays(made, "2027-02-08", () => true, () => 0, () => kept, []).map((p) => p.why);
  assert.deepEqual([why(true), why(false)], [["its answer is stored and waits to be written down"], ["no answer is stored"]]);
});

test("on the day this list was made no entry of the register was late, and a year on it only has more to say", () => {
  const at = (today: string) => passedDays(register, today, (id) => state.get(id) === "open", () => 0, () => false);
  assert.deepEqual(at("2026-12-31"), []);
  assert.ok(at("2028-01-10").length >= at("2027-07-10").length);
});

test("the page's line: the daily check keeps the list, an answer is known by its key alone, and the alarm names the test", async () => {
  const sql = (await migratedDb()) as Sql, at = Date.parse("2027-02-09T12:00:00Z");
  const alarm = async () => (await sql.query<{ bad: number; which: string | null }>(DAYS_ALARM_SQL))[0];
  assert.deepEqual(await alarm(), { bad: 0, which: null });
  await keepPassedDays(sql, at, made, () => true);
  assert.deepEqual(await alarm(), { bad: 1, which: "2027-01-01-two-looks (2027-02-01: no answer is stored)" });
  await sql`insert into kv (key, value, at) values ('algo7-look:2027-01-01-two-looks#part:0', '{}'::jsonb, now())`;
  await keepPassedDays(sql, at, made, () => true);
  assert.match((await alarm()).which ?? "", /its answer is stored and waits/);
  const row = DATASETS.find((d) => d.id === "test-days");
  assert.ok(row && row.validity?.[0]?.sql === DAYS_ALARM_SQL);
  const route = await testDays(sql, at, made);
  assert.equal(route.waiting.length, READINGS.filter((r) => !r.written).length);
  assert.deepEqual(route.passed.map((p) => p.id), ["2027-01-01-two-looks"]);
});
