import { test } from "node:test";
import assert from "node:assert/strict";
import {
  alertHits, ALERTS_OFF, appendSpikeHistory, backdropLines, betMovers, csvField, extMovers, followThrough, followWords, FOLLOW_MIN, forwardReturn,
  newSince, NO_FILTERS, parseAlerts, parsePresets, parseSeen, passesScreen, patternEvidence, rememberBoard, screenCsvRow, SCREEN_CSV_HEADER,
  sessionHeadline, sessionsTo, sortGlance, sortScreen, sparkCloses, toCsv, toLineOf, weekMove, withinSessions, type GlanceRow, type ScreenLine,
} from "./daily-tabs.ts";

// New York is UTC-5 in December.
const ny = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00-05:00`);

test("session headline: pre-market, open, after hours, overnight, weekend, holiday, half day", () => {
  assert.equal(sessionHeadline(ny("2026-12-07", "08:00")).state, "pre-market");
  assert.equal(sessionHeadline(ny("2026-12-07", "08:00")).since, "2026-12-04");
  assert.equal(sessionHeadline(ny("2026-12-07", "08:00")).next, "2026-12-07");
  assert.equal(sessionHeadline(ny("2026-12-07", "10:00")).state, "open");
  const ah = sessionHeadline(ny("2026-12-07", "17:00"));
  assert.equal(ah.state, "after hours");
  assert.equal(ah.since, "2026-12-07");
  assert.equal(ah.next, "2026-12-08");
  assert.equal(sessionHeadline(ny("2026-12-07", "21:00")).state, "overnight");
  assert.equal(sessionHeadline(ny("2026-12-08", "02:00")).state, "overnight");
  const sat = sessionHeadline(ny("2026-12-05", "12:00"));
  assert.equal(sat.state, "weekend");
  assert.equal(sat.since, "2026-12-04");
  assert.equal(sat.next, "2026-12-07");
  assert.equal(sessionHeadline(ny("2026-12-25", "12:00")).state, "holiday");
  // Day after Thanksgiving 2026 (Nov 27) closes at 13:00.
  assert.equal(sessionHeadline(ny("2026-11-27", "13:30")).state, "after hours");
  assert.match(sessionHeadline(ny("2026-11-27", "12:00")).words, /half day/);
});

test("extended movers: largest either way, list filter, NaN dropped", () => {
  const rows = [
    { s: "A", move: 0.02, leg: "post" as const, lastAt: 1 },
    { s: "B", move: -0.09, leg: "pre" as const, lastAt: 1 },
    { s: "C", move: NaN, leg: "pre" as const, lastAt: 1 },
    { s: "D", move: 0.05, leg: "pre" as const, lastAt: 1 },
  ];
  assert.deepEqual(extMovers(rows, 2).map((r) => r.s), ["B", "D"]);
  assert.deepEqual(extMovers(rows, 5, new Set(["A", "C"])).map((r) => r.s), ["A"]);
  assert.deepEqual(extMovers(null), []);
});

test("backdrop lines judge futures, coins and world indexes by their own hours", () => {
  const sat = ny("2026-12-05", "12:00");
  const fri = ny("2026-12-04", "16:30");
  const lines = backdropLines([
    { id: "ES=F", label: "S&P futures", move: 0.001, lastAt: fri, basis: "since 16:00" },
    { id: "BTC-USD", label: "Bitcoin", move: 0.01, lastAt: sat - 30_000, basis: "since 16:00" },
    { id: "^N225", label: "Nikkei", move: 0.004, lastAt: null, basis: "day change" },
  ], sat);
  assert.equal(lines[0].kind, "futures");
  assert.equal(lines[0].state, "closed");
  assert.equal(lines[1].kind, "crypto");
  assert.equal(lines[1].state, "live");
  assert.equal(lines[2].state, "unknown");
});

test("new since the last kept board; remember keeps five days; parse rejects junk", () => {
  assert.deepEqual(newSince("2026-12-07", ["A", "B"], null), { basis: null, fresh: [] });
  const seen = { "2026-12-03": ["A"], "2026-12-04": ["A", "C"] };
  assert.deepEqual(newSince("2026-12-07", ["A", "B", "C"], seen), { basis: "2026-12-04", fresh: ["B"] });
  assert.deepEqual(newSince("2026-12-03", ["A"], seen), { basis: null, fresh: [] });
  let kept = {};
  for (const d of ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08"]) kept = rememberBoard(kept, d, ["X"]);
  assert.deepEqual(Object.keys(kept).sort(), ["2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08"]);
  assert.equal(parseSeen("not json"), null);
  assert.equal(parseSeen("[1,2]"), null);
  assert.deepEqual(parseSeen('{"2026-12-01":["A",3],"bad":["B"]}'), { "2026-12-01": ["A"] });
});

test("bet movers merge venues, dedupe, sort by absolute day change", () => {
  const b = (venue: string, id: string, changeDay: number | null) => ({ venue, id, event: id, outcome: "Yes", price: 0.5, changeDay, url: "", seenAt: null });
  const got = betMovers([[b("kalshi", "1", 0.05), b("kalshi", "2", null)], [b("polymarket", "9", -0.12), b("kalshi", "1", 0.05)]]);
  assert.deepEqual(got.map((x) => x.id), ["9", "1"]);
});

test("within sessions counts trading days, skipping weekends", () => {
  const list = [{ date: "2026-12-04" }, { date: "2026-12-05" }, { date: "2026-12-07" }, { date: "2026-12-08" }, { date: "2026-12-09" }];
  // From Friday: today plus the next two sessions (Mon, Tue).
  assert.deepEqual(withinSessions(list, "2026-12-04", 2).map((c) => c.date), ["2026-12-04", "2026-12-05", "2026-12-07", "2026-12-08"]);
  assert.equal(sessionsTo("2026-12-04", "2026-12-07"), 1);
  assert.equal(sessionsTo("2026-12-04", "2026-12-04"), 0);
  assert.equal(sessionsTo("2026-12-04", "2026-12-01"), null);
  assert.equal(sessionsTo("2026-12-04", null), null);
});

const line = (o: Partial<ScreenLine> & { symbol: string }): ScreenLine => ({
  name: o.symbol, sector: "", cap: 0, close: 10, ret1: 0, ret5: null, ret20: null, z: null, flags: [], ahMove: null, squeezeScore: null, squeezeWatch: null, stagePoints: null,
  driversAgree: null, driversDir: null, dtc: null, dtcDate: null, pile: null, pilePct: null, quarterEnd: null, finStale: null, catalystIn: null, catalystText: null, ...o,
});

test("screen filters: each filter excludes missing values", () => {
  const rows = [
    line({ symbol: "A", flags: ["surge"], ahMove: -0.04, pile: "growing", dtc: 6, driversAgree: 3, catalystIn: 1, finStale: false, squeezeWatch: true }),
    line({ symbol: "B", flags: ["plunge"] }),
  ];
  const keep = (f: Partial<typeof NO_FILTERS>) => rows.filter((r) => passesScreen(r, { ...NO_FILTERS, ...f })).map((r) => r.symbol);
  assert.deepEqual(keep({}), ["A", "B"]);
  assert.deepEqual(keep({ flag: "plunge" }), ["B"]);
  assert.deepEqual(keep({ minAh: 0.03 }), ["A"]);
  assert.deepEqual(keep({ minAh: 0.05 }), []);
  assert.deepEqual(keep({ pileGrowing: true }), ["A"]);
  assert.deepEqual(keep({ squeezeOnly: true }), ["A"]);
  assert.deepEqual(keep({ minDtc: 5 }), ["A"]);
  assert.deepEqual(keep({ minAgree: 4 }), []);
  assert.deepEqual(keep({ catalystWithin: 2 }), ["A"]);
  assert.deepEqual(keep({ freshFinancials: true }), ["A"]);
});

test("screen sort puts missing values last both ways", () => {
  const rows = [line({ symbol: "A", dtc: 2 }), line({ symbol: "B" }), line({ symbol: "C", dtc: 9 })];
  assert.deepEqual(sortScreen(rows, "dtc", -1).map((r) => r.symbol), ["C", "A", "B"]);
  assert.deepEqual(sortScreen(rows, "dtc", 1).map((r) => r.symbol), ["A", "C", "B"]);
  assert.deepEqual(sortScreen([line({ symbol: "X", z: -3 }), line({ symbol: "Y", z: 2 })], "z", -1).map((r) => r.symbol), ["X", "Y"]);
});

test("CSV quotes, escapes and defuses formulas", () => {
  assert.equal(csvField('a,"b"'), '"a,""b"""');
  assert.equal(csvField("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(csvField(-0.05), "-0.05");
  assert.equal(csvField(NaN), "");
  assert.equal(csvField(null), "");
  const csv = toCsv(SCREEN_CSV_HEADER, [screenCsvRow(line({ symbol: "A", name: "Acme, Inc.", ret1: 0.012345678, flags: ["surge", "high63"] }))]);
  const [head, row] = csv.trim().split("\n");
  assert.equal(head.split(",").length, SCREEN_CSV_HEADER.length);
  assert.match(row, /^A,"Acme, Inc\.",,,10,0\.0123,,,,surge high63,/);
});

test("presets are validated field by field", () => {
  assert.deepEqual(parsePresets("nope"), []);
  const got = parsePresets(JSON.stringify([{ name: "  Squeeze ", filters: { flag: "surge", minDtc: 5, minAh: "x", squeezeOnly: true } }, { name: "", filters: {} }, { name: "bad flag", filters: { flag: "rocket", catalystWithin: 999 } }]));
  assert.equal(got.length, 2);
  assert.deepEqual(got[0], { name: "Squeeze", filters: { ...NO_FILTERS, flag: "surge", minDtc: 5, squeezeOnly: true } });
  assert.deepEqual(got[1].filters, NO_FILTERS);
});

test("spike history keeps the newest days and grades five stored sessions ahead", () => {
  let h = appendSpikeHistory(null, "2026-12-01", [{ symbol: "A", kinds: ["up"] }]);
  h = appendSpikeHistory(h, "2026-12-02", [{ symbol: "B", kinds: ["down"] }], 1);
  assert.deepEqual(Object.keys(h.days), ["2026-12-02"]);
  const rows = ["2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08", "2026-12-09"].map((day) => ({ day, ret1: 0.01 }));
  assert.ok(Math.abs((forwardReturn(rows, "2026-12-01") as number) - (1.01 ** 5 - 1)) < 1e-12);
  assert.equal(forwardReturn(rows, "2026-12-07"), null);
  const entries = Array.from({ length: FOLLOW_MIN }, (_, i) => ({ day: `2026-11-${String(i % 28 + 1).padStart(2, "0")}`, kinds: ["up", "up-strong"], fwd: i < 18 ? 0.02 : -0.01 }));
  const f = followThrough([...entries, { day: "2026-12-01", kinds: ["down"], fwd: null }, { day: "2026-12-01", kinds: ["churn"], fwd: 0.03 }]);
  assert.equal(f.up.n, FOLLOW_MIN);
  assert.equal(f.up.up, 18);
  assert.equal(f.up.in100, 60);
  assert.equal(f.down, undefined);
  assert.equal(f.churn.in100, null);
  assert.match(followWords(f.up), /60 in 100 rose/);
  assert.match(followWords(f.up), /Untested/);
  assert.match(followWords(f.churn), /Only 1 stored spike/);
  assert.match(followWords(undefined), /No stored spike/);
});

test("holdings glance: week move, distance to line, sort, alerts off by default", () => {
  assert.equal(weekMove([1, 2, 3]), null);
  assert.ok(Math.abs((weekMove([10, 11, 12, 13, 14, 15, 16]) as number) - (16 / 11 - 1)) < 1e-12);
  assert.ok(Math.abs((weekMove([10, 11, 12, 13, 14, 15, 16], 22) as number) - (22 / 11 - 1)) < 1e-12);
  assert.equal(toLineOf(90, 100), -0.09999999999999998);
  assert.equal(toLineOf(null, 100), null);
  const g = (symbol: string, o: Partial<GlanceRow> = {}): GlanceRow => ({ id: symbol, symbol, name: symbol, kind: "equity", price: 10, asOf: null, day: null, week: null, toLine: null, line: null, gain: null, catalystIn: null, catalystText: null, ...o });
  const rows = [g("A", { day: 0.01, toLine: -0.05 }), g("B", { day: -0.07, catalystIn: 1, catalystText: "Earnings Tue" }), g("C")];
  assert.deepEqual(sortGlance(rows, "day", -1).map((r) => r.symbol), ["A", "B", "C"]);
  assert.deepEqual(sortGlance(rows, "symbol", -1).map((r) => r.symbol), ["C", "B", "A"]);
  assert.deepEqual(alertHits(rows, ALERTS_OFF), []);
  assert.equal(parseAlerts(null).on, false);
  const on = parseAlerts(JSON.stringify({ on: true, dayMove: 0.05, catalystWithin: 2 }));
  assert.deepEqual(alertHits(rows, on).map((h) => h.symbol), ["A", "B", "B"]);
});

test("pattern evidence reads the repeat group's row in N-in-100 words", () => {
  const rows = [
    { id: "pullTarget", group: "A", label: "Pullback", question: "Up first", hits: 1, n: 10, rate: 0.9, baseRate: 0.5, verdict: "no edge" },
    { id: "pullTarget", group: "B", label: "Pullback", question: "Up first", hits: 42, n: 100, rate: 0.42, baseRate: 0.41, verdict: "no edge" },
    { id: "breakDrop", group: "A", label: "Trend break", question: "Down first", hits: 5, n: 10, rate: 0.5, baseRate: 0.47, verdict: "too few" },
  ];
  const p = patternEvidence({ pattern: "pullback", stance: "wait" }, rows);
  assert.equal(p?.in100, 42);
  assert.equal(p?.baseIn100, 41);
  assert.match(p!.words, /42 in 100 times \(100 cases\); any day 41 in 100\. Verdict: no edge\./);
  assert.equal(patternEvidence({ pattern: "trend-break", stance: "exit" }, rows)?.verdict, "too few");
  assert.equal(patternEvidence({ pattern: "none", stance: "wait", above50: false }, rows), null);
});

test("spark closes parser drops nulls and malformed rows", () => {
  const m = sparkCloses({ spark: { result: [{ symbol: "AAA", response: [{ indicators: { quote: [{ close: [1, null, 2, -1, 3] }] } }] }, { symbol: 5 }, { symbol: "BBB", response: [] }] } });
  assert.deepEqual([...m], [["AAA", [1, 2, 3]]]);
  assert.equal(sparkCloses(null).size, 0);
});
