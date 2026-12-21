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
  for (const [t, m] of [[14.276, 1.46], [0.71, 1.3], [0.199, 0.11]]) assert.equal(cause(t, m), "unexplained", `${t} ${m}`);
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
  assert.deepEqual([by["closes-not-session"].bad, by["closes-not-session"].checked], [1, 7]);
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
