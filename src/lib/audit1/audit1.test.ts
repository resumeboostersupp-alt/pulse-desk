// audit1: the read-only row checks and the dividend comparison's named causes. Dates in the seeded rows are fixed past
// days or relative to the database's own clock, so the suite reads the same under scripts/clock-ahead.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { reconcileKind, symbolKey } from "../reconcile/reconcile.ts";
import { centRounded, dividendCause, dividendSubjects } from "../reconcile/wider.ts";
import { CHECKS, checksOf, FAMILIES, holidayArray } from "./checks.ts";

// The pipeline6 deploy's first reconcile run (2026-12-21 03:31Z, build 82489b4f): the 20 dividend pairs it listed apart,
// as stored (the Dividends tab's amount, Marketstack's on the same ex-day; none has a split after it).
const P6_TOP: Array<[string, string, number, number]> = [
  ["BAP", "2026-05-18", 14.276, 1.46], ["DAC", "2026-10-13", 1, 6], ["UBS", "2026-04-21", 1.102, 0.55], ["NOAH", "2026-07-09", 1.381, 0.69],
  ["MMLP", "2026-11-06", 0.005, 0.01], ["AU", "2026-11-27", 0.71, 1.3], ["ELPC", "2026-12-02", 0.199, 0.11], ["CMBT", "2026-12-08", 0.65, 0.44],
  ["HBM", "2026-12-01", 0.007, 0.01], ["ABEV", "2026-09-23", 0.014, 0.01], ["AG", "2026-11-16", 0.014, 0.01], ["SHG", "2025-08-01", 0.41, 0.3],
  ["WF", "2025-08-08", 0.432, 0.31684], ["PKX", "2025-08-28", 0.449, 0.33037], ["CIG-C", "2026-09-28", 0.013539, 0.01], ["DB", "2026-05-29", 1.165, 0.86917],
  ["GSM", "2026-09-22", 0.015, 0.02], ["VOXR", "2026-09-29", 0.015, 0.02], ["SVM", "2026-11-27", 0.013, 0.01], ["MTR", "2026-05-29", 0.025, 0.02],
];
const ROUNDED = ["ABEV", "AG", "CIG-C", "GSM", "HBM", "MMLP", "MTR", "SVM", "VOXR"];

test("dividends: a Marketstack amount that is the tab's rounded to the cent is the same payment (9 of the run's top 20 were these)", () => {
  const rows = P6_TOP.map(([s, d, t]) => ({ s, lastDay: d, lastAmt: t }));
  const ms = P6_TOP.map(([s, d, , m]) => ({ symbol: s, ex_day: d, amount: m }));
  const subs = dividendSubjects(rows, ms, symbolKey);
  // Before audit1: every one of the 20 apart.
  assert.equal(reconcileKind("dividend-amount", subs).apart, 20);
  const k = reconcileKind("dividend-amount", subs, 20, { agrees: centRounded, causeOf: dividendCause });
  assert.deepEqual([k.compared, k.apart], [20, 11]);
  assert.deepEqual(Object.values(k.agreedBy ?? {}), [9]);
  assert.deepEqual(subs.filter((s) => centRounded(s)).map((s) => s.subject).sort(), ROUNDED);
  // Not rounding: a cent apart on a whole-cent amount (0.02 against 0.03), or a sub-cent Marketstack amount.
  assert.equal(centRounded({ subject: "X", day: null, copies: [{ where: "t", value: 0.03 }, { where: "m", value: 0.02 }] }), null);
  assert.equal(centRounded({ subject: "X", day: null, copies: [{ where: "t", value: 0.007 }, { where: "m", value: 0.0075 }] }), null);
});

test("dividends: each pair still apart carries a named cause; none is dropped", () => {
  const cause = (t: number, m: number) => dividendCause({ copies: [{ value: t }, { value: m }] });
  const two = "one side has two payments of the ex-day, the other one";
  const foreign = "Marketstack 2-40% lower: a foreign payer's net or other-currency amount";
  assert.equal(cause(1.102, 0.55), two, "UBS");
  assert.equal(cause(1.381, 0.69), two, "NOAH");
  assert.equal(cause(1, 6), "a whole-number ratio: a split one side's list does not hold", "DAC");
  for (const [t, m] of [[0.41, 0.3], [0.432, 0.31684], [0.449, 0.33037], [1.165, 0.86917], [0.65, 0.44]]) assert.equal(cause(t, m), foreign);
  assert.match(cause(14.276, 1.46), /ten times/, "BAP: Marketstack's list slips a decimal (pipeline9)");
  for (const [t, m] of [[0.71, 1.3], [0.199, 0.11]]) assert.equal(cause(t, m), "unexplained", `${t} ${m}`);
});

test("audit1 checks: every family has checks, ids are unique, the holiday list is NYSE's", () => {
  for (const f of FAMILIES) assert.ok(checksOf(f).length >= 2, f);
  assert.equal(new Set(CHECKS.map((k) => k.id)).size, CHECKS.length);
  const h = holidayArray(2026, 2026);
  for (const d of ["2026-01-01", "2026-04-03", "2026-07-03", "2026-11-26", "2026-12-25"]) assert.ok(h.includes(d), d);
  assert.ok(!h.includes("2026-12-24"), "a half day is a session");
});

test("audit1, the store: every check runs on the real schema, counts seeded bad rows, and writes nothing", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  // A weekend close (2026-11-07 is a Saturday), a placeholder, a 10x step with no split, and a normal run.
  await sql`insert into closes_daily (symbol, day, close, source) values ('AAA', '2026-11-05', 10, 'yahoo'), ('AAA', '2026-11-06', 10.1, 'yahoo'), ('AAA', '2026-11-07', 10.2, 'yahoo'),
    ('BBB', '2026-11-05', 5, 'yahoo'), ('BBB', '2026-11-06', 0.0005, 'marketstack-eod'), ('CCC', '2026-11-05', 2, 'yahoo'), ('CCC', '2026-11-06', 20, 'yahoo')`;
  await sql`insert into closes_daily (symbol, day, close, source) values ('MRN', '2025-01-09', 7, 'yahoo')`;
  // The scan's day return disagreeing with its own two closes; a split-caused step is not counted.
  await sql`insert into screen_days (symbol, day, close, ret1, ret5, ret20, surge, plunge, high63, low63) values ('AAA', '2026-11-05', 10, 0, 0, 0, false, false, false, false), ('AAA', '2026-11-06', 10.1, 0.05, 0, 0, false, false, false, false)`;
  await sql`insert into value_rows (symbol, day, built_at, rank, not_buy, tier, score, valuation, close, market_value, div_yield, row) values ('RLI', '2026-11-06', now(), 1, 0, 'a', 1, 1, 60, 1e9, 0.209, '{}'::jsonb), ('ZZZ', '2026-11-06', now(), 2, 0, 'a', 1, 1, 30, 1e9, 1.5, '{}'::jsonb)`;
  await sql`insert into bet_marks (venue, id, day, price, bid, ask, closes_at) values ('kalshi', 'K1', '2026-11-06', 1.2, 0.5, 0.4, '2027-01-01T00:00:00Z'), ('kalshi', 'K2', '2026-11-06', 0.5, 0.4, 0.6, '2027-01-01T00:00:00Z')`;
  await sql`insert into dividend_profiles (symbol, ok, payer, currency, events, months) values ('BAP', true, true, 'PEN', ${JSON.stringify([{ day: "2026-05-18", amount: 14.276 }, { day: "2026-05-18", amount: 1 }])}::jsonb, ${JSON.stringify([{ m: "2026-05", close: 40 }])}::jsonb)`;
  const { runFamily, runAudit1, cleanSymbols } = await import("./audit1.server.ts");
  const before = (await sql<{ n: number }>`select count(*)::int as n from closes_daily`)[0].n;
  const by: Record<string, { bad: number | null; checked: number | null; error?: string; causes: Record<string, number> }> = {};
  for (const f of FAMILIES) {
    const r = await runFamily(sql, f);
    assert.equal(r.stoppedEarly, false);
    for (const c of r.checks) {
      assert.equal(c.error, undefined, `${c.id}: ${c.error}`);
      by[c.id] = c;
    }
  }
  assert.equal(Object.keys(by).length, CHECKS.length);
  assert.deepEqual([by["closes-not-session"].bad, by["closes-not-session"].checked], [2, 8], "a Saturday, and the day of mourning of 2025-01-09");
  assert.equal(by["closes-placeholder"].bad, 1);
  assert.deepEqual(by["closes-placeholder"].causes, { "marketstack-eod": 1 });
  assert.equal(by["closes-step-no-cause"].bad, 2, "BBB down 10,000x, CCC up 10x; AAA is flat");
  assert.equal(by["screen-ret1"].bad, 1);
  assert.equal(by["value-impossible"].bad, 1, "ZZZ's 150% yield");
  assert.equal(by["value-yield-high"].bad, 1, "ZZZ only: RLI's 20.9% is under the 25% bar");
  assert.equal(by["marks-range"].bad, 1);
  assert.deepEqual(by["div-currency"].causes, { PEN: 1 });
  assert.equal(by["div-event-duplicate"].bad, 1);
  assert.equal(by["div-event-yield"].bad, 1, "14.276 on a 40 close");
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from closes_daily`)[0].n, before);
  // The symbol read and the parameter guard.
  assert.deepEqual(cleanSymbols("ffTT, HCAI,bad sym,'; drop,JUNS"), ["FFTT", "HCAI", "JUNS"]);
  const s = (await runAudit1(sql, new URLSearchParams("family=symbols&s=AAA"))) as { rows: Record<string, { closes: unknown[] }> };
  assert.equal(s.rows.AAA.closes.length, 3);
  assert.match(String(((await runAudit1(sql, new URLSearchParams("family=nope"))) as { error: string }).error), /family must be one of/);
});

// audit1 b: the 18 impossible dividend marks of 2026-12 as stored (symbol, close, trailing yield, forward yield).
const MARKS_2026_12: Array<[string, number, number, number | null]> = [
  ["VISN", 4.15, 3.975903614457831, 1.4457831325301203], ["IEP", 2.32, 0.8620689655172414, 0.8620689655172414], ["OXLC", 5.54, 0.5776173285198558, 0.43321299638989175],
  ["AD", 34.19, 0.6215267622111729, 0.6434630008774496], ["ABR", 0.625, 1.024, null], ["SLTE", 10.4, 10.40826923076923, null], ["PARA", 1.695, 589.9705014749262, null],
  ["AVZO", 6.51, 4.270353302611367, null], ["YARW", 14.31, 1.4046121593291405, null], ["NLOP", 6.39, 2.6056338028169015, null], ["AIV", 1.23, 2.2357723577235773, null],
  ["AIOK", 6.87, 0.5094614264919942, null], ["GMEX", 0.5381, 16016.353837576657, null], ["DOMH", 0.8206, 0.921277114306605, null], ["OPNW", 3.23, 4.643962848297214, null],
  ["RBNE", 1.05, 7.142857142857142, null], ["HIHO", 0.5956, 0.809267965077233, 0.167897918065816], ["TORO", 3.39, 0.7817109144542772, null],
];

test("dividend marks (amendment 2026-12-21-audit1-dividend-marks-impossible-excluded): the 18 impossible December marks are left out; ordinary marks are kept", async () => {
  const { markImpossible, MARK_YIELD_MAX } = await import("../dividend-marks-rule.ts");
  assert.equal(MARK_YIELD_MAX, 0.5);
  const out = MARKS_2026_12.filter(([, close, t, f]) => markImpossible({ close, yield_t: t, yield_f: f }) != null).map(([s]) => s);
  assert.equal(out.length, 18);
  assert.equal(markImpossible({ close: 5.54, yield_t: 0.5776, yield_f: 0.4332 }), "trailing yield over 50%", "OXLC");
  for (const ok of [{ close: 60, yield_t: 0.016, yield_f: 0.017 }, { close: 30, yield_t: 0.5, yield_f: null }, { close: 12, yield_t: 0, yield_f: 0 }]) assert.equal(markImpossible(ok), null);
  assert.equal(markImpossible({ close: 0, yield_t: 0.02, yield_f: null }), "close at or below zero");
});

test("Undervalued's dividend yield follows the Dividends tab's own judgement: SUPN's one 8.13 payment (25.5%) and AD's specials are not shown as yields", async () => {
  const { traps } = await import("../dividends.ts");
  const { undervaluedYield } = await import("../value/dividend-yield.ts");
  const info = { name: "", sector: "", kind: "Stock" } as never;
  const sum = (ttm: number, ttmSpecial: number) => ({ ttm, ttmSpecial, px12: null, cutPct: null, late: false, gap: null, sec: null }) as never;
  // value_rows of 2026-12-21: SUPN 31.91 with 8.13 paid on 2026-11-03 (its only payment); AD 36.94 with 21.25 in the year.
  const supn = { s: "SUPN", p: 31.91, pDay: "2026-12-18", ttm: 8.13, special: 0, yT: 8.13 / 31.91, traps: traps(sum(8.13, 0), 8.13 / 31.91, info) };
  const ad = { s: "AD", p: 36.94, pDay: "2026-12-18", ttm: 21.25, special: 0, yT: 21.25 / 36.94, traps: traps(sum(21.25, 0), 21.25 / 36.94, info) };
  // Before audit1 Undervalued showed yT itself.
  assert.ok(supn.yT >= 0.25 && ad.yT >= 0.25);
  for (const r of [supn, ad]) {
    const y = undervaluedYield(r);
    assert.equal(y.yield, null, r.s);
    assert.match(String(y.why), /to be checked/);
  }
  // A year with a special shows the regular yield; an ordinary payer its trailing yield.
  const rli = { s: "RLI", p: 60, pDay: "2026-12-18", ttm: 3.82, special: 3, yT: 3.82 / 60, traps: traps(sum(3.82, 3), 3.82 / 60, info) };
  assert.ok(rli.traps.includes("special"));
  assert.ok(Math.abs((undervaluedYield(rli).yield ?? 0) - 0.82 / 60) < 1e-12);
  const ko = { s: "KO", p: 70, pDay: "2026-12-18", ttm: 2.04, special: 0, yT: 2.04 / 70, traps: traps(sum(2.04, 0), 2.04 / 70, info) };
  assert.deepEqual(undervaluedYield(ko), { yield: 2.04 / 70, why: null });
});

test("formulas: the Dividends yields, returns per year, Undervalued's figures and best bets' fees recomputed by a separate rule", async () => {
  const { dividendYields, returnsPerYear, valueFigures, bestBetFigures } = await import("./formulas.ts");
  const quotes = { day: "2026-12-18", rows: { KO: [70, 69.5, 1e7] as [number, number, number], SUPN: [31.91, 30.17, 1e6] as [number, number, number] } };
  const ko = { s: "KO", p: 70, pDay: "2026-12-18", ttm: 2.04, fwd: 2.12, special: 0, yT: 2.04 / 70, yF: 2.12 / 70, traps: [] };
  const off = { ...ko, s: "SUPN", p: 31.91, ttm: 8.13, fwd: null, yT: 0.3, yF: null };
  const [yt, yf, px, day] = dividendYields([ko, off], quotes);
  assert.deepEqual([yt.checked, yt.bad, yf.checked, yf.bad, px.checked, px.bad, day.bad], [2, 1, 1, 0, 2, 0, 0]);
  // Returns per year: 121 month bars rising 1% a month and $0.10 paid each month.
  const months = Array.from({ length: 121 }, (_, i) => ({ m: `${2016 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`, close: 100 * 1.01 ** i }));
  const events = months.map((b) => ({ day: `${b.m}-15`, amount: 0.1 }));
  const through = months[120].m;
  const pr5 = 1.01 ** 12 - 1;
  let t = 1;
  for (let i = 109; i <= 120; i++) t *= (months[i].close + 0.1) / months[i - 1].close;
  const good = returnsPerYear({ s: "X", yT: null, pDay: "", through, pr5, pr10: pr5, tr1: t - 1 }, months, events);
  assert.deepEqual(good.map((g) => g?.ok), [true, true, true]);
  const wrong = returnsPerYear({ s: "X", yT: null, pDay: "", through, pr5: 0.2, pr10: pr5, tr1: pr5 }, months, events);
  assert.deepEqual(wrong.map((g) => g?.ok), [false, true, false], "a price return not over five years, and a total return without the payments");
  // Undervalued: SUPN shown at 25.5% though the Dividends tab marks it extreme (before audit1 b), KO as its tab's figure.
  const view = new Map<string, import("./formulas.ts").ViewRow>([["SUPN", { ...off, yT: 8.13 / 31.91, traps: ["extreme"] }], ["KO", ko]]);
  const [vy, pe, vpx] = valueFigures([
    { symbol: "SUPN", day: "2026-12-18", close: 31.91, div_yield: 8.13 / 31.91, pe: 12, fwd_pe: null, market_value: 1e9, row_pe: 12 },
    { symbol: "KO", day: "2026-12-18", close: 70, div_yield: 2.04 / 70, pe: -3, fwd_pe: 20, market_value: 3e11, row_pe: -3 },
  ], view, quotes);
  assert.deepEqual([vy.checked, vy.bad, pe.bad, vpx.bad], [2, 1, 1, 0]);
  // Best bets: a Kalshi leg at 40¢ pays 2¢ (7% of 0.24 rounded up); 5¢ is not Kalshi's fee; the row's cost is its legs'.
  const [legs, fees, rowCost] = bestBetFigures([
    { subject: "a", slot: "2026-12-18", detail: { cost: 0.42, legs: [{ venue: "kalshi", price: 0.4, fee: 0.02, cost: 0.42 }] } },
    { subject: "b", slot: "2026-12-18", detail: { cost: 0.5, legs: [{ venue: "kalshi", price: 0.4, fee: 0.05, cost: 0.45 }] } },
    { subject: "c", slot: "2026-12-18", detail: { cost: 0.61, legs: [{ venue: "polymarket", price: 0.6, fee: 0.012, cost: 0.612 }] } },
  ]);
  assert.deepEqual([legs.checked, legs.bad, fees.checked, fees.bad, rowCost.checked, rowCost.bad], [3, 0, 3, 1, 3, 2]);
});

test("formulas, the store: the family runs its SQL recomputes and its stored-copy recomputes on the real schema", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  await sql`insert into kv (key, value, at) values ('day-quotes', ${JSON.stringify({ day: "2026-12-18", rows: { KO: [70, 69.5, 1e7] } })}::jsonb, now()), ('dividends-view', ${JSON.stringify({ rows: [{ s: "KO", p: 70, pDay: "2026-12-18", ttm: 2.04, fwd: 2.12, special: 0, yT: 2.04 / 70, yF: 2.12 / 70, traps: [] }] })}::jsonb, now())`;
  const { runAudit1 } = await import("./audit1.server.ts");
  const r = (await runAudit1(sql, new URLSearchParams("family=formulas"))) as { checks: Array<{ id: string; error?: string }>; recomputed: Array<{ id: string; checked: number; bad: number }> };
  assert.deepEqual(r.checks.map((c) => [c.id, c.error]), [["f-scan-returns", undefined], ["f-breakout-63", undefined]]);
  const by = Object.fromEntries(r.recomputed.map((x) => [x.id, x]));
  assert.deepEqual([by["div-yield-trailing"].checked, by["div-yield-trailing"].bad, by["div-close-vs-day-quotes"].bad], [1, 0, 0]);
  assert.ok(by["best-leg-fee"] && by["value-yield-judged"] && by["div-returns-pr5"]);
});
