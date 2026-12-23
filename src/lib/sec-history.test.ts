// The SEC history test of four Drivers readings (2026-12-07-sec-fundamentals-history): compaction of a companyfacts
// file, the readings on a date from figures filed by then (point-in-time), sample dates and kept closes, the
// registered score and verdict words, the judging gate, the collector steps on an in-memory database with fake
// readers, and the Drivers card's labels before and after judging. sec.gov refuses the machine this was written on,
// so the companyfacts file here is hand-made in the SEC's documented shape (facts -> us-gaap/dei -> tag -> units ->
// [{start?, end, val, form, filed}]), not a saved answer.
//
//   node --experimental-strip-types --test src/lib/sec-history.test.ts
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { closesAtSamples, compactFacts, monthEnds, quarterlyFlow, readingsOn, readyToJudge, ruleVerdict, scoreSecHistory, sessionsAfter, type HorizonCell, type SecCompact } from "./sec-history.ts";
import { COMPANY_PREFIX, RESULTS_KEY, STATE_KEY, collectSecHistoryFacts, collectSecHistoryPrices, coveredCount, dueForFacts, dueForPrices, scoreSecHistoryStep, type SecHistoryState } from "./sec-history.server.ts";
import { SEC_HISTORY_ID, engineCards, secHistoryTag, settleTag, type DriverInput, type Reading, type SecHistoryForCard } from "./drivers-live.ts";
import { noteState } from "./collector-budget.ts";

const q = (start: string, end: string, val: number, filed: string, form = "10-Q") => ({ start, end, val, filed, form });
const inst = (end: string, val: number, filed: string, form = "10-Q") => ({ end, val, filed, form });

/** A company in the SEC's documented shape: revenue rising, operating cash flow as year-to-date figures, shares. */
const FACTS = {
  cik: 1234567,
  entityName: "Example Co",
  facts: {
    dei: { EntityCommonStockSharesOutstanding: { units: { shares: [inst("2023-04-30", 100e6, "2023-05-10"), inst("2024-04-30", 130e6, "2024-05-09"), inst("2024-07-31", 131e6, "2024-08-08")] } } },
    "us-gaap": {
      RevenueFromContractWithCustomerExcludingAssessedTax: {
        units: {
          USD: [
            q("2023-01-01", "2023-03-31", 10e6, "2023-05-10"),
            q("2023-04-01", "2023-06-30", 11e6, "2023-08-09"),
            q("2023-07-01", "2023-09-30", 12e6, "2023-11-08"),
            q("2023-01-01", "2023-09-30", 33e6, "2023-11-08"),
            q("2023-01-01", "2023-12-31", 46e6, "2024-03-01", "10-K"),
            q("2024-01-01", "2024-03-31", 14e6, "2024-05-09"),
            // An amendment filed later with a different figure: the first filing is what was known.
            q("2024-01-01", "2024-03-31", 99e6, "2024-09-01", "10-Q/A"),
            q("2024-04-01", "2024-06-30", 15e6, "2024-08-08"),
          ],
        },
      },
      NetCashProvidedByUsedInOperatingActivities: {
        units: {
          USD: [
            q("2024-01-01", "2024-03-31", -2e6, "2024-05-09"),
            q("2024-01-01", "2024-06-30", -5e6, "2024-08-08"),
          ],
        },
      },
      CashAndCashEquivalentsAtCarryingValue: { units: { USD: [inst("2024-03-31", 20e6, "2024-05-09"), inst("2024-06-30", 8e6, "2024-08-08")] } },
      ShortTermInvestments: { units: { USD: [inst("2024-06-30", 1e6, "2024-08-08")] } },
    },
  },
};

test("compaction: three-month figures, Q4 from the year, year-to-date differences, first filing kept", () => {
  const c = compactFacts(FACTS);
  assert.deepEqual(c.revenue.map((p) => [p[0], p[2]]), [["2023-03-31", 10e6], ["2023-06-30", 11e6], ["2023-09-30", 12e6], ["2023-12-31", 13e6], ["2024-03-31", 14e6], ["2024-06-30", 15e6]]);
  assert.equal(c.revenue.find((p) => p[0] === "2023-12-31")![1], "2024-03-01", "Q4 known from the 10-K's filing date");
  assert.equal(c.revenue.find((p) => p[0] === "2024-03-31")![2], 14e6, "the later amendment is not what was known");
  assert.deepEqual(c.ocf.map((p) => [p[0], p[1], p[2]]), [["2024-03-31", "2024-05-09", -2e6], ["2024-06-30", "2024-08-08", -3e6]]);
  assert.equal(c.shares.length, 3);
  assert.deepEqual(compactFacts(null), { revenue: [], cash: [], sti: [], ocf: [], shares: [] });
  assert.deepEqual(quarterlyFlow([{ start: "2024-01-01", end: "2024-03-31", val: 1 }]), [], "no filing date: not used");
});

test("point-in-time: a figure filed after the date is never read", () => {
  const c = compactFacts(FACTS);
  // 2024-08-07: Q2 2024 not yet filed. Latest is Q1 2024 (14 vs 10 a year before: +40%, rising 4 of 4 steps).
  // Runway on 2024-08-07: cash 20 / burn 2 = 10 quarters (not short).
  assert.deepEqual(readingsOn(c, "2024-08-07").sort(), ["revenueGrowth", "shareGrowth"]);
  const noShares: SecCompact = { ...c, shares: [] };
  assert.deepEqual(readingsOn(noShares, "2024-08-07"), ["revenueGrowth"], "runway 10 quarters is not short");
  // 2024-08-08: Q2 filed: burn 3, cash 8 + 1 short-term = 3 quarters: short runway.
  assert.ok(readingsOn(noShares, "2024-08-08").includes("shortRunway"));
  // Before any 2024 filing: Q3 2023 is the latest (12 vs nothing a year before): no revenue reading.
  assert.deepEqual(readingsOn(noShares, "2023-12-01"), []);
  // Shares: 130 filed 2024-05-09 vs 100 filed 2023-05-10 (365 days): +30% -> share growth.
  assert.ok(readingsOn(c, "2024-06-01").includes("shareGrowth"));
  assert.ok(!readingsOn(c, "2024-05-08").includes("shareGrowth"), "the 130 million was not yet filed");
  // Too old: nothing from a quarter that ended over 200 days before.
  assert.deepEqual(readingsOn(noShares, "2025-06-01"), []);
});

test("revenue fall and no burn", () => {
  const c: SecCompact = {
    revenue: [["2023-03-31", "2023-05-01", 100], ["2023-06-30", "2023-08-01", 95], ["2023-09-30", "2023-11-01", 90], ["2023-12-31", "2024-02-01", 85], ["2024-03-31", "2024-05-01", 80]],
    cash: [],
    sti: [],
    ocf: [["2024-03-31", "2024-05-01", 5]],
    shares: [],
  };
  assert.deepEqual(readingsOn(c, "2024-05-02").sort(), ["noBurn", "revenueFall"]);
});

test("sample dates are month-end sessions; closes kept at D, D+5 and D+20", () => {
  const ends = monthEnds("2022-03-31");
  assert.deepEqual(ends, ["2022-01-31", "2022-02-28", "2022-03-31"]);
  assert.equal(monthEnds("2022-01-15").length, 0);
  assert.equal(sessionsAfter("2022-01-31", 5), "2022-02-07");
  const days: string[] = [];
  let d = "2022-01-03";
  for (let k = 0; k < 80; k++) {
    days.push(d);
    d = sessionsAfter(d, 1);
  }
  const kept = closesAtSamples(days, days.map((_, i) => 100 + i), ends);
  const i = days.indexOf("2022-01-31");
  assert.deepEqual(kept["2022-01-31"], [100 + i, 105 + i, 120 + i]);
  assert.equal(kept["2022-03-31"]?.[2], null, "no close 20 sessions on: null");
});

/** n companies over `dates`; those listed in `flag` carry the rule and earn `edge` more at both horizons. */
function synth(dates: string[], n: number, flagged: (i: number) => boolean, edge: (d: number) => number) {
  // Each figure is filed the day before its sample date: the history test counts only figures filed strictly before the
  // sample day, whose close is the entry (dataaudit10 B2; a figure filed on the day itself may land after the close).
  const before = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const grower: SecCompact = { revenue: [], cash: [], sti: [], ocf: [], shares: [] };
  const companies = [];
  for (let i = 0; i < n; i++) {
    const facts: SecCompact = flagged(i)
      ? { ...grower, ocf: dates.map((d) => [before(d), before(d), 1] as [string, string, number]) } // no burn on every date
      : { ...grower, ocf: dates.map((d) => [before(d), before(d), -1] as [string, string, number]), cash: dates.map((d) => [before(d), before(d), 100] as [string, string, number]) };
    const closes: Record<string, [number, number, number]> = {};
    dates.forEach((d, k) => {
      const e = flagged(i) ? edge(k) : 0;
      const noise = ((i * 7 + k * 13) % 5) * 0.001;
      closes[d] = [10, 10 * (1 + e + noise), 10 * (1 + e + noise)];
    });
    companies.push({ s: `S${i}`, facts, closes });
  }
  return companies;
}

test("score: a consistent edge passes after cost; nothing passes on noise; too few dates is too few", () => {
  const dates = monthEnds("2024-12-31").slice(0, 36);
  const strong = scoreSecHistory(synth(dates, 20, (i) => i < 8, (k) => 0.03 + (k % 3) * 0.002), "2027-01-01T00:00:00Z");
  const nb = strong.rules.find((r) => r.key === "noBurn")!;
  assert.equal(nb.verdict, "passed");
  assert.equal(nb.horizons[0].dates, 36);
  assert.equal(nb.horizons[0].flagged, 36 * 8);
  assert.ok(nb.horizons[0].net! > 0 && nb.horizons[0].gross! - nb.horizons[0].net! - 0.005 < 1e-12);
  assert.equal(strong.rules.find((r) => r.key === "revenueGrowth")!.verdict, "too few to tell", "never flagged");
  const small = scoreSecHistory(synth(dates, 20, (i) => i < 8, () => 0.003), "2027-01-01T00:00:00Z");
  assert.equal(small.rules.find((r) => r.key === "noBurn")!.verdict, "passed in part", "real but under the cost");
  const short = scoreSecHistory(synth(dates.slice(0, 20), 20, (i) => i < 8, () => 0.05), "2027-01-01T00:00:00Z");
  assert.equal(short.rules.find((r) => r.key === "noBurn")!.verdict, "too few to tell");
  const other = scoreSecHistory(synth(dates, 20, (i) => i < 8, (k) => -0.03 - (k % 3) * 0.002), "2027-01-01T00:00:00Z");
  assert.equal(other.rules.find((r) => r.key === "noBurn")!.verdict, "points the other way");
  assert.equal(strong.registerId, SEC_HISTORY_ID);
});

test("verdict words and the judging gate", () => {
  const cell = (o: Partial<HorizonCell>): HorizonCell => ({ h: 5, dates: 30, flagged: 300, gross: 0, tGross: 0, net: -0.005, tNet: -1, halves: [{ from: "a", net: -0.005, gross: 0 }, { from: "b", net: -0.005, gross: 0 }], ...o });
  assert.equal(ruleVerdict([cell({}), cell({ h: 20 })]), "no edge");
  assert.equal(ruleVerdict([cell({ dates: 23 }), cell({ h: 20, dates: 10 })]), "too few to tell");
  assert.equal(readyToJudge(999, "2027-01-01"), false);
  assert.equal(readyToJudge(1000, "2027-01-01"), true);
  assert.equal(readyToJudge(300, "2027-03-30"), false);
  assert.equal(readyToJudge(300, "2027-03-31"), true);
  assert.equal(readyToJudge(299, "2027-06-01"), false);
});

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

test("due lists: never-read first, nothing within 30 days, prices only for companies with facts", () => {
  const now = Date.parse("2026-12-07T00:00:00Z");
  const st: SecHistoryState = { facts: { AAA: now - 40 * 86400000, BBB: now - 86400000, CCC: -now }, prices: { AAA: now - 86400000 } };
  assert.deepEqual(dueForFacts(["AAA", "BBB", "CCC", "DDD"], st, now), ["DDD", "AAA"]);
  assert.deepEqual(dueForPrices(st, now, 10), ["BBB"]);
  assert.equal(coveredCount(st), 1);
});

test("collector steps on an in-memory store: capped facts reads, closes kept, judged once and never again", async () => {
  const sql = await memoryDb();
  const now = Date.parse("2026-12-07T22:00:00Z");
  const asked: string[] = [];
  const msg = await collectSecHistoryFacts(sql, {
    now,
    deps: {
      tickers: async () => ({ SOFI: "0001818874", AAPL: "0000320193", PLUG: "0001093691", OPEN: "0001801169", F: "0000037996", NIO: "0001736541", BB: "0001070235", GRAB: "0001855612", LCID: "0001811210", RIG: "0001451505" }),
      factsJson: async (cik) => {
        asked.push(cik);
        return FACTS;
      },
      pauseMs: 0,
    },
  });
  assert.ok(asked.length <= 8, "at most 8 companies a run");
  assert.match(msg, /^sec history facts: \d+ companies read/);
  assert.equal(noteState(msg), "ok");
  const state = (await sql<{ value: SecHistoryState }>`select value from kv where key = ${STATE_KEY}`)[0].value;
  const read = Object.keys(state.facts).filter((s) => state.facts[s] > 0);
  assert.equal(read.length, asked.length);
  // Prices: a fake spark answering five years of made-up closes for every symbol asked.
  const days: string[] = [];
  let d = "2021-12-08";
  while (d <= "2026-12-04") {
    days.push(d);
    d = sessionsAfter(d, 1);
  }
  const pm = await collectSecHistoryPrices(sql, { now, spark: async (syms) => new Map(syms.map((s) => [s, { days, closes: days.map((_, i) => 10 + i * 0.01) }])) });
  assert.match(pm, /closes kept for \d+ companies/);
  const one = (await sql<{ value: { closes: Record<string, unknown> } }>`select value from kv where key = ${COMPANY_PREFIX + read[0]}`)[0].value;
  assert.ok(Object.keys(one.closes).length >= 55, "month-ends from 2022 on");
  // Under the gate: not judged.
  assert.match(await scoreSecHistoryStep(sql, { now }), /judged at 1,000/);
  // On 2027-03-31 the gate is 300; fake 300 covered companies in the state to reach it, then judge once.
  const st = (await sql<{ value: SecHistoryState }>`select value from kv where key = ${STATE_KEY}`)[0].value;
  for (let i = 0; i < 300; i++) {
    st.facts[`Z${i}`] = now;
    st.prices[`Z${i}`] = now;
  }
  await sql`update kv set value = ${JSON.stringify(st)}::jsonb where key = ${STATE_KEY}`;
  const later = Date.parse("2027-03-31T22:00:00Z");
  assert.match(await scoreSecHistoryStep(sql, { now: later }), /^score sec history: judged on \d+ companies/);
  const stored = (await sql<{ value: { judgedAt: string } }>`select value from kv where key = ${RESULTS_KEY}`)[0].value;
  assert.equal(stored.judgedAt.slice(0, 10), "2027-03-31");
  assert.match(await scoreSecHistoryStep(sql, { now: later + 86400000 }), /not recomputed/);
});

test("facts step: no contact header -> nothing asked; a paused SEC -> nothing asked", async () => {
  const sql = await memoryDb();
  const prev = process.env.SEC_CONTACT;
  delete process.env.SEC_CONTACT;
  delete process.env.SEC_DATA;
  assert.match(await collectSecHistoryFacts(sql, {}), /no contact header/);
  if (prev != null) process.env.SEC_CONTACT = prev;
  await sql`insert into kv (key, value) values (${"sec-refusal"}, ${JSON.stringify({ at: Date.now(), status: 403 })}::jsonb)`;
  let asked = 0;
  const m = await collectSecHistoryFacts(sql, { deps: { factsJson: async () => (asked++, FACTS), tickers: async () => ({}) } });
  assert.equal(asked, 0);
  assert.match(m, /paused/);
});

// ------------------------------------------------------------------ the Drivers card's labels

const reading = (key: string, lean: -1 | 0 | 1): Reading => ({ key, label: key, value: "x", src: "s", at: null, lean, tag: { word: "Untested", registerId: null, note: "" }, feature: null });
const JUDGED: SecHistoryForCard = {
  registerId: SEC_HISTORY_ID,
  judgedAt: "2027-01-05T00:00:00Z",
  coverage: { companies: 1000, from: "2022-01-31", to: "2026-11-30" },
  rules: [
    { key: "revenueGrowth", label: "Revenue up", verdict: "no edge", horizons: [{ h: 5, dates: 58, flagged: 4000, gross: 0.001, tGross: 0.5, net: -0.004, tNet: -2, }, { h: 20, dates: 58, flagged: 4000, gross: 0.002, tGross: 0.4, net: -0.003, tNet: -1 }] },
    { key: "shareGrowth", label: "Shares up 20%", verdict: "passed", horizons: [{ h: 5, dates: 58, flagged: 900, gross: 0.01, tGross: 3.5, net: 0.005, tNet: 3.1 }, { h: 20, dates: 58, flagged: 900, gross: 0.02, tGross: 3.2, net: 0.015, tNet: 3.0 }] },
  ],
};

test("card: SEC readings say Being tested until judged, then take their own verdict and numbers", () => {
  const before = settleTag(reading("yoy", 1), "fundamental" as never, "equity", null);
  assert.equal(before.tag.word, "Being tested");
  assert.equal(before.tag.registerId, SEC_HISTORY_ID);
  const after = settleTag(reading("yoy", 1), "fundamental" as never, "equity", JUDGED);
  assert.equal(after.tag.word, "Tested: no edge");
  assert.match(after.tag.note, /SEC filings as filed at the time/);
  assert.equal(settleTag(reading("shares", -1), "corporate" as never, "equity", JUDGED).tag.word, "Tested: passed");
  assert.equal(secHistoryTag(reading("shares", 1), JUDGED), null, "a falling share count is not the tested rule");
  assert.equal(secHistoryTag(reading("runway", -1), JUDGED), null, "not in the judged result: no tag");
  assert.equal(settleTag(reading("runway", -1), "fundamental" as never, "equity", JUDGED).tag.word, "Being tested");
  assert.equal(settleTag(reading("runway", 0), "fundamental" as never, "equity", JUDGED).tag.word, "Context");
});

test("card: engineCards passes the row's SEC result through", () => {
  const d = {
    symbol: "ABC", name: "ABC", kind: "equity", lists: ["under10"], sector: null, price: null, chg: null, ret20: null, fromHigh: null, rvol: null, above20: null, rvol2in5: null, up5: null, gap: null, dollarVol: null, highTightFlag: null,
    squeeze: null, options: null, media: null, analyst: null, supply: null, halts: null, sectorRel5: null, catalysts: [], today: "2026-12-07",
    health: { yoy: 0.3, rises: 4, steps: 4, runway: null, noBurn: true, quarterEnd: "2026-09-30", newerReported: null, readAt: null, pileDirection: null },
    secHistory: JUDGED,
  } as unknown as DriverInput;
  const yoy = engineCards(d, null).flatMap((c) => c.readings).find((r) => r.key === "yoy")!;
  assert.equal(yoy.tag.word, "Tested: no edge");
  const burn = engineCards({ ...d, secHistory: null }, null).flatMap((c) => c.readings).find((r) => r.key === "burn")!;
  assert.equal(burn.tag.word, "Being tested");
});
