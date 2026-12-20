import test from "node:test";
import assert from "node:assert/strict";
import {
  addDays,
  crowdExclusion,
  crowdPick,
  dailyExtreme,
  decisionThrough,
  dueAt,
  forwardRecord,
  judge,
  madeInWindow,
  MIN_DATES,
  MIN_STATION_DAYS,
  parseRanges,
  pickFromPoint,
  rangeChances,
  REGISTERED_ON,
  settledLabel,
  signTestP,
  tally,
  writeWindow,
  type ForwardRow,
  type RangeCell,
} from "./weather-forward.ts";

const LABELS = ["39° or below", "40° to 41°", "42° to 43°", "44° to 45°", "46° to 47°", "48° or above"];
const cells = (crowd: number[], loose: boolean[] = []): RangeCell[] => {
  const parsed = parseRanges(LABELS.map((label, i) => ({ label, ticker: `T${i}`, crowd: crowd[i], loose: loose[i] })));
  assert.ok("ranges" in parsed);
  return parsed.ranges;
};

test("the entry is registered: rows count only from its date", () => {
  assert.equal(REGISTERED_ON, "2026-12-02");
});

test("write window: 17:00 to 18:59 UTC only, for the next climate day", () => {
  assert.deepEqual(writeWindow(Date.parse("2026-12-05T16:59:59Z")), { open: false, date: "2026-12-06" });
  assert.deepEqual(writeWindow(Date.parse("2026-12-05T17:00:00Z")), { open: true, date: "2026-12-06" });
  assert.deepEqual(writeWindow(Date.parse("2026-12-05T18:59:59Z")), { open: true, date: "2026-12-06" });
  assert.equal(writeWindow(Date.parse("2026-12-05T19:00:00Z")).open, false);
  assert.equal(writeWindow(Date.parse("2026-12-31T17:30:00Z")).date, "2027-01-01");
  assert.ok(madeInWindow("2026-12-05T17:20:00Z", "2026-12-06"));
  assert.ok(madeInWindow("2026-12-05T17:20:00", "2026-12-06"), "a stamp with no zone is read as UTC");
  assert.ok(!madeInWindow("2026-12-05T17:20:00Z", "2026-12-05"), "a same-day row is never in the window");
  assert.ok(!madeInWindow("2026-12-05T20:00:00Z", "2026-12-06"));
});

test("due time: twelve hours after the standard-time day ends", () => {
  // Chicago (UTC-6): the 6th ends at 06:00 UTC on the 7th; due at 18:00 UTC.
  assert.equal(dueAt("2026-12-06", 6), "2026-12-07T18:00:00.000Z");
});

test("ranges: labels parsed, overlaps and unreadable labels refused", () => {
  const r = cells([0.05, 0.2, 0.4, 0.2, 0.1, 0.05]);
  assert.deepEqual(r.map((c) => [c.lo, c.hi]), [[-Infinity, 39], [40, 41], [42, 43], [44, 45], [46, 47], [48, Infinity]]);
  assert.deepEqual(parseRanges([{ label: "40° to 42°", ticker: "a", crowd: 0.5 }, { label: "42° to 43°", ticker: "b", crowd: 0.5 }]), { excluded: "two ranges overlap" });
  assert.deepEqual(parseRanges([{ label: "Rain", ticker: "a", crowd: 0.5 }]), { excluded: "a range label could not be read" });
});

test("range pick from a point forecast and its spread", () => {
  const r = cells([0.05, 0.2, 0.4, 0.2, 0.1, 0.05]);
  const chances = rangeChances(r, 42.6, 2.5);
  assert.ok(Math.abs(chances.reduce((a, b) => a + b, 0) - 1) < 1e-6, "chances over a full set of ranges add to 1");
  assert.equal(pickFromPoint(r, 42.6)?.label, "42° to 43°");
  assert.equal(pickFromPoint(r, 41)?.label, "40° to 41°");
  // A figure within about a degree of an open-ended range picks that range: the tail holds more than two degrees.
  assert.equal(pickFromPoint(r, 40.2)?.label, "39° or below");
  assert.equal(pickFromPoint(r, 46.5)?.label, "48° or above");
  // Near the edge of an open-ended range, the tail holds more than a two-degree range: the spread matters.
  assert.equal(pickFromPoint(r, 47.6, 0.3)?.label, "48° or above");
  assert.equal(pickFromPoint(r, 47.4, 0.3)?.label, "46° to 47°", "with a narrow spread the figure's own range wins");
  // An exact tie names no range.
  const two = [{ label: "a", lo: 40, hi: 41 }, { label: "b", lo: 40, hi: 41 }];
  assert.equal(pickFromPoint(two, 41.5), null);
  assert.equal(pickFromPoint([], 40), null);
});

test("crowd pick and the admission checks made at the write", () => {
  assert.equal(crowdPick(cells([0.05, 0.2, 0.4, 0.2, 0.1, 0.05]))?.label, "42° to 43°");
  assert.equal(crowdPick(cells([0.05, 0.3, 0.3, 0.2, 0.1, 0.05])), null);
  assert.equal(crowdExclusion(cells([0.05, 0.2, 0.4, 0.2, 0.1, 0.05]), 36), null);
  assert.equal(crowdExclusion(cells([0.05, 0.1, 0.3, 0.1, 0.1, 0.05]), 36), "crowd's ranges add to less than 0.80");
  assert.equal(crowdExclusion(cells([0.05, 0.3, 0.3, 0.2, 0.1, 0.05]), 36), "crowd's top range is tied");
  assert.equal(crowdExclusion(cells([0.05, 0.2, 0.4, 0.2, 0.1, 0.05], [false, false, true]), 36), "crowd's top range has a wide quote");
  assert.equal(crowdExclusion(cells([0.05, 0.2, 0.4, 0.2, 0.1, 0.05]), 12), "closes less than 18 hours after the write");
});

test("a model's day: all 24 standard-time hours or nothing", () => {
  const times = [...Array.from({ length: 24 }, (_, h) => `2026-12-06T${String(h).padStart(2, "0")}:00`), "2026-12-07T00:00"];
  const values = [...Array.from({ length: 24 }, (_, h) => 30 + h / 2), 99];
  assert.equal(dailyExtreme(times, values, "2026-12-06", "high"), 41.5);
  assert.equal(dailyExtreme(times, values, "2026-12-06", "low"), 30);
  const gap = [...values];
  gap[5] = null as unknown as number;
  assert.equal(dailyExtreme(times, gap, "2026-12-06", "high"), null);
  assert.equal(dailyExtreme(times.slice(0, 20), values, "2026-12-06", "high"), null);
  assert.equal(dailyExtreme(null, values, "2026-12-06", "high"), null);
});

test("settled range from a whole-degree reading", () => {
  const r = cells([0.05, 0.2, 0.4, 0.2, 0.1, 0.05]);
  assert.equal(settledLabel(r, 43), "42° to 43°");
  assert.equal(settledLabel(r, 39), "39° or below");
  assert.equal(settledLabel(r, 48), "48° or above");
  assert.equal(settledLabel([{ label: "x", lo: 40, hi: 41 }], 45), null);
});

test("sign test: one-sided binomial tail", () => {
  assert.equal(signTestP(0, 0), 1);
  assert.ok(Math.abs(signTestP(5, 5) - 1 / 32) < 1e-12);
  assert.ok(Math.abs(signTestP(4, 5) - 6 / 32) < 1e-12);
  assert.ok(Math.abs(signTestP(0, 10) - 1) < 1e-12);
  assert.ok(Math.abs(signTestP(60, 100) - 0.0284439668) < 1e-6);
});

test("clustered standard error: stations on one date move together", () => {
  // Two dates, d = +1 on every station of the first and -1 on every one of the second: mean 0.
  const pairs = [
    ...["A", "B", "C"].map((station) => ({ station, date: "2027-01-01", vRight: true, cRight: false, vPick: "x", cPick: "y" })),
    ...["A", "B", "C"].map((station) => ({ station, date: "2027-01-02", vRight: false, cRight: true, vPick: "x", cPick: "y" })),
  ];
  const t = tally(pairs);
  assert.equal(t.meanD, 0);
  // T_g = +3 and -3; Var = 2/1 * 18 / 36 = 1.
  assert.ok(Math.abs((t.se ?? 0) - 1) < 1e-12);
  assert.equal(t.decisive, 6);
  assert.equal(t.voiceWins, 3);
  assert.equal(t.differed, 6);
});

test("the bar: BEAT needs t >= 2.4 and the sign test; TIE needs the 90% low end above -0.03", () => {
  const base = { events: 300, dates: 45, voiceRight: 0, crowdRight: 0, differed: 0, decisive: 0, voiceWins: 0, crowdWins: 0, bothWrongWhenDiffered: 0 };
  assert.equal(judge({ ...base, meanD: 0.12, se: 0.04, t: 3, signP: 0.001 }), "BEAT");
  assert.equal(judge({ ...base, meanD: 0.12, se: 0.04, t: 3, signP: 0.02 }), "TIE", "sign test above 0.05/3");
  assert.equal(judge({ ...base, meanD: 0.09, se: 0.04, t: 2.25, signP: 0.001 }), "TIE", "t under 2.4");
  assert.equal(judge({ ...base, meanD: 0.0, se: 0.04, t: 0, signP: 0.5 }), "LOSES", "0 - 1.645 * 0.04 is below -0.03");
  assert.equal(judge({ ...base, meanD: 0.04, se: 0.04, t: 1, signP: 0.2 }), "TIE");
});

// ------------------------------------------------------------- whole record

const STATIONS = ["KMDW", "KMIA", "KAUS", "KBOS", "KDCA", "KLAX", "KNYC"];
const START = "2027-01-01";

/** A synthetic forward log: each day the crowd is right on `crowdHit` stations and the voice on `voiceHit`. */
function synthLog(days: number, opts: { crowdHit: (s: number, d: number) => boolean; voiceHit: (s: number, d: number) => boolean; voices?: Array<"nws" | "nbm" | "hrrr">; graded?: boolean }): ForwardRow[] {
  const rows: ForwardRow[] = [];
  const r = cells([0.05, 0.2, 0.4, 0.2, 0.1, 0.05]);
  for (let d = 0; d < days; d++) {
    const date = addDays(START, d);
    const madeAt = `${addDays(date, -1)}T17:05:00Z`;
    STATIONS.forEach((station, s) => {
      const crowdRight = opts.crowdHit(s, d);
      const voiceRight = opts.voiceHit(s, d);
      // The crowd always picks 42-43. The settled range and the voice's pick follow the wanted hits.
      // Figures are kept in the middle ranges, where a figure's own range is also its pick.
      const settled = crowdRight ? "42° to 43°" : voiceRight ? "44° to 45°" : "40° to 41°";
      const voicePick = voiceRight ? settled : "44° to 45°";
      const center = voicePick === "42° to 43°" ? 42.5 : 44.5;
      const graded = opts.graded !== false;
      rows.push({ station, date, voice: "crowd", madeAt, center: null, pick: "42° to 43°", ranges: r, graded, settled, reading: 43 });
      for (const voice of opts.voices ?? ["nws"]) rows.push({ station, date, voice, madeAt, center, pick: voicePick, ranges: r, graded, settled, reading: 43 });
    });
  }
  return rows;
}

test("one row per station-day per voice: the decision point is fixed by the count, not the result", () => {
  const pairs = Array.from({ length: 50 }, (_, d) => STATIONS.map(() => ({ date: addDays(START, d) }))).flat();
  // 7 a day: 300 is reached on day 43 (301), but 45 dates are needed.
  assert.equal(decisionThrough(pairs), addDays(START, MIN_DATES - 1));
  assert.equal(decisionThrough(pairs.slice(0, MIN_STATION_DAYS - 1)), null);
});

test("NOT YET until the minimum count, whatever the running count says", () => {
  const rows = synthLog(20, { crowdHit: () => false, voiceHit: () => true });
  const rec = forwardRecord(rows, "2027-01-25", "2026-12-20");
  const nws = rec.voices.find((v) => v.voice === "nws")!;
  assert.equal(nws.verdict, "NOT YET");
  assert.equal(nws.running.events, 140);
  assert.equal(nws.running.voiceRight, 140);
  assert.equal(nws.decided, null);
  // Voices with no rows are also NOT YET, never a verdict.
  assert.equal(rec.voices.find((v) => v.voice === "hrrr")!.verdict, "NOT YET");
});

test("nothing counts while the entry is unregistered", () => {
  const rows = synthLog(50, { crowdHit: () => true, voiceHit: () => false });
  const rec = forwardRecord(rows, "2027-03-01", null);
  assert.equal(rec.admitted, 0);
  assert.equal(rec.excluded[0].reason, "written before the entry was registered");
});

test("a voice the crowd beats LOSES once decided, and the placebo loses too", () => {
  // Crowd right on stations 0-3 every day; the voice right on stations 0-1 only.
  const rows = synthLog(60, { crowdHit: (s) => s < 4, voiceHit: (s) => s < 2 });
  const nws = forwardRecord(rows, "2027-03-05", "2026-12-20").voices[0];
  assert.equal(nws.decided?.through, addDays(START, MIN_DATES - 1));
  assert.equal(nws.decided?.events, 7 * MIN_DATES);
  assert.equal(nws.verdict, "LOSES");
  assert.equal(nws.running.events, 7 * 60);
});

test("a voice that is right far more often BEATs only if the day-before placebo still loses", () => {
  // The voice is right on 6 of 7 stations, the crowd on 2 of 7, on varying stations.
  const rows = synthLog(60, { crowdHit: (s, d) => (s + d) % 7 < 2, voiceHit: (s, d) => (s + d) % 7 !== 6 });
  const nws = forwardRecord(rows, "2027-03-05", "2026-12-20").voices[0];
  assert.ok(nws.decided && nws.decided.meanD! > 0.3);
  // In this synthetic log the voice's day-before figure lands in the settled range more often than the crowd does,
  // so the placebo does not lose, and the rule says that voids the voice rather than crowning it.
  assert.equal(nws.verdict, "VOID");
  assert.match(nws.why, /day-before/);
});

test("BEAT fires when the voice is far better and its day-before figure is useless", () => {
  const rows = synthLog(60, { crowdHit: (s, d) => (s + d) % 7 < (d % 3 === 0 ? 1 : 3), voiceHit: (s, d) => (s + d) % 7 !== 6 });
  // Every stored figure points far below the ranges, so the day-before pick is "39° or below" and always wrong.
  const useless = rows.map((r) => (r.voice === "crowd" ? r : { ...r, center: 30 }));
  const nws = forwardRecord(useless, "2027-03-05", "2026-12-20").voices[0];
  assert.equal(nws.placebo && judge(nws.placebo), "LOSES");
  assert.equal(nws.verdict, "BEAT");
  assert.ok(nws.decided!.signP < 0.0167 && nws.decided!.t! >= 2.4);
});

test("low coverage voids a voice; rows outside the write hour are excluded and counted", () => {
  const rows = synthLog(60, { crowdHit: (s) => s < 4, voiceHit: (s) => s < 2, voices: ["nws", "hrrr"] });
  // HRRR missing at two stations of seven: coverage 5/7 < 80%... and it then needs 60 days to reach 300.
  const thin = rows.filter((r) => !(r.voice === "hrrr" && (r.station === "KLAX" || r.station === "KNYC")));
  const rec = forwardRecord(thin, "2027-03-05", "2026-12-20");
  assert.equal(rec.voices.find((v) => v.voice === "hrrr")!.verdict, "VOID");
  const late = rows.map((r) => (r.voice === "crowd" && r.station === "KMDW" ? { ...r, madeAt: r.madeAt.replace("T17:05", "T21:05") } : r));
  const rec2 = forwardRecord(late, "2027-03-05", "2026-12-20");
  assert.equal(rec2.excluded.find((e) => e.reason === "written outside the write hour")?.count, 60);
});

test("pending rows are counted, not scored", () => {
  const rows = synthLog(3, { crowdHit: () => true, voiceHit: () => true, graded: false });
  const rec = forwardRecord(rows, "2027-01-05", "2026-12-20");
  assert.equal(rec.pending, 21);
  assert.equal(rec.admitted, 0);
});

test("days where the climate report and the exchange disagree are left out; over 3% voids", () => {
  const rows = synthLog(60, { crowdHit: (s) => s < 4, voiceHit: (s) => s < 2 });
  const marked = rows.map((r) => (r.voice === "crowd" && r.station === "KMIA" ? { ...r, disagrees: true } : r.voice === "crowd" ? { ...r, disagrees: false } : r));
  const rec = forwardRecord(marked, "2027-03-05", "2026-12-20");
  assert.equal(rec.excluded.find((e) => e.reason === "climate report and exchange name different ranges")?.count, 60);
  assert.ok(rec.disagreeShare! > 0.03);
  assert.equal(rec.voices[0].verdict, "VOID");
});

test("VOID when the end date passes before the minimum count", () => {
  const rows = synthLog(10, { crowdHit: () => true, voiceHit: () => false });
  assert.equal(forwardRecord(rows, "2027-04-01", "2026-12-20").voices[0].verdict, "VOID");
  // Not while days before the end date are still waiting for their report: they could still reach the count.
  const waiting = [...rows, ...synthLog(1, { crowdHit: () => true, voiceHit: () => false, graded: false }).map((r) => ({ ...r, date: "2027-03-31", madeAt: "2027-03-30T17:05:00Z" }))];
  assert.equal(forwardRecord(waiting, "2027-04-01", "2026-12-20").voices[0].verdict, "NOT YET");
});

test("kill clause 1: any row written before registration voids every voice", () => {
  const rows = synthLog(60, { crowdHit: (s) => s < 4, voiceHit: (s) => s < 2 });
  assert.equal(forwardRecord(rows, "2027-03-05", "2026-12-20").voices[0].verdict, "LOSES");
  const one = rows.map((r, i) => (i === 1 ? { ...r, madeAt: "2026-12-19T17:05:00Z" } : r));
  const rec = forwardRecord(one, "2027-03-05", "2026-12-20");
  assert.ok(rec.voices.every((v) => v.verdict === "VOID"));
  assert.match(rec.voices[0].why, /before the rules were registered/);
});

test("the verdict waits while an earlier day in the decision set is still unsettled", () => {
  const rows = synthLog(60, { crowdHit: (s) => s < 4, voiceHit: (s) => s < 2 });
  const held = rows.map((r) => (r.voice === "crowd" && r.station === "KMDW" && r.date === addDays(START, 3) ? { ...r, graded: false } : r));
  const nws = forwardRecord(held, "2027-03-05", "2026-12-20").voices[0];
  assert.equal(nws.verdict, "NOT YET");
  assert.match(nws.why, /still waiting/);
});

test("the placebo is scored only on the paired station-days, and needs the day-before row in its own window", () => {
  const rows = synthLog(60, { crowdHit: (s) => s < 4, voiceHit: (s) => s < 2, voices: ["nws", "nbm"] });
  // NBM's own pick missing at Midway on every odd day: those station-days leave the paired set, and so leave the placebo too.
  const gappy = rows.map((r) => (r.voice === "nbm" && r.station === "KMDW" && Number(r.date.slice(8)) % 2 === 1 ? { ...r, pick: null } : r));
  const rec = forwardRecord(gappy, "2027-03-05", "2026-12-20");
  const nbm = rec.voices.find((v) => v.voice === "nbm")!;
  assert.ok(nbm.decided && nbm.placebo);
  assert.ok(nbm.placebo!.events <= nbm.decided!.events, "the placebo never counts a day the voice itself is not paired on");
  // A day-before row written outside its window is not used.
  const late = rows.map((r) => (r.voice === "nws" ? { ...r, madeAt: r.madeAt.replace("T17:05", "T20:05") } : r));
  const nws = forwardRecord(late, "2027-03-05", "2026-12-20").voices.find((v) => v.voice === "nws")!;
  assert.equal(nws.running.events, 0);
  assert.equal(nws.placebo, null);
});

test("kill clause 2 counts disagreements against every settled station-day", () => {
  const rows = synthLog(60, { crowdHit: (s) => s < 4, voiceHit: (s) => s < 2 });
  // 10 disagreeing days of 420 settled (2.4%): under 3%, though all 10 of the 10 compared days disagree.
  let left = 10;
  const marked = rows.map((r) => (r.voice === "crowd" && r.station === "KMIA" && left-- > 0 ? { ...r, disagrees: true } : r));
  const rec = forwardRecord(marked, "2027-03-05", "2026-12-20");
  assert.ok(Math.abs(rec.disagreeShare! - 10 / 420) < 1e-12);
  assert.notEqual(rec.voices[0].verdict, "VOID");
});

test("tabs11: each forecast's miss in degrees, all stations then each, only graded days with both figures", async () => {
  const { forecastMisses } = await import("./weather-forward.ts");
  const row = (station: string, date: string, voice: "crowd" | "nws" | "nbm", center: number | null, reading: number | null, graded = true) =>
    ({ station, date, voice, madeAt: `${date}T12:00:00Z`, center, pick: null, ranges: [], graded, reading });
  const m = forecastMisses([
    row("KNYC", "2026-12-01", "nws", 40, 41),
    row("KNYC", "2026-12-02", "nws", 45, 41),
    row("KMDW", "2026-12-01", "nws", 30, 30.5),
    row("KMDW", "2026-12-02", "nws", 33, null),
    row("KMDW", "2026-12-03", "nws", 33, 20, false),
    row("KNYC", "2026-12-01", "crowd", null, 41),
    row("KNYC", "2026-12-01", "nbm", 39, 41),
  ]);
  const nws = m.all.find((x) => x.voice === "nws")!;
  assert.equal(nws.days, 3);
  assert.equal(nws.medianAbs, 1);
  assert.ok(Math.abs(nws.bias! - (-1 + 4 - 0.5) / 3) < 1e-9);
  assert.ok(Math.abs(nws.within2! - 2 / 3) < 1e-9);
  assert.equal(nws.first, "2026-12-01");
  assert.equal(m.all.length, 2, "the crowd has no figure, so no line");
  assert.deepEqual(m.byStation.filter((x) => x.voice === "nws").map((x) => [x.station, x.days]), [["KMDW", 1], ["KNYC", 2]]);
  assert.deepEqual(forecastMisses([]), { all: [], byStation: [] });
});
