import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  buildBoard,
  countRows,
  emptyIndex,
  emptyIsFinal,
  fetchPage,
  FinraRefused,
  FINRA_SI_URL,
  mergePage,
  nextDate,
  normSymbol,
  noteFor,
  notesFrom,
  pageBody,
  parseAnswer,
  parseFinraCsv,
  parseFinraJson,
  reading,
  settlementSchedule,
  splitCsv,
  trimIndex,
  type DateMeta,
  type DateRows,
  type SiIndex,
} from "./short-interest.ts";

const FIX = fileURLToPath(new URL("../../data/fixtures/finra-short-interest/", import.meta.url));
const read = (f: string) => readFileSync(FIX + f, "utf8");

test("JSON answer (GET limit=2, 2020 rows): every field read", () => {
  const rows = parseFinraJson(JSON.parse(read("get-limit2.json")));
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { symbol: "A", name: "Agilent Technologies Inc.", settlementDate: "2020-04-15", short: 4851353, previous: 4767556, adv: 2012318, daysToCover: 2.41, market: "NYSE", split: false, revised: false });
});

test("JSON answer (POST, 2026-11-13, offset 5000): zero volume and 999.99 days to cover read as unknown", () => {
  const rows = parseFinraJson(JSON.parse(read("post-2026-11-13-offset5000.json")));
  assert.equal(rows.length, 3);
  const daclf = rows.find((r) => r.symbol === "DACLF")!;
  assert.equal(daclf.adv, 0);
  assert.equal(daclf.daysToCover, null);
  assert.equal(rows.find((r) => r.symbol === "DADS")!.daysToCover, 1);
  assert.ok(rows.every((r) => r.settlementDate === "2026-11-13"));
});

test("CSV answer (Accept text/plain): same fields, empty flags read as no", () => {
  const rows = parseFinraCsv(read("post-2026-11-13.csv"));
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], { symbol: "A", name: "Agilent Technologies Inc.", settlementDate: "2026-11-13", short: 5050890, previous: 4892390, adv: 1964501, daysToCover: 2.57, market: "NYSE", split: false, revised: false });
  assert.equal(rows[2].symbol, "AAA");
  assert.equal(parseAnswer("text/plain", read("post-2026-11-13.csv")).length, 3);
  assert.equal(parseAnswer("application/json", read("get-limit2.json")).length, 2);
});

test("CSV: commas and quotes inside a name, CRLF line ends, a header only, and junk", () => {
  assert.deepEqual(splitCsv('"a","b, c","say ""hi"""\r\n"1",,"2"\r\n'), [["a", "b, c", 'say "hi"'], ["1", "", "2"]]);
  const text = '"symbolCode","issueName","settlementDate","currentShortPositionQuantity","stockSplitFlag"\r\n"XY","Foo, Inc.","2026-11-13","100","S"\r\n"","x","2026-11-13","5",\r\n';
  const rows = parseFinraCsv(text);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, "Foo, Inc.");
  assert.equal(rows[0].split, true);
  assert.deepEqual(parseFinraCsv('"symbolCode","settlementDate"\n'), []);
  assert.deepEqual(parseFinraCsv("<html>no</html>"), []);
  assert.deepEqual(parseAnswer("application/json", "not json"), []);
});

test("symbols: class shares match the site's spelling", () => {
  assert.equal(normSymbol("BRK.B"), "BRK-B");
  assert.equal(normSymbol("brk/a"), "BRK-A");
  assert.equal(normSymbol("BRK-B"), "BRK-B");
});

test("schedule: the weekday on or before the 15th and the month's last weekday, newest first", () => {
  const s = settlementSchedule("2026-12-02");
  assert.deepEqual(s.slice(0, 4).map((x) => x.date), ["2026-11-30", "2026-11-13", "2026-10-30", "2026-10-15"]);
  assert.deepEqual(s[1].alternates, ["2026-11-12", "2026-11-11"]);
  assert.ok(s.every((x) => x.date <= "2026-12-02"));
});

const NOW = Date.parse("2026-12-02T21:00:00Z");
const meta = (date: string, extra: Partial<DateMeta> = {}): DateMeta => ({ date, firstSeen: "2026-12-02T21:00:00.000Z", lastRead: "2026-12-02T21:00:00.000Z", total: 100, nextOffset: 100, complete: true, kept: 1, backfilled: false, ...extra });

test("next date: the newest published one first; a too-recent date waits", () => {
  // 2026-11-30 is only 2 days old: not asked yet. 2026-11-13 is.
  assert.equal(nextDate(emptyIndex(), NOW), "2026-11-13");
  // After 11-30 is old enough it comes first.
  assert.equal(nextDate(emptyIndex(), Date.parse("2026-12-08T12:00:00Z")), "2026-11-30");
});

test("next date: a date being read is finished first; an empty answer waits; then older dates fill in", () => {
  const idx: SiIndex = { dates: [meta("2026-10-30", { complete: false })], probes: {} };
  assert.equal(nextDate(idx, NOW), "2026-10-30");
  const idx2: SiIndex = { dates: [meta("2026-11-13")], probes: {} };
  assert.equal(nextDate(idx2, NOW), "2026-10-30");
  const idx3: SiIndex = { dates: [], probes: { "2026-11-13": { at: "2026-12-02T20:00:00Z", final: false } } };
  assert.equal(nextDate(idx3, NOW), "2026-10-30");
  // Seven hours later the empty date is asked again.
  assert.equal(nextDate(idx3, NOW + 7 * 3600_000), "2026-11-13");
});

test("next date: a holiday-shifted date is tried once the usual date is final-empty", () => {
  const idx: SiIndex = { dates: [], probes: { "2026-11-13": { at: "2026-12-01T00:00:00Z", final: true } } };
  assert.equal(nextDate(idx, NOW), "2026-11-12");
  assert.equal(emptyIsFinal("2026-11-13", NOW), true);
  assert.equal(emptyIsFinal("2026-11-30", NOW), false);
});

test("next date: with six dates kept, nothing older than the oldest kept is read again", () => {
  const dates = ["2026-11-13", "2026-10-30", "2026-10-15", "2026-09-30", "2026-09-15", "2026-08-31"].map((d) => meta(d));
  assert.equal(nextDate({ dates, probes: {} }, NOW), null);
  assert.equal(nextDate({ dates, probes: {} }, Date.parse("2026-12-08T12:00:00Z")), "2026-11-30");
  const { index, dropped } = trimIndex({ dates: [meta("2026-11-30"), ...dates], probes: { "2025-01-15": { at: "x", final: true } } }, NOW);
  assert.deepEqual(dropped, ["2026-08-31"]);
  assert.equal(index.dates.length, 6);
  assert.deepEqual(index.probes, {});
});

test("merge: only the site's stocks, and a stored row is never replaced", () => {
  const recs = parseFinraCsv(read("post-2026-11-13.csv"));
  const rows: DateRows = {};
  assert.equal(mergePage(rows, recs, new Set(["A", "AA"]), 1000), 2);
  assert.deepEqual(rows.A, [5050890, 4892390, 1964501, 2.57, 1000, ""]);
  assert.equal(mergePage(rows, [{ ...recs[0], short: 1 }], new Set(["A"]), 2000), 0);
  assert.equal(rows.A[0], 5050890);
  assert.equal(rows.A[4], 1000);
});

function fake(answers: Array<{ status: number; body: string; type: string; total?: number }>, seen: Array<{ url: string; init: RequestInit }> = []): typeof fetch {
  let i = 0;
  return (async (url: string, init: RequestInit) => {
    seen.push({ url: String(url), init });
    const a = answers[Math.min(i++, answers.length - 1)];
    const headers: Record<string, string> = { "content-type": a.type };
    if (a.total != null) headers["record-total"] = String(a.total);
    return new Response(a.body, { status: a.status, headers });
  }) as unknown as typeof fetch;
}

test("fetch: one POST asking for CSV with the date filter; total from the header", async () => {
  const seen: Array<{ url: string; init: RequestInit }> = [];
  const page = await fetchPage("2026-11-13", 5000, fake([{ status: 200, body: read("post-2026-11-13.csv"), type: "text/plain", total: 22538 }], seen));
  assert.equal(page!.records.length, 3);
  assert.equal(page!.total, 22538);
  assert.equal(page!.count, 3);
  assert.equal(seen[0].url, FINRA_SI_URL);
  assert.equal(seen[0].init.method, "POST");
  const h = seen[0].init.headers as Record<string, string>;
  assert.equal(h.Accept, "text/plain");
  assert.equal(h["User-Agent"], "PulseDesk/1.0");
  assert.equal(seen[0].init.body, pageBody("2026-11-13", 5000));
  assert.deepEqual(JSON.parse(String(seen[0].init.body)), { limit: 5000, offset: 5000, compareFilters: [{ compareType: "EQUAL", fieldName: "settlementDate", fieldValue: "2026-11-13" }] });
});

test("fetch: JSON answers are read too", async () => {
  const page = await fetchPage("2026-11-13", 0, fake([{ status: 200, body: read("post-2026-11-13-offset5000.json"), type: "application/json", total: 22538 }]));
  assert.equal(page!.records.length, 3);
});

test("fetch: 403, 429 and a web page refuse; a 500 is just nothing", async () => {
  await assert.rejects(fetchPage("2026-11-13", 0, fake([{ status: 403, body: "", type: "text/plain" }])), (e: unknown) => e instanceof FinraRefused && e.status === 403);
  await assert.rejects(fetchPage("2026-11-13", 0, fake([{ status: 429, body: "", type: "application/json" }])), (e: unknown) => e instanceof FinraRefused && e.status === 429);
  await assert.rejects(fetchPage("2026-11-13", 0, fake([{ status: 200, body: "<html>check</html>", type: "text/html" }])), FinraRefused);
  await assert.rejects(fetchPage("2026-11-13", 0, fake([{ status: 200, body: "<!DOCTYPE html><p>", type: "text/plain" }])), FinraRefused);
  assert.equal(await fetchPage("2026-11-13", 0, fake([{ status: 500, body: "x", type: "text/plain" }])), null);
});

test("board and notes: highest days to cover, biggest rises with a floor, splits left out of rises", () => {
  const rows: DateRows = {
    AAA: [1_000_000, 500_000, 100_000, 10, 1796246576, ""],
    BBB: [300_000, 100_000, 1_000_000, 0.3, 1796246576, ""],
    CCC: [90_000, 10_000, 100_000, 0.9, 1796246576, ""],
    DDD: [5_000_000, 1_000_000, 1_000_000, 5, 1796246576, "S"],
    EEE: [100, 0, 0, null, 1796246576, ""],
  };
  const prior: DateRows = { AAA: [500_000, 400_000, 100_000, 5, 1795000000, ""] };
  const b = buildBoard(meta("2026-11-13"), rows, { date: "2026-10-30", rows: prior }, new Map([["AAA", "Triple A Corp"]]));
  assert.deepEqual(b.highest.map((r) => r.symbol), ["AAA", "DDD", "CCC", "BBB"]);
  assert.deepEqual(b.rises.map((r) => r.symbol), ["BBB", "AAA"]);
  assert.equal(b.stocks, 5);
  const aaa = b.highest[0];
  assert.equal(aaa.change, 1);
  assert.equal(aaa.daysToCoverBefore, 5);
  const note = noteFor(aaa);
  assert.match(note, /^On November 13, 2026, 1\.00 million shares of Triple A Corp had been sold short and not yet bought back, according to FINRA\./);
  assert.match(note, /up 100% from FINRA's report before/);
  assert.match(note, /if every one of them went to buying these back, it would take about 10\.0 days, against 5\.0 days on October 30, 2026\./);
  assert.match(note, /first saw this report on/);
  assert.match(note, /has not been tested here/);
  assert.match(noteFor(reading("DDD", "2026-11-13", rows.DDD, null, null, null)), /stock split/);
  assert.match(noteFor(reading("EEE", "2026-11-13", rows.EEE, null, null, null)), /no usual daily trading/);
  const notes = notesFrom(new Map([["BRK-B", reading("BRK-B", "2026-11-13", rows.BBB, null, null, "Berkshire")]]), ["BRK.B", "ZZZ"]);
  assert.deepEqual(Object.keys(notes), ["BRK.B"]);
});

test("odd or missing fields give nulls, not wrong numbers; a row without shares short is dropped", () => {
  const base = JSON.parse(read("post-2026-11-13-offset5000.json"))[1];
  const rows = parseFinraJson([
    { ...base, previousShortPositionQuantity: null, averageDailyVolumeQuantity: "n/a", daysToCoverQuantity: 3 },
    { ...base, previousShortPositionQuantity: -5, averageDailyVolumeQuantity: 10, daysToCoverQuantity: "" },
    { ...base, currentShortPositionQuantity: "1,234" },
    { ...base, currentShortPositionQuantity: undefined },
    { ...base, settlementDate: "20261113" },
  ]);
  assert.equal(rows.length, 2);
  assert.deepEqual([rows[0].previous, rows[0].adv, rows[0].daysToCover], [null, null, null]);
  assert.deepEqual([rows[1].previous, rows[1].adv, rows[1].daysToCover], [null, 10, null]);
  assert.equal(reading("X", "2026-11-13", [100, null, null, null, 0, ""], null, null, null).change, null);
});

test("fetch: a 204 (no data for that date) is an empty page; row counts include rows that could not be read", async () => {
  assert.deepEqual(await fetchPage("2026-11-30", 0, (async () => new Response(null, { status: 204 })) as unknown as typeof fetch), { records: [], total: 0, count: 0 });
  assert.equal(countRows("application/json", '[{"symbolCode":"A"},{"x":1},null]'), 3);
  assert.equal(countRows("text/plain", read("post-2026-11-13.csv")), 3);
  assert.equal(countRows("text/plain", ""), 0);
});
