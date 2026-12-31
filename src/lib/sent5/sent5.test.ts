import assert from "node:assert/strict";
import { test } from "node:test";
import { loadEtfFlows } from "../bitcoin-network.server.ts";
import { loadDeribitVol } from "../crypto-derivatives.server.ts";
import type { Sql } from "../db.ts";
import { setSwitch } from "../history/switches.ts";
import { writePacks } from "../screener-every.server.ts";
import { buildLines, pageLines } from "../sent4/lines.server.ts";
import { CREDIT, flowReading, lineOf, MARKETS, MOVE_SAID, NO_SIGNAL, RULE_SAID, surveyReading, swingReading, TITLE, type Line } from "../sent4/lines.ts";
import { fiveDaySums, monthEnd, type DayValue } from "../sent4/rule.ts";
import { migratedDb } from "../test-pglite.ts";
import { sent5Count } from "./count-results.ts";
import { daysDue, dvolDays, dvolSpec, FLOWS, KEEP, SURVEY } from "./keep.ts";
import { beside, checkDays, keepDays, keepSurvey, positionsToCount, surveyFirstRead } from "./keep.server.ts";
import { MORE_CREDIT, MORE_MARKETS, MORE_NOT_HELD } from "./words.ts";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-31T17:00:00Z"); // noon in New York, a Thursday
const day = (back: number, now = NOW) => new Date(now - back * DAY).toISOString().slice(0, 10);
const daily = (n: number, f: (back: number) => number, from = 0): DayValue[] => Array.from({ length: n }, (_, i): DayValue => [day(from + n - 1 - i), f(from + n - 1 - i)]);
const weekdays = (xs: DayValue[]) => xs.filter(([d]) => new Date(`${d}T00:00:00Z`).getUTCDay() % 6 !== 0);
/** Months to November 2026, oldest first. */
const months = (n: number, f: (back: number) => number): DayValue[] => Array.from({ length: n }, (_, i): DayValue => [new Date(Date.UTC(2026, 10 - (n - 1 - i), 1)).toISOString().slice(0, 7), f(n - 1 - i)]);
const more = (id: string) => { const m = MORE_MARKETS.find((x) => x.id === id); assert.ok(m); return m; };
const rowsOf = async (sql: Sql, id: string) => Number((await sql<{ n: number }>`select count(*)::int as n from observations where series_id = ${id}`)[0]?.n);

test("sent5: the running day is never due, 60 missing days are taken at a time from the newest, and only the last ten are looked at again", () => {
  const days = daily(500, () => 1);
  const first = daysDue(days, new Set(), NOW);
  assert.deepEqual([first.length, first[0]?.[0], first.at(-1)?.[0]], [KEEP.perRead, day(60), day(1)]);
  const all = daysDue(days, new Set(days.map((x) => x[0])), NOW);
  assert.deepEqual([all.length, all[0]?.[0]], [10, day(10)]);
  assert.equal(daysDue([[day(401), 1]], new Set(), NOW).length, 0, "older than 400 days is not taken");
});

test("sent5: candles give one close a day, and anything else gives none", () => {
  const at = Date.parse(`${day(2)}T00:00:00Z`);
  assert.deepEqual(dvolDays({ result: { data: [[at + DAY, 1, 1, 1, 41], [at, 1, 1, 1, 40], [at, 1, 1, 1], "x"] } }), [[day(2), 40], [day(1), 41]]);
  assert.deepEqual([dvolDays(null), dvolDays({ result: {} })], [[], []]);
});

test("sent5: five trading days make a sum; a survey is dated to its month's last day", () => {
  assert.deepEqual(fiveDaySums([1, 2, 3, 4, 5, 6].map((v): DayValue => [day(10 - v), v])), [[day(5), 15], [day(4), 20]]);
  assert.deepEqual(fiveDaySums([[day(1), 1]]), []);
  assert.deepEqual([monthEnd("2024-02"), monthEnd("2026-11")], ["2024-02-29", "2026-11-30"]);
});

test("sent5: the survey needs 24 months before it, says how old it is, and ends 75 days after its month began", () => {
  const xs = months(40, (b) => (b === 0 ? 30 : 38 + (b % 5)));
  const closes: DayValue[] = [["2026-11-02", 100], ["2026-11-30", 105], ["2026-12-30", 900]];
  const l = lineOf(more("survey-stocks"), surveyReading(xs, "2026-12-08"), closes, NOW);
  assert.equal(l.said, "US households are less hopeful than usual about US stocks.");
  assert.match(l.how, /they said 30 in 100 on average\. That was lower than in 99 of 100 months of the past ten years/);
  assert.match(l.before, /^US stocks rose 5\.0% in the four weeks to the end of November\. Readings like this are only a little about the price itself/);
  assert.equal(l.age, "Asked in November, which ended 31 days ago. We first saw the answers on December 8");
  assert.equal(lineOf(more("survey-stocks"), surveyReading(xs, null), closes, NOW).age, "Asked in November, which ended 31 days ago");
  assert.match(lineOf(more("survey-stocks"), surveyReading(xs.slice(-24), null), closes, NOW).said, /We do not hold enough past/);
  assert.equal(lineOf(more("survey-stocks"), surveyReading(xs, null), closes, Date.parse("2027-01-15T17:00:00Z")).step, "less", "day 75");
  assert.match(lineOf(more("survey-stocks"), surveyReading(xs, null), closes, Date.parse("2027-01-16T17:00:00Z")).said, /from November, which is too old/);
});

test("sent5: money in and money out are named for what they are, however unusual", () => {
  const says = (newest: number, before: number) => {
    const l = lineOf(more("bitcoin-flows"), flowReading(weekdays(daily(300, (b) => (b <= 7 ? newest : before + (b % 5)), 1))), [], NOW);
    return [l.step, l.said];
  };
  assert.deepEqual(says(9e8, 1e8), ["more", "More money than usual went into bitcoin funds."]);
  const out = lineOf(more("bitcoin-flows"), { date: day(1), place: 0.04, net: null, value: -1.84e9 }, [], NOW);
  assert.match(out.how, /\$1\.8 billion more came out than went in.*Even more came out on 4 of 100 days of the past year\./);
  assert.deepEqual(says(-9e8, 1e8), ["less", "More money than usual came out of bitcoin funds."]);
  assert.deepEqual(says(-1e8, -9e8), ["more", "Money came out of bitcoin funds, but less than is usual."]);
  assert.deepEqual(says(1e8, 9e8), ["less", "Money went into bitcoin funds, but less than is usual."]);
  assert.equal(flowReading(weekdays(daily(120, () => 1, 1)))?.place, null, "half a year of trading days is needed");
  assert.match(lineOf(more("bitcoin-flows"), flowReading(weekdays(daily(300, () => 1, 8))), [], NOW).said, /too old/);
});

test("sent5: the options gauge needs 180 earlier means of seven days in a row", () => {
  const r = swingReading(daily(300, (b) => (b < 8 ? 90 : 40 + (b % 5)), 1));
  assert.deepEqual([r?.date, r?.place], [day(1), 1]);
  assert.match(lineOf(more("ether-swing"), r, [], NOW).how, /how far the price may move, not which way/);
  assert.equal(swingReading(daily(186, () => 40, 1))?.place, null);
  assert.equal(swingReading(daily(187, () => 40, 1))?.place, 0.5);
});

test("sent5: every line can be said without a word that asks for a trade, and its count is the registered one", () => {
  for (const m of MORE_MARKETS) for (const place of [0.03, 0.5, 0.97]) for (const value of [-2.4e9, 0, 4e8]) {
    const l = lineOf(m, { date: day(1), place, net: null, value }, [], NOW);
    assert.doesNotMatch(`${l.said} ${l.how} ${l.before}`, /\bbuy|\bsell|should|signal|—|undefined|NaN/i);
  }
  assert.equal(new Set([...MARKETS, ...MORE_MARKETS].map((m) => m.id)).size, MARKETS.length + MORE_MARKETS.length);
  assert.equal(Object.values(sent5Count.forward).some((f) => f.open), false);
  for (const r of sent5Count.rows) assert.ok(r.last <= "2022-12-31" && [...MARKETS, ...MORE_MARKETS].some((m) => (m.count ?? m.id) === r.market), r.market);
});

test("sent5: nothing is kept while the switch is off; on, the past fills 60 days a read and a repeat writes nothing", async () => {
  const sql = await migratedDb(), days = weekdays(daily(400, (b) => b * 1e6));
  assert.equal(await keepDays(sql, FLOWS, days, NOW), 0);
  assert.equal(await rowsOf(sql, FLOWS.seriesId), 0);
  await setSwitch(sql, "mood-days", true);
  const want = days.filter(([d]) => d < day(0)).length;
  let got = 0, reads = 0;
  for (; got < want && reads < 10; reads++) got += await keepDays(sql, FLOWS, days, NOW + reads * 3 * 3_600_000 / 10);
  assert.deepEqual([got, reads, await rowsOf(sql, FLOWS.seriesId)], [want, Math.ceil(want / KEEP.perRead), want]);
  assert.equal(await keepDays(sql, FLOWS, days, NOW + DAY / 8), 0);
  const [known] = await sql<{ early: number }>`select count(*) filter (where known_at < ${new Date(NOW).toISOString()}::timestamptz)::int as early from observations`;
  assert.equal(Number(known?.early), 0, "an old day is known from the day we read it, not before");
});

test("sent5: a change within ten days stands beside the first number; a day over three years old goes; the limit holds", async () => {
  const sql = await migratedDb();
  await setSwitch(sql, "mood-days", true);
  // Four years back: the store's door turns away a reading known in the future of the real clock.
  const then = NOW - 4 * 366 * DAY, d = (back: number) => day(back, then);
  await keepDays(sql, dvolSpec("BTC"), [[d(20), 40], [d(2), 41]], then);
  assert.equal(await keepDays(sql, dvolSpec("BTC"), [[d(20), 50], [d(2), 42], [d(1), 43]], then), 2, "the new day and the change, not the old change");
  const vals = await sql<{ value: number }>`select value from observations where series_id = ${dvolSpec("BTC").seriesId} order by period_start, revision`;
  assert.deepEqual(vals.map((x) => Number(x.value)), [40, 41, 42, 43]);
  await keepDays(sql, dvolSpec("BTC"), [[day(1), 44]], NOW);
  assert.equal(await rowsOf(sql, dvolSpec("BTC").seriesId), 1);
  await sql`insert into observations (series_id, period_start, period_end, value, known_at) select ${FLOWS.seriesId}, d::date, d::date, 1, now() from generate_series('2000-01-01'::date, '2000-01-01'::date + ${KEEP.maxRows - 2}::int, interval '1 day') d`;
  assert.equal(await keepDays(sql, dvolSpec("ETH"), [[day(1), 44]], NOW), 0);
});

test("sent5: the first month noted is not passed off as a release; the next one is", async () => {
  const sql = await migratedDb();
  await setSwitch(sql, "mood-days", true);
  await keepSurvey(sql, [["2025-10", 40], ["2025-11", 38]], Date.parse("2025-12-20T17:00:00Z"));
  assert.equal(await surveyFirstRead(sql, "2025-11"), null);
  const jan = Date.parse("2026-01-08T17:00:00Z");
  await keepSurvey(sql, [["2025-11", 38], ["2025-12", 39]], jan);
  await keepSurvey(sql, [["2025-11", 38], ["2025-12", 39]], jan + DAY);
  assert.equal(await surveyFirstRead(sql, "2025-12"), "2026-01-08");
  assert.equal(await rowsOf(sql, SURVEY.seriesId), 2);
});

test("sent5: the feeds' own reads fill the store, ask nothing more, and a failing keeper never fails a feed", async () => {
  const sql = await migratedDb(), asked: string[] = [];
  const at = (b: number) => Date.parse(`${day(b)}T00:00:00Z`);
  const fake = (async (input: unknown) => {
    const url = String(input);
    asked.push(url);
    const body = url.includes("tftc") ? { updatedThrough: day(1), days: weekdays(daily(40, () => 1.4e8)).map(([date, netFlowUsd]) => ({ date, netFlowUsd })) }
      : url.includes("volatility_index") ? { result: { data: Array.from({ length: 31 }, (_, i) => [at(30 - i), 40, 42, 39, 41]) } }
      : { result: [] };
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  await loadEtfFlows({ sql, fetch: fake, now: NOW });
  assert.equal(await rowsOf(sql, FLOWS.seriesId), 0);
  await sql`delete from kv where key like 'feed:%'`;
  await setSwitch(sql, "mood-days", true);
  asked.length = 0;
  assert.equal((await loadEtfFlows({ sql, fetch: fake, now: NOW })).data?.days.length, 29, "the page still gets the days it got, the running one among them");
  assert.ok((await loadDeribitVol({ sql, fetch: fake, now: NOW })).data);
  assert.equal(asked.length, 7, "one read of the fund file, six of Deribit, as before");
  assert.equal(await rowsOf(sql, FLOWS.seriesId), 28);
  assert.deepEqual([await rowsOf(sql, dvolSpec("BTC").seriesId), await rowsOf(sql, dvolSpec("ETH").seriesId)], [30, 30]);
  const c = await checkDays(sql);
  assert.deepEqual([c.on, c.held.length, c.held.every((r) => r.known_too_early === 0)], [true, 3, true]);
  await beside(async () => { throw new Error("made up"); }, sql);
});

test("sent5: positions for the count stop at the end of 2022, in the query", async () => {
  const sql = await migratedDb();
  for (const [d, long, read] of [["2022-12-27", 10, 1], ["2022-12-27", 12, 2], ["2023-01-03", 99, 1]] as const)
    await sql`insert into futures_positions (code, day, read_at, open_interest, dealer_long, dealer_short, manager_long, manager_short, fund_long, fund_short) values ('098662', ${d}::date, now() + ${read} * interval '1 minute', 100, 0, 0, 0, 0, ${long}, 5)`;
  const got = await positionsToCount(sql);
  assert.deepEqual(got.weeks, { "098662": [["2022-12-27", 7]] });
  assert.ok(got.notHeld.includes("S&P 500"));
});

test("sent5: the four lines come only with their own switch, after fear in US stocks", async () => {
  const sql = await migratedDb();
  await sql`insert into kv (key, value, at) values ('feed:sentiment-sce', ${JSON.stringify({ at: NOW, data: months(60, (b) => 38 + (b % 5)) })}::jsonb, now())`;
  const pack = { d: daily(200, () => 0).map((x) => x[0]), c: daily(200, (b) => 300 - b).map((x) => x[1]), v: Array.from({ length: 200 }, () => null) };
  await writePacks(sql, [{ symbol: "SPY", pack, longRead: null, reseed: false }]);
  await setSwitch(sql, "mood-days", true);
  for (let i = 0; i < 7; i++) await keepDays(sql, FLOWS, weekdays(daily(400, (b) => b * 1e6)), NOW);
  await setSwitch(sql, "fear-lines", true);
  const later = NOW + 60_000;
  assert.equal((await pageLines(sql, later))?.length, MARKETS.length);
  await setSwitch(sql, "mood-days-lines", true);
  const on = await pageLines(sql, later);
  assert.deepEqual(on?.slice(0, 5).map((l) => l.id), ["stocks", ...MORE_MARKETS.map((m) => m.id)]);
  const survey = on?.find((l) => l.id === "survey-stocks");
  assert.ok(survey?.step && survey.move != null, "the price of ten weeks back is read too");
  assert.equal((await buildLines(sql, later, true)).lines.find((l) => l.id === "bitcoin-flows")?.step, "less");
  assert.match(on?.find((l) => l.id === "ether-swing")?.said ?? "", /nothing is stored/);
  await setSwitch(sql, "fear-lines", false);
  assert.equal(await pageLines(sql, later), null);
});

if (process.env.SENT5_PRINT) {
  // Made-up readings, for the two readers of the wording.
  const say = (l: Line) => `* ${l.said} [${l.age}]\n    ${l.how}\n    ${l.before}`;
  const made: Record<string, [string, number, number]> = { "survey-stocks": ["2026-11-30", 0.93, 43.2], "bitcoin-flows": [day(1), 0.04, -1.84e9], "bitcoin-swing": [day(1), 0.95, 71], "ether-swing": [day(1), 0.55, 62] };
  const ls = MORE_MARKETS.map((m) => { const x = made[m.id]; return lineOf(m, x ? { date: x[0], place: x[1], net: null, value: x[2], firstRead: "2026-12-08" } : null, daily(80, (b) => 100 + b * (m.id === "survey-stocks" ? -0.1 : 0.4)), NOW); });
  const old = MARKETS.slice(0, 3).map((m, i) => lineOf(m, { date: day(2), place: [0.97, 0.5, 0.06][i] ?? null, net: 1 }, daily(80, (b) => 100 + b * 0.1), NOW));
  const all = [...old.slice(0, 1), ...ls, ...old.slice(1)], odd = all.filter((l) => l.step !== "usual"), same = all.filter((l) => l.step === "usual");
  console.log([TITLE, NO_SIGNAL, RULE_SAID, "", `Not as usual (${odd.length} of ${all.length})`, ...odd.map(say), "", `About as usual (${same.length})`, ...same.map(say), "", "What we cannot say, and where this comes from", MORE_NOT_HELD, MOVE_SAID, `${CREDIT} ${MORE_CREDIT}`].join("\n"));
}
