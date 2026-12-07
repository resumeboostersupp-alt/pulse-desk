// The whole-market earnings calendar (every-asset brief addendum, 2026-12-07): the parser against the shape
// api.nasdaq.com answered that day, and the collector's calendar sweep against an in-memory database and a fake fetch.
// No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./test-pglite.ts";
import { parseNasdaqEarningsCalendar } from "./catalysts.ts";
import { calendarDays, calendarThrough, CALENDAR_KEY, CALENDAR_SOURCE, collectCatalysts, loadCatalystIndex, NEXT_KEY, REFUSAL_KEY, SHARED_REFUSAL_KEY, type CalendarStore } from "./catalysts.server.ts";

const NOW = Date.parse("2026-12-07T23:00:00Z");
const TODAY = "2026-12-07";

// Three rows as api.nasdaq.com/api/calendar/earnings?date=2026-12-08 answered on 2026-12-07 (trimmed), plus made-up ones.
const row = (symbol: string, time: string, fq: string, eps: string) => ({ lastYearRptDt: "N/A", lastYearEPS: "N/A", time, symbol, name: symbol, marketCap: "$1", fiscalQuarterEnding: fq, epsForecast: eps, noOfEsts: "1" });
const DAY = (rows: unknown[] | null) => ({ data: { asOf: "Tue, Dec 8, 2026", headers: {}, rows }, message: null, status: { rCode: 200 } });

test("parser: timing, quarter, consensus (brackets are negative), class shares, empty days and wrong shapes", () => {
  const rows = parseNasdaqEarningsCalendar(DAY([row("BHP", "time-not-supplied", "Sep/2026", ""), row("SNPS", "time-after-hours", "Oct/2026", "$3.09"), row("AZO", "time-pre-market", "Nov/2026", "$36.06"), row("LOSS", "time-pre-market", "Oct/2026", "($0.12)"), row("BRK/B", "time-after-hours", "Dec/2026", "$1.00"), row("SNPS", "time-pre-market", "Oct/2026", "$9")]));
  assert.deepEqual(rows, [
    ["BHP", "-", "Sep 2026", null],
    ["SNPS", "a", "Oct 2026", 3.09],
    ["AZO", "b", "Nov 2026", 36.06],
    ["LOSS", "b", "Oct 2026", -0.12],
    ["BRK.B", "a", "Dec 2026", 1],
  ]);
  assert.deepEqual(parseNasdaqEarningsCalendar(DAY(null)), [], "a day with no reports is a read, not a failure");
  assert.equal(parseNasdaqEarningsCalendar(null), null);
  assert.equal(parseNasdaqEarningsCalendar({ data: { rows: "x" } }), null);
  assert.equal(parseNasdaqEarningsCalendar({ status: {} }), null);
});

test("calendar days: weekdays only, today through 45 days ahead", () => {
  const days = calendarDays(TODAY);
  assert.equal(days[0], TODAY);
  assert.equal(days.at(-1), "2027-01-21");
  assert.equal(days.includes("2026-12-12"), false, "Saturday");
  assert.equal(days.length, 34);
});

type Plan = Record<string, unknown[] | null>;
function fakeFetch(calls: string[], plan: Plan, refuse: RegExp | null = null) {
  return async (url: string) => {
    calls.push(url);
    if (refuse?.test(url)) return new Response("<html>denied</html>", { status: 403, headers: { "content-type": "text/html" } });
    const cal = url.match(/calendar\/earnings\?date=(\d{4}-\d{2}-\d{2})/);
    let body: unknown = null;
    if (cal) body = DAY(plan[cal[1]] ?? null);
    else if (/earnings-date/.test(url)) body = { data: { reportText: "X is expected* to report earnings on 03/05/2027 after market close." } };
    else if (/dividends/.test(url)) body = { data: { dividends: { rows: [] } } };
    else if (/calendar\/splits/.test(url)) body = { data: { rows: [] } };
    else if (/ipo\/calendar/.test(url)) body = { data: { priced: { rows: [] } } };
    return new Response(JSON.stringify(body), { status: body ? 200 : 404, headers: { "content-type": "application/json" } });
  };
}

const LISTED = Array.from({ length: 40 }, (_, i) => `S${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`);

test("collector: one calendar request a day covers every listed stock; dated stocks skip their own earnings read", async () => {
  const sql = await migratedDb();
  const calls: string[] = [];
  const plan: Plan = { "2026-12-08": [row("SAA", "time-pre-market", "Oct/2026", "$0.50"), row("NOTLISTED", "time-after-hours", "Oct/2026", "$1")], "2026-12-17": [row("SAB", "time-after-hours", "Nov/2026", "($0.05)")] };
  const note = await collectCatalysts(sql, { fetch: fakeFetch(calls, plan), now: NOW, gapMs: 0, listed: LISTED, finnhubKey: null });
  assert.equal(calls.filter((u) => /calendar\/earnings/.test(u)).length, 34, "every weekday in 45 days, one request each");
  assert.match(note, /calendar: 34 days read, through 2027-01-21, 2 stocks dated/);
  assert.equal(calls.some((u) => /analyst\/SAA\/earnings-date/.test(u)), false, "a dated stock's own earnings read waits");
  assert.ok(calls.some((u) => /quote\/SAA\/dividends/.test(u)), "its dividends are still read");
  const [rec] = await sql<{ value: { earnings: { date: string; timing: string; fiscalQuarter: string; consensus: number; sources: string[] } } }>`select value from kv where key = 'catalysts:SAB'`;
  assert.deepEqual(rec.value.earnings, { date: "2026-12-17", timing: "after the close", fiscalQuarter: "Nov 2026", consensus: -0.05, confirmed: false, sources: [CALENDAR_SOURCE] });
  const [next] = await sql<{ value: { read: string[]; recs: Record<string, unknown>; calendarThrough: string } }>`select value from kv where key = ${NEXT_KEY}`;
  assert.equal(next.value.read.length, LISTED.length, "the calendar read through 30 days covers every listed stock");
  assert.deepEqual(next.value.recs.SAA, { e: ["2026-12-08", "b", 0] });
  assert.equal(next.value.recs.NOTLISTED, undefined, "only covered stocks are stored");
  const idx = await loadCatalystIndex(sql, NOW);
  assert.equal(idx.calendarThrough, "2027-01-21");
  // An hour later nothing on the calendar is due.
  const later: string[] = [];
  await collectCatalysts(sql, { fetch: fakeFetch(later, plan), now: NOW + 3600_000, gapMs: 0, listed: LISTED, finnhubKey: null });
  assert.equal(later.filter((u) => /calendar\/earnings/.test(u)).length, 0);
});

test("collector: near days are read again after 20 hours, far days after 72; a moved date is cleared", async () => {
  const sql = await migratedDb();
  const plan: Plan = { "2026-12-08": [row("SAA", "time-pre-market", "Oct/2026", "$0.50")] };
  await collectCatalysts(sql, { fetch: fakeFetch([], plan), now: NOW, gapMs: 0, listed: ["SAA"], finnhubKey: null });
  const calls: string[] = [];
  const t = NOW + 21 * 3600_000;
  await collectCatalysts(sql, { fetch: fakeFetch(calls, { "2026-12-10": [row("SAA", "time-after-hours", "Oct/2026", "$0.50")] }), now: t, gapMs: 0, listed: ["SAA"], finnhubKey: null });
  const days = calls.map((u) => u.match(/date=([\d-]+)/)?.[1]).filter(Boolean) as string[];
  assert.ok(days.length > 0 && days.every((d) => d <= "2026-12-22" || d > "2027-01-21"), "after 21 hours only days within 14 days, and the day newly inside 45, are due");
  assert.ok(days.includes("2027-01-22"));
  assert.ok(!days.includes("2026-12-07"), "a past day is not read");
  const [rec] = await sql<{ value: { earnings: { date: string; timing: string } } }>`select value from kv where key = 'catalysts:SAA'`;
  assert.equal(rec.value.earnings.date, "2026-12-10");
  // Two days later the calendar no longer lists SAA: its calendar date is cleared so its own read is due.
  const t2 = NOW + 45 * 3600_000;
  const c2: string[] = [];
  await collectCatalysts(sql, { fetch: fakeFetch(c2, {}), now: t2, gapMs: 0, listed: ["SAA"], finnhubKey: null });
  assert.ok(c2.some((u) => /analyst\/SAA\/earnings-date/.test(u)), "the stock's own read takes over");
  const [rec2] = await sql<{ value: { earnings: { date: string; sources: string[] } } }>`select value from kv where key = 'catalysts:SAA'`;
  assert.equal(rec2.value.earnings.date, "2027-03-05");
});

test("collector: a refusal on the calendar stops every Nasdaq read and writes both refusal records", async () => {
  const sql = await migratedDb();
  const calls: string[] = [];
  const note = await collectCatalysts(sql, { fetch: fakeFetch(calls, {}, /calendar\/earnings\?date=2026-12-09/), now: NOW, gapMs: 0, listed: LISTED, finnhubKey: null });
  assert.match(note, /refused \(403\)/);
  assert.equal(calls.filter((u) => /calendar\/earnings/.test(u)).length, 3, "the refused request is the last");
  assert.equal(calls.some((u) => /analyst\/|dividends/.test(u)), false);
  const [own] = await sql<{ value: { status: number } }>`select value from kv where key = ${REFUSAL_KEY}`;
  assert.equal(own.value.status, 403);
  const [shared] = await sql<{ value: Record<string, { status: number }> }>`select value from kv where key = ${SHARED_REFUSAL_KEY}`;
  assert.equal(shared.value["api.nasdaq.com"].status, 403);
  const [next] = await sql<{ value: { read: string[]; calendarThrough: string | null } }>`select value from kv where key = ${NEXT_KEY}`;
  assert.equal(next.value.calendarThrough, "2026-12-08", "covered only through the days read");
  assert.equal(next.value.read.length, 0, "a part-read calendar covers no stock that has no date");
});

test("read-through stops at the first missing or failed weekday", () => {
  const at = new Date(NOW).toISOString();
  const store: CalendarStore = { days: { "2026-12-07": { at, ok: true, rows: [] }, "2026-12-08": { at, ok: false, rows: [] }, "2026-12-09": { at, ok: true, rows: [] } } };
  assert.equal(calendarThrough(store, TODAY, NOW), "2026-12-07");
  assert.equal(calendarThrough({ days: {} }, TODAY, NOW), null);
  assert.equal(CALENDAR_KEY, "catalysts-calendar");
});
