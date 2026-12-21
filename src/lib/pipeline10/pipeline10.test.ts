// pipeline10: the sessions Yahoo's batched daily answer leaves out. Closes are stored rows read on 2026-12-21 (audit1
// symbols) and the saved answers in the repo; the walks around them are made up. No outside host.
//   node --experimental-strip-types --test src/lib/pipeline10/pipeline10.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import { isSession, previousSession } from "../nyse-calendar.ts";
import { sessionMetrics } from "../screens.ts";
import { measureOn } from "../symbol-master.ts";
import { labelsAfter } from "../explosive-board.ts";
import { parseSpark } from "../live-now.ts";
import { fundTrend, sparkDaily, usTrend } from "../fund-trends.ts";
import { futuresPrior } from "../futures-prior.ts";
import { packHoles } from "../pipeline9/pack-holes.ts";
import { closesOf, daysNeeded, fillFrom, missingSessions, onLine, onLineToTheCent, usListing, type Closes } from "./dropped.ts";
import { droppedNote, fillDropped } from "./dropped.server.ts";
import { judgeMissing, positionErrors, readDroppedDays } from "./report.server.ts";

aliasImports({ "@/lib/db": DB_STUB });
type Db = Awaited<ReturnType<typeof migratedDb>>;

const sessionsTo = (last: string, n: number): string[] => {
  const out = [last];
  while (out.length < n) out.unshift(previousSession(out[0]));
  return out;
};
const without = (s: Closes, day: string): Closes => ({ days: s.days.filter((d) => d !== day), closes: s.closes.filter((_, i) => s.days[i] !== day) });
const near = (a: number | null | undefined, b: number) => assert.ok(a != null && Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const putCloses = (sql: Db, s: string, rows: ReadonlyArray<readonly [string, number]>, source = "yahoo-spark") =>
  sql.query("insert into closes_daily (symbol, day, close, source) select $1, t.d::date, t.c, $4 from unnest($2::text[], $3::float8[]) as t(d, c)", [s, rows.map((r) => r[0]), rows.map((r) => r[1]), source]);
const eod = (sql: Db, s: string, rows: ReadonlyArray<readonly [string, number]>) =>
  sql.query("insert into marketstack_eod (symbol, day, close) select $1, t.d::date, t.c from unnest($2::text[], $3::float8[]) as t(d, c)", [s, rows.map((r) => r[0]), rows.map((r) => r[1])]);
const queue = (sql: Db, s: string, ms = s) => sql.query("insert into marketstack_queue (symbol, ms_symbol, rank) values ($1, $2, 1)", [s, ms]);

/** Sessions the answers left out: the close before, its own, the close after, with their days. */
const LEFT_OUT: Array<[string, string, number, string, number, string, number]> = [
  ["NFLX", "2026-12-07", 58.98, "2026-12-08", 59.46, "2026-12-09", 59.94], ["PAG", "2026-12-02", 213.26, "2026-12-03", 213.45, "2026-12-04", 213.64],
  ["COTY", "2026-12-07", 4.46, "2026-12-08", 4.4, "2026-12-09", 4.34], ["TK", "2026-12-16", 12.55, "2026-12-17", 12.96, "2026-12-18", 13.37],
  // Mondays: three quarters of the way from Friday to Tuesday, because the line runs in clock time.
  ["AHCO", "2026-12-04", 7.89, "2026-12-07", 7.71, "2026-12-08", 7.65], ["CLVT", "2026-12-04", 2.3, "2026-12-07", 2.21, "2026-12-08", 2.18],
  ["DX", "2026-12-04", 9.95, "2026-12-07", 9.71, "2026-12-08", 9.63], ["OPEN", "2026-12-04", 1.11, "2026-12-07", 1.08, "2026-12-08", 1.07],
];

test("every session the answer left out lies on the line in clock time; closes a hair off it, and a Monday halfway in sessions, were kept", () => {
  for (const [s, a, ca, b, cb, c, cc] of LEFT_OUT) {
    assert.ok(onLine({ day: a, close: ca }, { day: b, close: cb }, { day: c, close: cc }), s);
    assert.ok(onLineToTheCent({ day: a, close: ca }, { day: b, close: cb }, { day: c, close: cc }), s);
  }
  // Crude on 2018-08-16, held in the saved ten-year answer: on the line to the cent, not in single precision.
  assert.equal(onLine({ day: "2018-08-15", close: 65.01 }, { day: "2018-08-16", close: 65.46 }, { day: "2018-08-17", close: 65.91 }), false);
  // VALE's Monday 2026-12-07 was in the answer: 10.22 is halfway from Friday to Tuesday in sessions, not in clock time.
  assert.equal(onLine({ day: "2026-12-04", close: 10.23 }, { day: "2026-12-07", close: 10.22 }, { day: "2026-12-08", close: 10.21 }), false);
});

test("missing sessions: found between two closes, never at the ends, on a holiday or on a day the exchange was shut", () => {
  assert.deepEqual(missingSessions({ days: ["2026-12-07", "2026-12-09"] }), ["2026-12-08"]);
  assert.deepEqual(missingSessions({ days: ["2026-11-25", "2026-11-27"] }), []);
  assert.deepEqual(missingSessions({ days: ["2025-01-08", "2025-01-10"] }), []);
  assert.deepEqual(packHoles({ d: ["2026-12-07", "2026-12-09", "2026-12-11"] }, 2), ["2026-12-10"]);
  assert.deepEqual(daysNeeded({ days: ["2026-12-02", "2026-12-07", "2026-12-08"] }, ["2026-12-04", "2026-12-03"]).sort(), ["2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07"]);
  for (const s of ["NFLX", "BRK-B", "ABR-PD", "SPY"]) assert.ok(usListing(s), s);
  for (const s of ["BTC-USD", "EURUSD=X", "GC=F", "^VIX", "SHOP.TO", "SAP.DE"]) assert.ok(!usListing(s), s);
});

test("a fill needs the store to agree on both sides, changes no close the answer holds, and keeps the store's name", () => {
  const s: Closes = { days: ["2026-12-07", "2026-12-09"], closes: [58.98, 59.94] };
  const good = fillFrom(s, ["2026-12-08"], "closes_daily", new Map([["2026-12-07", 58.98], ["2026-12-08", 59.46], ["2026-12-09", 59.94]]));
  assert.deepEqual(good.series, { days: ["2026-12-07", "2026-12-08", "2026-12-09"], closes: [58.98, 59.46, 59.94], filled: { "2026-12-08": "closes_daily" } });
  assert.deepEqual(s.days, ["2026-12-07", "2026-12-09"], "the answer itself is not changed");
  const split = fillFrom(s, ["2026-12-08"], "closes_daily", new Map([["2026-12-07", 589.8], ["2026-12-08", 594.6], ["2026-12-09", 59.94]]));
  assert.deepEqual([split.series.days.length, split.left], [2, ["2026-12-08"]]);
  assert.deepEqual(fillFrom(s, ["2026-12-08"], "closes_daily", new Map([["2026-12-07", 58.98], ["2026-12-09", 59.94]])).left, ["2026-12-08"], "nothing is worked out from the line");
});

const DAY = "2026-12-18";
const RUN = sessionsTo(DAY, 90);
const walk = (start: number) => RUN.map((_, i) => Math.round(start * (1 + 0.02 * Math.sin(i * 1.7) + i * 0.001) * 100) / 100);
const full = (start = 20): Closes => ({ days: [...RUN], closes: walk(start) });

test("what a dropped session did (failing first): no scan row, an outcome a session late, no grade when the start is the dropped day", () => {
  const s = full();
  const yesterday = RUN[RUN.length - 2];
  const cut = without(s, yesterday);
  assert.equal(sessionMetrics(cut.closes, cut.days, cut.days.length - 1).m, null);
  assert.equal(measureOn(cut.closes, cut.days, DAY), null);
  const store = new Map(s.days.map((d, i) => [d, s.closes[i]]));
  const whole = fillFrom(cut, missingSessions(cut), "closes_daily", store).series;
  assert.deepEqual(sessionMetrics(whole.closes, whole.days, whole.days.length - 1), sessionMetrics(s.closes, s.days, s.days.length - 1));
  // The board's grader: a run of 30% reached on the 6th session counts as within 5 when one of the 5 is missing.
  const start = RUN[RUN.length - 12];
  const jump: Closes = { days: s.days, closes: s.closes.map((c, i) => (i >= RUN.length - 6 ? c * 2 : c)) };
  const lost = without(jump, RUN[RUN.length - 9]);
  assert.equal(labelsAfter(jump.days, jump.closes, start)!.run, false);
  assert.equal(labelsAfter(lost.days, lost.closes, start)!.run, true, "by position the 6th session is read as the 5th");
  assert.equal(labelsAfter(without(jump, start).days, without(jump, start).closes, start), null, "and a stock whose own day is missing is not graded");
});

test("on the database: closes_daily first, then the every-stock packs, then Marketstack's bars; a day no store holds stays missing", async () => {
  const sql = await migratedDb();
  const { writePacks } = await import("../screener-every.server.ts");
  const s = full();
  const [d1, d2] = [RUN[60], RUN[70]];
  const cut = without(without(s, d1), d2);
  const all = s.days.map((d, i) => [d, s.closes[i]] as const);
  await putCloses(sql, "AAA", all.filter(([d]) => d !== d2));
  await writePacks(sql, [{ symbol: "AAA", pack: { d: s.days, c: s.closes, v: s.days.map(() => null) }, longRead: null, reseed: false }]);
  await queue(sql, "BRK.B", "BRK.B");
  await eod(sql, "BRK.B", all.slice(50));
  const asked = new Map<string, Closes>([["AAA", cut], ["BRK-B", cut], ["CCC", cut], ["GC=F", cut], ["DDD", s]]);
  const got = await fillDropped(asked, { sql });
  assert.deepEqual(got.series.get("AAA")!.filled, { [d1]: "closes_daily", [d2]: "universe_bars" });
  assert.deepEqual(got.series.get("AAA")!.closes, s.closes);
  assert.deepEqual(got.series.get("BRK-B")!.filled, { [d1]: "marketstack_eod", [d2]: "marketstack_eod" });
  assert.equal(got.series.get("CCC"), cut);
  assert.equal(got.series.get("GC=F"), cut, "a future is read as before");
  assert.equal(got.series.get("DDD"), s);
  assert.equal(asked.get("AAA"), cut, "the answer as received is kept for the long store");
  assert.deepEqual(got.count, { symbols: 3, missing: 6, filled: { closes_daily: 1, universe_bars: 1, marketstack_eod: 2 }, left: 2 });
  assert.equal(droppedNote(got.count), "; 6 sessions the answer left out: 1 from the site's stored daily closes, 1 from the site's stored price history, 2 from Marketstack's stored bars, 2 not stored anywhere");
  assert.deepEqual((await fillDropped(asked)).count.left, 6, "no database of its own in a test: nothing is read and nothing filled");
});

test("the wider scan measures a stock whose answer lacks the session before", async () => {
  const sql = await migratedDb();
  const { collectWideScan } = await import("../symbol-master.server.ts");
  const src = readFileSync(new URL("../symbol-master.server.ts", import.meta.url), "utf8");
  assert.ok(typeof collectWideScan === "function" && src.includes("mergeWide(state, slice.slice(0, asked), whole.series"));
  const s = full(30);
  await putCloses(sql, "EEE", s.days.map((d, i) => [d, s.closes[i]] as const).slice(-5));
  const cut = without(s, RUN[RUN.length - 2]);
  const got = (await fillDropped(new Map([["EEE", cut]]), { sql, sessions: 70 })).series.get("EEE")!;
  assert.deepEqual(measureOn(got.closes, got.days, DAY), measureOn(s.closes, s.days, DAY));
});

test("the nightly scan measures from the filled closes and stores the answer as received", () => {
  const src = readFileSync(new URL("../ledger.server.ts", import.meta.url), "utf8");
  assert.ok(src.includes("of whole.series) {") && src.includes(".storeCloses(sql, bars, want,"));
});

test("the sector strip: XLB's saved answer has no 2026-12-01; five sessions later the change starts from the stored close, named", () => {
  const answer = JSON.parse(readFileSync(new URL("../../../data/fixtures/live-now/yahoo-spark-1mo.json", import.meta.url), "utf8")) as { spark: { result: Array<{ symbol: string; response: Array<{ timestamp: number[]; indicators: { quote: Array<{ close: number[] }> } }> }> } };
  const xlb = answer.spark.result.find((r) => r.symbol === "XLB")!;
  const s = closesOf(sparkDaily(answer).get("XLB")!);
  assert.deepEqual(missingSessions(s), ["2026-12-01"]);
  // The same answer as of 2026-12-08: 12-07 and 12-08 are made up.
  const r = xlb.response[0];
  r.timestamp = [...r.timestamp.filter((t) => t < Date.parse("2026-12-05T00:00:00Z") / 1000), Date.parse("2026-12-07T14:30:00Z") / 1000, Date.parse("2026-12-08T14:30:00Z") / 1000];
  r.indicators.quote[0].close = [...r.indicators.quote[0].close.slice(0, r.timestamp.length - 2), 52.8, 53];
  assert.equal(parseSpark(answer).get("XLB")!.five, null);
  const store = new Map([["2026-11-30", 51.84], ["2026-12-01", 51.65], ["2026-12-02", 51.56]]);
  const filled = new Map([["XLB", fillFrom(closesOf(sparkDaily(answer).get("XLB")!), ["2026-12-01"], "universe_bars", store).series]]);
  const got = parseSpark(answer, filled).get("XLB")!;
  near(got.five, 53 / 51.65 - 1);
  assert.deepEqual(got.stored, { five: "2026-12-01 close from the site's stored price history" });
  assert.equal(parseSpark(answer, filled).get("XLE")!.stored, undefined);
});

test("a fund's 5- and 20-day changes on the Stocks page count sessions", () => {
  const s = full(50);
  const dated = (x: Closes) => ({ t: x.days.map((d) => Date.parse(`${d}T14:30:00Z`)), c: x.closes });
  const n = RUN.length - 1;
  const cut = without(s, RUN[n - 3]);
  const whole = usTrend(s, DAY);
  near(whole.ret5, fundTrend(dated(s), DAY).ret5!);
  near(whole.ret20, fundTrend(dated(s), DAY).ret20!);
  near(usTrend(closesOf(dated(cut)), DAY).ret5, whole.ret5!);
  near(fundTrend(dated(cut), DAY).ret5, s.closes[n] / s.closes[n - 6] - 1); // by position: six sessions
  const lostBase = without(s, RUN[n - 5]);
  const filled = fillFrom(lostBase, [RUN[n - 5]], "universe_bars", new Map(s.days.map((d, i) => [d, s.closes[i]]))).series;
  assert.deepEqual([usTrend(filled, DAY).stored, usTrend(cut, DAY).stored], [true, false]);
  near(usTrend(filled, DAY).ret5, whole.ret5!);
});

test("a future whose bars lack the session before keeps Yahoo's previous close, never the close of two sessions before", () => {
  const t = (d: string) => Date.parse(`${d}T05:00:00Z`);
  const x = { price: 433.25, priceAt: Date.parse("2026-02-26T19:20:00Z"), now: Date.parse("2026-02-27T03:00:00Z"), yahooPrev: 432 };
  assert.deepEqual(futuresPrior({ ...x, bars: [{ t: t("2026-02-24"), c: 427.75 }, { t: t("2026-02-26"), c: 433.25 }] }), { prior: 432, from: "yahoo", day: null });
  assert.equal(futuresPrior({ ...x, bars: [{ t: t("2026-02-25"), c: 430 }, { t: t("2026-02-26"), c: 433.25 }] })!.prior, 430);
});

test("the report judges a run of missing sessions on one line, and the moves a missing session shifts", () => {
  const sessions = ["2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
  const rows = [["2026-12-02", 18.31], ["2026-12-07", 18.31], ["2026-12-08", 18.4], ["2026-12-09", 18.2], ["2026-12-10", 18.3], ["2026-12-11", 18.5]].map(([day, close]) => ({ day: day as string, close: close as number, source: "yahoo-spark" }));
  const second = new Map([["2026-12-03", 18.31], ["2026-12-04", 18.31]]);
  const j = judgeMissing("ENJ", rows, sessions, second);
  assert.deepEqual(j.judged.map((x) => [x.day, x.run, x.onLine]), [["2026-12-03", 2, true], ["2026-12-04", 2, true]]);
  assert.equal(judgeMissing("ENJ", rows, sessions, new Map()).noClose, 2);
  const e = positionErrors(rows, j.judged, sessions);
  assert.deepEqual(e.map((x) => [x.day, x.n]), [["2026-12-11", 5]]);
  near(e[0].byPosition, 18.5 / 18.31 - 1);
  near(e[0].bySession, 18.5 / 18.31 - 1);
});

test("on the database: the read counts the missing sessions, and the history fill writes only checked closes, by hand", async () => {
  const sql = await migratedDb();
  const now = () => Date.parse("2026-12-19T06:33:00Z");
  for (const [i, s] of ["AAA", "BBB", "CCC"].entries()) await putCloses(sql, s, RUN.map((d, k) => [d, walk(40 + i * 10)[k]] as const));
  const s = full(25);
  const lost = RUN[55];
  s.closes[55] = Math.round(((s.closes[54] + s.closes[56]) / 2) * 100) / 100;
  assert.ok(isSession(lost));
  await putCloses(sql, "FFF", s.days.map((d, i) => [d, s.closes[i]] as const).filter(([d]) => d !== lost));
  await sql.query("insert into marketstack_bars (symbol, first_day, last_day, n, body) values ('FFF', $1::date, $2::date, $3, $4)", [RUN[0], DAY, RUN.length, gzipSync(Buffer.from(JSON.stringify({ d: s.days, c: s.closes })))]);
  type R = { stocksLacking: number; missing: { judged: number; noClose: number }; heldOnLine: { rows: number } };
  const plain = (await readDroppedDays(sql, { minStocks: 2, now })) as unknown as R;
  assert.deepEqual([plain.stocksLacking, plain.missing.judged, plain.missing.noClose], [1, 0, 1]);
  assert.ok(plain.heldOnLine.rows > 100);
  assert.equal(((await readDroppedDays(sql, { minStocks: 2, now, history: true })) as unknown as R).missing.judged, 1);
  const { fillGaps } = await import("../pipeline7/scan-repair.server.ts");
  assert.equal((await fillGaps(sql, { apply: true, now, minStocks: 2 })).written, 0, "the nightly fill reads the daily rows only");
  assert.equal((await fillGaps(sql, { apply: false, now, minStocks: 2, history: true })).filled, 1);
  assert.equal((await fillGaps(sql, { apply: true, now, minStocks: 2, history: true })).written, 1);
  const [r] = await sql.query<{ close: number; source: string }>("select close, source from closes_daily where symbol = 'FFF' and day = $1::date", [lost]);
  assert.deepEqual([Number(r.close), r.source], [s.closes[55], "marketstack-gap"]);
});
