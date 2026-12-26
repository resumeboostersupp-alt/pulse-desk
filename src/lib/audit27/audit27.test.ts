// audit27 (register 2026-12-26-audit27-weather-trace): the Weather trace's pure checks and its store read.
//   node --experimental-strip-types --test src/lib/audit27/audit27.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "../db.ts";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import { bucketChance, DAY_AHEAD_SPREAD, strikeHolds } from "../events.ts";
import { boardCheck, correctionOf, gradeCheck, ledgerFits, sameRange, scorePair, strikeOfLabel, type BoardCity, type LedgerRow } from "./weather-trace.ts";

aliasImports({ "@/lib/db": DB_STUB });

const LADDER = ["44° or below", "45° to 46°", "47° to 48°", "49° to 50°", "51° to 52°", "53° or above"];

/** A write's rows for one city and day, made the way readCity makes them. */
function groupRows(o: { city: string; day: string; write: string; ensemble: number; shift: number | null; spread: number | null; labels?: string[] }): LedgerRow[] {
  return (o.labels ?? LADDER).map((label) => {
    const s = strikeOfLabel(label)!;
    const oursRaw = bucketChance(s, [o.ensemble], DAY_AHEAD_SPREAD);
    const ours = o.shift != null && o.spread != null ? bucketChance(s, [o.ensemble + o.shift], o.spread) : oursRaw;
    return { subject: `${o.city}|${o.day}|${label}`, madeAt: o.write, title: `${o.city}, ${o.day}`, label, quoted: 0.2, ours, oursRaw, correctedBy: o.shift != null ? "cli-store" : null, hit: null, value: null, graded: false };
  });
}

test("a label reads as the exchange's own range: 'X° or above' is greater than X-1, 'X° or below' less than X+1, 'A° to B°' A to B", () => {
  assert.deepEqual(strikeOfLabel("53° or above"), { type: "greater", floor: 52, cap: null });
  assert.deepEqual(strikeOfLabel("44° or below"), { type: "less", floor: null, cap: 45 });
  assert.deepEqual(strikeOfLabel("45° to 46°"), { type: "between", floor: 45, cap: 46 });
  assert.deepEqual(strikeOfLabel("**-3° to -2°**"), { type: "between", floor: -3, cap: -2 });
  assert.equal(strikeOfLabel("Contract"), null);
  // The same whole degrees as the strikes Kalshi stores beside those labels.
  assert.ok(sameRange(strikeOfLabel("53° or above"), { type: "greater", floor: 52, cap: null }));
  assert.ok(sameRange(strikeOfLabel("44° or below"), { type: "less", floor: null, cap: 45 }));
  assert.ok(!sameRange(strikeOfLabel("53° or above"), { type: "greater", floor: 53, cap: null }), "one degree off is told apart");
  // A ladder covers every whole degree once.
  for (let r = 30; r <= 70; r++) assert.equal(LADDER.filter((l) => strikeHolds(strikeOfLabel(l)!, r)).length, 1, `reading ${r}`);
});

test("(A) written rows re-derive from one ensemble and one centre and spread per city-day; a changed row, an odd day and a corrected group are told apart", () => {
  const w1 = "2026-12-24T00:05:11Z";
  const w2 = "2026-12-25T00:05:09Z";
  const rows = [
    ...groupRows({ city: "Chicago Midway high", day: "2026-12-25", write: w1, ensemble: 38.4, shift: -1.3, spread: 2.2 }),
    ...groupRows({ city: "Chicago Midway high", day: "2026-12-26", write: w1, ensemble: 41.9, shift: -1.3, spread: 2.2 }),
    // Only the middle ranges written (the ends were loose quotes): still enough to pin both.
    ...groupRows({ city: "Miami International high", day: "2026-12-25", write: w1, ensemble: 78.2, shift: 0.6, spread: 1.4, labels: ["77° to 78°", "79° to 80°", "81° to 82°"] }),
    // No station record yet: ours is the raw chance.
    ...groupRows({ city: "Austin-Bergstrom high", day: "2026-12-26", write: w2, ensemble: 61.1, shift: null, spread: null }),
  ];
  const ok = ledgerFits(rows);
  assert.equal(ok.unparsed, 0);
  assert.equal(ok.groups, 4);
  assert.equal(ok.notIdentifiable, 0);
  assert.equal(ok.oursRaw.agree, ok.oursRaw.judged);
  assert.equal(ok.ours.agree, ok.ours.judged);
  assert.deepEqual([ok.cityDays.compared, ok.cityDays.agree], [1, 1]);
  const chi = ok.fits.find((f) => f.day === "2026-12-25" && f.city.startsWith("Chicago"))!;
  assert.ok(Math.abs(chi.ensemble! - 38.4) < 1e-4 && Math.abs(chi.centre! - 37.1) < 1e-4 && Math.abs(chi.spread! - 2.2) < 1e-4, JSON.stringify(chi));

  // A row whose stored chance is not the formula's is found.
  const bent = rows.map((r, i) => (i === 2 ? { ...r, ours: r.ours! + 0.02 } : r));
  const b = ledgerFits(bent);
  assert.ok(b.ours.agree < b.ours.judged);
  assert.ok(b.misses.some((m) => m.field === "ours" && m.write.startsWith(w1.slice(0, 19))));
  // A day read with another spread than its city's other day is found.
  const odd = [
    ...groupRows({ city: "Boston Logan high", day: "2026-12-25", write: w1, ensemble: 33, shift: 0.4, spread: 2 }),
    ...groupRows({ city: "Boston Logan high", day: "2026-12-26", write: w1, ensemble: 35, shift: 0.4, spread: 3 }),
  ];
  const o = ledgerFits(odd);
  assert.equal(o.ours.agree, o.ours.judged, "each day on its own is the formula");
  assert.deepEqual([o.cityDays.compared, o.cityDays.agree], [1, 0]);
  // One row cannot pin a centre: counted, not judged.
  const one = ledgerFits(groupRows({ city: "Washington National high", day: "2026-12-26", write: w2, ensemble: 50, shift: 1, spread: 2, labels: ["49° to 50°"] }));
  assert.deepEqual([one.notIdentifiable, one.ours.judged], [1, 0]);
});

test("(B) a graded row's hit is checked against its range and the settled reading, ends included", () => {
  const row = (label: string, value: number | null, hit: boolean | null, graded = true): LedgerRow => ({ subject: `${label}@${value}`, madeAt: "2026-12-20T00:05:00Z", title: "Chicago Midway high, 2026-12-21", label, quoted: 0.3, ours: 0.3, oursRaw: 0.3, correctedBy: null, hit, value, graded });
  const g = gradeCheck([
    row("53° or above", 53, true),
    row("53° or above", 52, false),
    row("44° or below", 44, true),
    row("45° to 46°", 46, true),
    row("45° to 46°", 47, true), // wrong
    row("47° to 48°", null, false), // no settled value kept
    row("49° to 50°", null, null), // voided
    row("51° to 52°", null, null, false), // waiting
  ]);
  assert.deepEqual({ graded: g.graded, voided: g.voided, withValue: g.withValue, withoutValue: g.withoutValue, agree: g.agree, disagree: g.disagree }, { graded: 7, voided: 1, withValue: 5, withoutValue: 1, agree: 4, disagree: 1 });
  assert.deepEqual(g.wrong[0], { subject: "45° to 46°@47", label: "45° to 46°", value: 47, hit: true, rule: false });
});

test("(C) the Brier pair over every scored row and over each contract's last write", () => {
  const r = (subject: string, madeAt: string, quoted: number, ours: number, hit: boolean): LedgerRow => ({ subject, madeAt, title: "x, 2026-12-21", label: "45° to 46°", quoted, ours, oursRaw: ours, correctedBy: null, hit, value: null, graded: true });
  const s = scorePair([r("A", "2026-12-19T00:05:00Z", 0.5, 0.1, true), r("A", "2026-12-20T00:05:00Z", 0.9, 0.7, true), r("B", "2026-12-20T00:05:00Z", 0.2, 0.4, false)]);
  assert.equal(s.all.n, 3);
  assert.ok(Math.abs(s.all.crowd! - (0.25 + 0.01 + 0.04) / 3) < 1e-12);
  assert.ok(Math.abs(s.all.ours! - (0.81 + 0.09 + 0.16) / 3) < 1e-12);
  assert.equal(s.lastWrite.n, 2);
  assert.ok(Math.abs(s.lastWrite.ours! - (0.09 + 0.16) / 2) < 1e-12);
});

/** A stored board city made from its inputs the way readCity makes it. */
function boardCity(misses: number[], forecast: Record<string, number[]>, at: { f: number; m: number }): BoardCity {
  const k = correctionOf(misses);
  return {
    series: "KXHIGHCHI", place: "Chicago Midway", kind: "high", shift: k.shift, spread: k.spread, sample: k.sample, within2: k.within2,
    inputs: { forecastAt: new Date(at.f).toISOString(), correctionAt: new Date(at.m).toISOString() },
    days: Object.entries(forecast).map(([day, vals]) => {
      const ensemble = vals.reduce((a, b) => a + b, 0) / vals.length;
      const center = ensemble + k.shift!;
      return { day, center, ensemble, members: vals.length, rows: LADDER.map((label) => {
        const strike = strikeOfLabel(label)!;
        return { label, crowd: 0.2, strike, oursRaw: bucketChance(strike, [ensemble], DAY_AHEAD_SPREAD), ours: bucketChance(strike, [center], k.spread!) };
      }) };
    }),
  };
}

test("(D) the stored board against its kept inputs: compared only where the read times match; a wrong shift or chance is found", () => {
  const misses = [1.2, -0.5, 2.8, 0.1, -1.9, 3.3, 0.7, -0.2];
  const k = correctionOf(misses);
  assert.ok(Math.abs(k.shift! - misses.reduce((a, b) => a + b, 0) / 8) < 1e-12);
  assert.equal(k.within2, 6);
  assert.equal(correctionOf([1, 2]).shift, null, "fewer than 7 finished days: no correction");
  assert.equal(correctionOf([0, 0, 0, 0, 0, 0, 0]).spread, 1, "the spread never goes under 1 °F");
  const forecast = { "2026-12-27": [40.1, 41.3, 39.8], "2026-12-28": [44, 45.5, 43.2] };
  const at = { f: Date.UTC(2026, 11, 26, 13, 0), m: Date.UTC(2026, 11, 26, 9, 0) };
  const city = boardCity(misses, forecast, at);
  const inputs = { cities: { KXHIGHCHI: { forecast: { at: at.f, value: forecast }, misses: { at: at.m, value: misses } } } };
  const good = boardCheck([city], inputs);
  assert.deepEqual([good.correction.compared, good.correction.agree, good.forecast.compared, good.forecast.agree, good.rows.shown, good.rows.agree, good.rows.labelAgree], [1, 1, 2, 2, 12, 12, 12]);
  assert.equal(good.differ.length, 0);
  // Kept copies read after the board: not compared (the rows are still checked against the board's own centre).
  const later = boardCheck([city], { cities: { KXHIGHCHI: { forecast: { at: at.f + 60_000, value: forecast }, misses: { at: at.m + 60_000, value: misses } } } });
  assert.deepEqual([later.correction.compared, later.forecast.compared, later.rows.agree], [0, 0, 12]);
  // A shift that is not the misses' mean, and a row that is not its centre's chance.
  const bent = { ...city, shift: city.shift! + 0.5, days: city.days!.map((d, i) => (i ? d : { ...d, rows: d.rows!.map((r, j) => (j === 2 ? { ...r, ours: r.ours! + 0.01 } : r)) })) };
  const bad = boardCheck([bent], inputs);
  assert.equal(bad.correction.agree, 0);
  assert.ok(bad.differ.some((d) => d.what === "row"));
});

test("the store read: the Weather rows of the window, the board and its inputs, and the Record page's own pair", async () => {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: Sql }).__testSql__ = sql;
  const now = Date.now();
  const write = new Date(now - 2 * 86_400_000).toISOString().slice(0, 19) + "Z";
  const day = new Date(now - 86_400_000).toISOString().slice(0, 10);
  const rows = groupRows({ city: "Chicago Midway high", day, write, ensemble: 40, shift: -1, spread: 2 });
  for (const [i, r] of rows.entries()) {
    const value = 41;
    const hit = strikeHolds(strikeOfLabel(r.label)!, value);
    await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, graded_at, hit, outcome) values ('crowd', ${r.subject}, ${write.slice(0, 10)}, ${write}::timestamptz, ${write}::timestamptz + interval '1 day', ${0.1 + i * 0.1}, ${JSON.stringify({ group: "Weather", title: r.title, label: r.label, ours: r.ours, oursRaw: r.oursRaw, correctedBy: "cli-store" })}::jsonb, now(), ${hit}, ${JSON.stringify({ result: hit ? "yes" : "no", value: "41" })}::jsonb)`;
  }
  // Another group's row and a row older than the window are left out.
  await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail) values ('crowd', 'P', ${write.slice(0, 10)}, ${write}::timestamptz, now(), 0.5, ${JSON.stringify({ group: "Props", ours: 0.5 })}::jsonb)`;
  await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail) values ('crowd', 'OLD', '2026-01-01', now() - interval '90 days', now() - interval '89 days', 0.5, ${JSON.stringify({ group: "Weather", title: "x, 2026-01-02", label: "45° to 46°", ours: 0.5 })}::jsonb)`;
  const at = { f: now - 3_600_000, m: now - 7_200_000 };
  const misses = [1, -1, 0.5, -0.5, 2, -2, 0];
  const city = boardCity(misses, { [day]: [40, 41, 42] }, at);
  await sql`insert into kv (key, value, at) values ('page:weather', ${JSON.stringify({ data: [city], at: now })}::jsonb, now())`;
  await sql`insert into kv (key, value, at) values ('weather-board-inputs', ${JSON.stringify({ cities: { KXHIGHCHI: { forecast: { at: at.f, value: { [day]: [40, 41, 42] } }, misses: { at: at.m, value: misses } } }, cool: {} })}::jsonb, now())`;
  const { readWeatherTrace } = await import("./weather-trace.server.ts");
  const r = (await readWeatherTrace(sql as never, { days: 30 })) as Record<string, any>;
  assert.equal(r.ledger.rows, 6);
  assert.equal(r.ledger.ours.agree, 6);
  assert.equal(r.ledger.oursRaw.agree, 6);
  assert.equal(r.ledger.fits, undefined, "the per-group fits are not sent");
  assert.deepEqual([r.grading.withValue, r.grading.agree, r.grading.disagree], [6, 6, 0]);
  // The settled reading 41 against our centre 39 and the raw ensemble 40.
  assert.equal(r.ledger.centreMiss.cityDays, 1);
  assert.ok(Math.abs(r.ledger.centreMiss.ours.meanSigned - 2) < 1e-6 && Math.abs(r.ledger.centreMiss.ensemble.meanSigned - 1) < 1e-6, JSON.stringify(r.ledger.centreMiss));
  assert.equal(r.score.all.n, 6);
  // The Record page's pair over the same rows (the old row has no grade, the Props row is another group).
  assert.equal(r.score.shown.n, 6);
  assert.ok(Math.abs(r.score.shown.crowd - r.score.all.crowd) < 1e-9 && Math.abs(r.score.shown.ours - r.score.all.ours) < 1e-9);
  assert.deepEqual([r.board.correction.agree, r.board.forecast.agree, r.board.rows.agree, r.board.rows.labelAgree], [1, 1, 6, 6]);
});

test("a refusal of a request the Weather board, the props book or the props gate sends through kalshi() is counted by its caller", async () => {
  // audit27 2026-12-26: all three named callers ask Kalshi through odds.functions.ts kalshi(), which counted the request
  // by caller (hostTurn) but wrote its refusal down without the caller, so refusedByCaller stayed [] whoever was refused
  // (live /api/health?detail=1 at 14:01Z: a refusal at 08:33Z on "/markets?event_ticker&status", refusedByCaller []).
  // audit25's test sent its request through bets-guard getJson, a path none of the three callers uses.
  const pacer = await import("../exchange-pacer.ts");
  const guard = await import("../bets-guard.ts");
  const odds = await import("../odds.functions.ts");
  pacer.forgetPacer();
  guard.forgetRefusals();
  const real = globalThis.fetch;
  globalThis.fetch = (async () => new Response("{}", { status: 429, headers: { "content-type": "application/json" } })) as typeof fetch;
  try {
    await assert.rejects(odds.kalshi("/markets?limit=100&status=open&event_ticker=KXHIGHNY-26DEC27", "other", "weather board"), /Kalshi 429/);
    guard.forgetRefusals();
    // An untagged caller of the same shape: counted by shape only.
    await assert.rejects(odds.kalshi("/markets?limit=200&status=open&event_ticker=KXCPI-26DEC"), /Kalshi 429/);
    const k = pacer.sumCounts([pacer.keptCounts()], Date.now()).kalshi;
    assert.deepEqual(k.refusedByPath, [{ share: "other", path: "/markets?event_ticker&status", n: 2 }]);
    assert.deepEqual(k.refusedByCaller, [{ caller: "weather board", path: "/markets?event_ticker&status", n: 1 }]);
    assert.deepEqual(k.dayByCaller, [{ caller: "weather board", path: "/markets?event_ticker&status", n: 1 }]);
    assert.equal(k.refusedDay, 2);
  } finally {
    globalThis.fetch = real;
    pacer.forgetPacer();
    guard.forgetRefusals();
  }
});
