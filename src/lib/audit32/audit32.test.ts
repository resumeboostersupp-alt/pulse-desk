// audit32: the clock of daily prices. The guard on made-up charts whose clock is known, the graders that take a coin's
// close by its own day, the store-only comparison, and refused papers that must not stay first in line. No real request
// (scripts/audit32-suite.test.mjs); every time is given except the readers' own deadlines.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import { CLOCK, CLOCK_ALARM_SQL, CLOCKS_KEY, clockOf, type OBar } from "./price-clock.ts";

aliasImports({ "@/lib/db": DB_STUB });
const { barsOf, clockNotes, closesAgainstStored, seeing } = await import("./clocks.server.ts");
const { coinClosesByDay } = await import("./coin-closes.server.ts");
const { SecRefused } = await import("../outside/sec-facts.ts");
type Sql = Parameters<typeof coinClosesByDay>[0];
const kvPut = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
const kvGet = async <T,>(sql: Sql, key: string) => (await sql<{ value: T }>`select value from kv where key = ${key}`)[0]?.value;
const far = () => Date.now() + 60_000;

/** Bars of a price that never stops trading; `start`: the close is a price from just after the open. `step`: the smallest change quoted. */
function series(n: number, o: { start?: boolean; step?: number; gap?: number } = {}): OBar[] {
  let seed = 11, p = 100;
  const u = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) + 0.5) / 2 ** 32;
  const q = (x: number) => (o.step ? Math.round(x / o.step) * o.step : x);
  return Array.from({ length: n }, () => {
    const open = p, path = [p];
    for (let i = 0; i < 24; i++) path.push((p *= 1 + 0.004 * (u() - 0.5)));
    const close = o.start ? open * (1 + 0.00002 * (u() - 0.5)) : p;
    if (o.gap) p *= 1 + o.gap * (u() - 0.5);
    return { o: q(open), h: q(Math.max(...path, close)), l: q(Math.min(...path, close)), c: q(close) };
  });
}
const chart = (bars: OBar[], kind: string) => ({ chart: { result: [{ meta: { instrumentType: kind }, timestamp: bars.map((_, i) => 1.7e9 + i * 86400), indicators: { quote: [{ open: bars.map((b) => b.o), high: bars.map((b) => b.h), low: bars.map((b) => b.l), close: bars.map((b) => b.c) }] } }] } });

test("a close from the start of the day is seen; one from the end, one with gaps overnight, and a thin market's are not", () => {
  const bad = clockOf(series(100, { start: true }));
  assert.equal(bad.says, "start");
  assert.ok(bad.atOpen! >= 0.9 && bad.withYesterday! > 0.95);
  assert.equal(clockOf(series(100)).says, "end");
  assert.equal(clockOf(series(100, { gap: 0.03 })).says, "end");
  assert.notEqual(clockOf(series(100, { step: 1 })).says, "start", "a market quoted in coarse steps");
  assert.equal(clockOf(series(100).map((b) => ({ o: b.c, h: b.c, l: b.c, c: b.c }))).says, "too few", "one price a day says nothing");
  assert.equal(clockOf(series(15)).says, "too few");
});

test("the measured kinds: every currency stretch is seen, hardly anything else", () => {
  const kept = JSON.parse(readFileSync(new URL("../../../research/audit32/clock.json", import.meta.url), "utf8")) as { bars: unknown; kinds: Record<string, { stretchesOf60: number; stretchesSayingStart: number; saysStart: number; series: number }> };
  assert.deepEqual(kept.bars, { ...CLOCK });
  const { CURRENCY, ...others } = kept.kinds;
  assert.deepEqual([CURRENCY.saysStart, CURRENCY.stretchesSayingStart], [CURRENCY.series, CURRENCY.stretchesOf60]);
  assert.equal(Object.values(others).reduce((s, k) => s + k.saysStart, 0), 0);
  assert.ok(Object.values(others).reduce((s, k) => s + k.stretchesSayingStart, 0) <= 2);
});

test("the notes keep what passed, and the alarm names any market but a currency", async () => {
  const sql = (await migratedDb()) as Sql, notes = clockNotes(Date.now());
  const answers: Record<string, unknown> = { "EURUSD=X": chart(series(100, { start: true }), "CURRENCY"), "GC=F": chart(series(100), "FUTURE") };
  const f = seeing(async (url: string) => new Response(JSON.stringify(answers[decodeURIComponent(url.split("/chart/")[1].split("?")[0])]), { headers: { "content-type": "application/json" } }), notes.see);
  for (const s of Object.keys(answers)) assert.deepEqual(await (await f(`https://x/v8/finance/chart/${encodeURIComponent(s)}?a=1`)).json(), answers[s], "handed on as it came");
  assert.equal(await notes.keep(sql), 2);
  assert.equal(barsOf(answers["GC=F"])!.bars.length, 99, "the newest bar may still be running");
  const alarm = async () => (await sql.query<{ bad: number; which: string | null }>(CLOCK_ALARM_SQL))[0];
  assert.deepEqual(await alarm(), { bad: 0, which: null });
  const later = clockNotes(Date.now());
  later.see(chart(series(100, { start: true }), "FUTURE"), "HG=F");
  later.see({ odd: 1 }, "X");
  await later.keep(sql);
  assert.deepEqual(await alarm(), { bad: 1, which: "HG=F (future)" });
  assert.deepEqual(Object.keys((await kvGet<Record<string, unknown>>(sql, CLOCKS_KEY))!).sort(), ["EURUSD=X", "GC=F", "HG=F"]);
});

const row = (sql: Sql, kind: string, slot: string, detail: unknown) => sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${kind}, 'day', ${slot}, now(), null, ${JSON.stringify(detail)}::jsonb)`;

test("a coin's close is found under the day it closed, not under the session it was stored in", async () => {
  const sql = (await migratedDb()) as Sql;
  // Wednesday's row was written before midnight UTC and holds Tuesday's coin close; Thursday's holds Wednesday's; Friday's after midnight, Friday's.
  const b = (day: string, close: number) => ({ ids: ["BTC-USD", "GC=F"], kinds: ["crypto", "futures"], barDays: [day, day], closes: [close, 1] });
  await row(sql, "breakout-day", "2027-01-06", b("2027-01-05", 50));
  await row(sql, "breakout-day", "2027-01-07", b("2027-01-06", 60));
  await row(sql, "breakout-day", "2027-01-08", b("2027-01-08", 80));
  await row(sql, "sig23-coins-day", "2027-01-07", { rows: [["BTC-USD", 1, 70], ["ETH-USD", null, 7]] });
  const got = await coinClosesByDay(sql, ["2027-01-06", "2027-01-07", "2027-01-08", "2027-01-11"]);
  assert.deepEqual(Object.fromEntries(got), { "BTC-USD|2027-01-06": 60, "BTC-USD|2027-01-08": 80, "BTC-USD|2027-01-07": 70, "ETH-USD|2027-01-07": 7 });
});

test("the store alone shows the hour a close was taken", async () => {
  const sql = (await migratedDb()) as Sql;
  const t0 = Date.parse("2027-01-04T00:00:00Z"), at = (h: number) => 1 + 0.01 * Math.sin(h / 7) + h * 0.0004;
  for (let h = -24; h < 24 * 6; h++) await sql`insert into price_points (symbol, kind, at, price) values ('EURUSD=X', 'fx', ${new Date(t0 + h * 3600_000 + 60_000).toISOString()}::timestamptz, ${at(h)})`;
  for (let d = 0; d < 4; d++) await row(sql, "sig23-fx-day", new Date(t0 + d * 86400_000).toISOString().slice(0, 10), { rows: [["EURUSD", 1, at(24 * d), at(24 * d + 24)], ["EURTRY", 1, 5]] });
  const r = (await closesAgainstStored(sql)) as { kinds: Record<string, { compared: number; nearestHours: Array<{ hour: number; middleGapBp: number }> }> };
  assert.equal(r.kinds.currencies.nearestHours[0].hour, 0);
  assert.equal(r.kinds["currencies, end of day"].nearestHours[0].hour, 24);
  assert.equal(r.kinds.coins.compared, 0);
});

test("fails to deliver: a refused file is not first in line again after the pause", async () => {
  const sql = (await migratedDb()) as Sql, { runFtd, FTD_KEY } = await import("../history/ftd.server.ts"), now = Date.parse("2026-12-30T12:00:00Z");
  const asked: string[] = [], download = async (u: string): Promise<never> => { asked.push(u); throw new SecRefused(403); };
  assert.match(await runFtd(sql, far(), { force: true, contact: true, now, download }), /refused \(403\)/);
  await runFtd(sql, far(), { force: true, contact: true, now: now + 25 * 3600_000, download });
  assert.equal(asked.length, 2);
  assert.notEqual(asked[0], asked[1]);
  assert.equal(Object.keys((await kvGet<{ missing: object }>(sql, FTD_KEY))!.missing).length, 2);
});

test("IPOs: a refused company list is set aside; a refused day is asked once more, then passed over", async () => {
  const sql = (await migratedDb()) as Sql, { runIpos, STATE_KEY } = await import("../catalysts6/ipos.server.ts"), now = Date.parse("2026-12-15T17:00:00Z");
  await sql`insert into ipo_companies (cik, company, priced) values ('11', 'FIRST', '2026-12-10'), ('12', 'SECOND', '2026-12-09')`;
  await kvPut(sql, STATE_KEY, { next: "2026-12-16" });
  const asked: string[] = [], base = { contact: true, pace: async () => undefined };
  const lists = { ...base, text: async () => null, submissions: async (c: string): Promise<never> => { asked.push(String(Number(c))); throw new SecRefused(403); } };
  assert.match(await runIpos(sql, far(), { ...lists, now }), /set aside/);
  await runIpos(sql, far(), { ...lists, now: now + 25 * 3600_000 });
  assert.deepEqual(asked, ["11", "12"]);
  await sql`delete from kv where key = 'sec-refusal'`;
  await kvPut(sql, STATE_KEY, { next: "2026-12-10" });
  const listing = JSON.stringify({ directory: { item: ["20261210", "20261211", "20261214"].flatMap((d) => [`company.${d}.idx`, `form.${d}.idx`, `master.${d}.idx`]).map((name) => ({ name })) } });
  const days = { ...base, submissions: async () => null, text: async (u: string) => { if (u.includes("index.json")) return listing; throw new SecRefused(403); } };
  assert.match(await runIpos(sql, far(), { ...days, now }), /asked once more/);
  assert.equal((await kvGet<{ next: string }>(sql, STATE_KEY))!.next, "2026-12-10");
  assert.match(await runIpos(sql, far(), { ...days, now: now + 25 * 3600_000 }), /passed over/);
  assert.equal((await kvGet<{ next: string }>(sql, STATE_KEY))!.next, "2026-12-11");
});

test("insiders: a refused form is not asked for again when the list is read anew, and a refused list waits a week", async () => {
  const sql = (await migratedDb()) as Sql, { loadInsiderFilings } = await import("../insider-filings.server.ts"), now = Date.parse("2026-12-15T17:00:00Z"), DAY = 86400_000;
  const recent = { accessionNumber: ["0000000011-26-000002", "0000000011-26-000001"], filingDate: ["2026-12-11", "2026-12-10"], form: ["4", "4"], primaryDocument: ["xslF345X05/a.xml", "xslF345X05/b.xml"], reportDate: ["2026-12-10", "2026-12-09"] };
  const asked: string[] = [];
  const deps = { sql, tickers: async () => ({ WIDG: "0000000011" }), pace: async () => undefined, submissions: async () => ({ filings: { recent } }), form4: async (_: string, r: { accession: string }) => { asked.push(r.accession); if (r.accession.endsWith("2")) throw new SecRefused(403); return null; } };
  assert.equal((await loadInsiderFilings("WIDG", now, deps)).paused, true);
  await loadInsiderFilings("WIDG", now + 1.1 * DAY, deps);
  await loadInsiderFilings("WIDG", now + 2.2 * DAY, deps);
  assert.equal(asked.filter((a) => a.endsWith("2")).length, 1);
  assert.ok(asked.some((a) => a.endsWith("1")), "the next form is read");
  let lists = 0;
  const no = { ...deps, submissions: async (): Promise<never> => { lists++; throw new SecRefused(403); } };
  for (const d of [4, 5.5, 7, 9]) await loadInsiderFilings("WIDG", now + d * DAY, no);
  assert.equal(lists, 1);
  await loadInsiderFilings("WIDG", now + 12 * DAY, no);
  assert.equal(lists, 2);
});
