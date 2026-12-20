// The guard library (pipeline4). Each guard is tested first on the real past bad row it exists for (tabs17's by-hand
// list, research/tabs17/audit.md), then on a good row of the same kind that must pass. Pure parts, then the store
// against an in-memory Postgres (PGlite) with every migration, then the two collector call sites.
//
//   node --experimental-strip-types --test src/lib/guards/guards.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DIVIDEND_GUARDS, countByGuard, figureProblem, filedSharesGuards, guardOf, notCommonProblem, percentForFraction, runGuards, securityKind, shortOverCount, splitsBetween, stepProblem,
} from "./index.ts";
import { guardFiledCounts } from "./fundamentals.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();

// Relative to the clock, so the suite reads the same under scripts/clock-ahead.mjs.
const NOW = Date.now();
const day = (offset: number) => new Date(NOW + offset * 86_400_000).toISOString().slice(0, 10);

test("figure kinds: each kind's unit and range (share count, chance, yield, change, dates)", () => {
  const ctx = { now: NOW };
  assert.equal(figureProblem("share-count", 10, ctx, "shares"), "shares below 10000 shares", "FBYD's cover page: 10 shares");
  assert.equal(figureProblem("share-count", 15_204_137_000, ctx), null, "a large common share count");
  assert.equal(figureProblem("share-count", 1_234_567.5, ctx, "shares"), "shares not a whole number of shares");
  assert.equal(figureProblem("chance", 1.7, ctx, "price"), "price above 1 as a chance");
  assert.equal(figureProblem("chance", 0.42, ctx), null);
  assert.equal(figureProblem("yield", 2.5, ctx, "forward yield"), "forward yield above 2 as a fraction a year");
  assert.equal(figureProblem("change", -1.2, ctx, "day change"), "day change below -1 as a fraction");
  assert.equal(figureProblem("price", 0, ctx), "price at or below 0 dollars");
  assert.equal(figureProblem("volume", -3, ctx), "volume below 0 shares");
  assert.equal(figureProblem("day", day(2), ctx, "filed"), "filed after today", "a date in the future");
  assert.equal(figureProblem("day", day(0), ctx), null);
  assert.equal(figureProblem("time", NOW + 3_600_000, ctx, "at"), "at in the future");
  assert.equal(figureProblem("share-count", null, ctx), null, "missing is the door's question, not the guard's");
  assert.equal(percentForFraction(4.2, 0.042, "yield"), "yield stored in percent points, not as a fraction (4.2 where 0.042 was expected)");
  assert.equal(percentForFraction(0.042, 0.041), null);
});

test("FBYD (2026-12-20): a filed count of 10 shares against 2.65 million shares short is turned away by the range and by the short position", () => {
  assert.match(shortOverCount(2_652_956, 10) ?? "", /share count under 1\/2 of the shares sold short/);
  assert.equal(shortOverCount(2_652_956, 22_000_000), null, "a real count");
  assert.equal(shortOverCount(1.5e6, 1e6), null, "short interest above the count (150%) happens; only past twice it is the count that is wrong");
  const g = guardFiledCounts("FBYD", { shares: { value: 10, asOf: "2026-11-14", basis: "cover page" }, quarters: [{ end: "2026-06-30", sharesOutstanding: 8_120_000 }, { end: "2026-09-30", sharesOutstanding: 10 }] }, null, [], null, NOW);
  assert.equal(g.data.shares, null, "the headline count is taken out");
  assert.deepEqual(g.data.quarters.map((q) => q.sharesOutstanding), [8_120_000, null], "only the bad quarter's count is taken out");
  assert.deepEqual(g.bad.map((b) => [b.row.asOf, b.reason]), [["2026-11-14", "guard share-count: shares below 10000 shares"], ["2026-09-30", "guard share-count: shares below 10000 shares"]]);
  assert.equal(g.heldNow, null, "an impossible count is never held for confirmation");
});

test("share counts: a step from the kept count passes only when a split explains it", () => {
  const prev = { value: 60_000_000, asOf: "2026-08-01" };
  const one = (value: number, splits: Array<{ day: string; ratio: number }> = []) => runGuards(filedSharesGuards(prev, splits), [{ symbol: "X", value, asOf: "2026-11-01" }], { now: NOW }).bad.map((b) => b.reason);
  assert.deepEqual(one(66_000_000), [], "a 10% offering");
  assert.deepEqual(one(3_000_000), ["guard share-step: shares stepped down more than 4x from the kept value with no split to explain it"], "a 1-for-20 with no split on file");
  assert.deepEqual(one(3_000_000, [{ day: "2026-09-15", ratio: 0.05 }]), [], "the 1-for-20 reverse split on file explains it");
  assert.deepEqual(one(600_000_000, [{ day: "2026-09-15", ratio: 0.05 }]), ["guard share-step: shares stepped up more than 4x from the kept value and the splits between do not explain it"]);
  assert.equal(splitsBetween([{ day: "2026-09-15", ratio: 2 }, { day: "2026-10-15", ratio: 3 }, { day: "2026-12-15", ratio: 10 }], "2026-08-01", "2026-11-01"), 6, "only the splits between multiply");
  // A price moves the other way: a 10-for-1 split takes it to a tenth.
  assert.equal(stepProblem({ kind: "price", prev: { value: 1200, day: "2026-06-07" }, next: { value: 121, day: "2026-06-10" }, splits: [{ day: "2026-06-10", ratio: 10 }] }), null);
  assert.match(stepProblem({ kind: "price", prev: { value: 1200, day: "2026-06-07" }, next: { value: 121, day: "2026-06-10" } }) ?? "", /with no split to explain it/);
  assert.equal(stepProblem({ kind: "price", prev: { value: 1200, day: "2026-06-07" }, next: { value: 121, day: "2026-06-10" }, held: 120.5 }), null, "a second read that agrees with the value held last time is a confirmed move");
});

test("RLI (2026-12-20): a $3.00 special read as the regular payment (forward 20.9%, last raise +1,667%) is held back; real high yields pass", () => {
  // As the table showed it before tabs17's fix: close $60.85, forward 4 x $3.18, the past year's payments $3.52 with no
  // special marked, raise 0.18 -> 3.18.
  const rli = { s: "RLI", yT: 3.52 / 60.85, yF: 12.72 / 60.85, ttm: 3.52, fwd: 12.72, special: 0, raisePct: 3.18 / 0.18 - 1, lastAmt: 3.18 };
  const g = runGuards(DIVIDEND_GUARDS, [rli], { now: NOW });
  assert.deepEqual(g.bad.map((b) => b.reason), ["guard special-as-regular: forward rate over 2.5x the past year's regular payments on a forward yield above 8%: a special read as regular"]);
  // Raise alone, with the past year's payments all marked special (nothing regular to compare with).
  assert.deepEqual(runGuards(DIVIDEND_GUARDS, [{ ...rli, special: 3.52 }], { now: NOW }).bad.map((b) => guardOf(b.reason)), ["special-as-regular"]);
  const fixed = { s: "RLI", yT: 3.52 / 60.85, yF: 0.72 / 60.85, ttm: 3.52, fwd: 0.72, special: 3.18, raisePct: 0.125 };
  const oxlc = { s: "OXLC", yT: 0.2, yF: 0.2, ttm: 1.08, fwd: 1.08, special: 0, raisePct: null };
  const agnc = { s: "AGNC", yT: 0.145, yF: 0.146, ttm: 1.44, fwd: 1.44, special: 0, raisePct: null };
  const starter = { s: "NEW", yT: 0.01, yF: 0.04, ttm: 0.25, fwd: 1, special: 0, raisePct: null };
  const token = { s: "TOK", yT: 0.004, yF: 0.03, ttm: 0.04, fwd: 0.4, special: 0, raisePct: 9 };
  assert.deepEqual(runGuards(DIVIDEND_GUARDS, [fixed, oxlc, agnc, starter, token], { now: NOW }).good.map((r) => r.s), ["RLI", "OXLC", "AGNC", "NEW", "TOK"], "the fixed RLI row, two real high yields, a first-year payer and a token-to-real raise all pass");
  assert.deepEqual(runGuards(DIVIDEND_GUARDS, [{ ...oxlc, yF: 2.4 }], { now: NOW }).bad.map((b) => b.reason), ["guard yield: forward yield above 2 as a fraction a year"]);
});

test("FCNCP (2026-12-18): First Citizens' depositary preferred is a preferred by the symbol file, by its name, and by its symbol form", () => {
  assert.deepEqual(securityKind("FCNCP", { code: "p" }), { kind: "preferred", by: "symbol file" });
  assert.deepEqual(securityKind("FCNCP", { name: "First Citizens BancShares, Inc. - Depositary Shares Each Representing a 1/40th Interest" }), { kind: "preferred", by: "name" });
  assert.deepEqual(securityKind("FCNCP"), { kind: "preferred", by: "symbol form" });
  assert.match(notCommonProblem(securityKind("FCNCP", { code: "p" })) ?? "", /a preferred, not a common share/);
  // tabs17's six notes on Undervalued (Entergy first-mortgage bonds) by the file; by name too.
  assert.equal(securityKind("EAI", { code: "n" }).kind, "note");
  assert.equal(securityKind("EAI", { name: "Entergy Arkansas, LLC First Mortgage Bonds, 4.875% Series due September 1, 2066" }).kind, "note");
  assert.equal(securityKind("RGTIW", { name: "Rigetti Computing, Inc. - Warrants" }).kind, "warrant");
  assert.equal(securityKind("PSA-PH").kind, "preferred");
  assert.equal(securityKind("ACR$C").kind, "preferred");
  // Common shares and funds pass: a name with "Unit", "Bright" or "Preferred" in a fund's name is not a security type.
  for (const [s, name] of [["AAPL", "Apple Inc. - Common Stock"], ["UNIT", "Uniti Group Inc."], ["BFAM", "Bright Horizons Family Solutions Inc."], ["FPE", "First Trust Preferred Securities and Income ETF"], ["BRK.B", "Berkshire Hathaway Inc."]] as const) {
    assert.equal(notCommonProblem(securityKind(s, { name, nasdaq: false }), { funds: true }), null, `${s} passes`);
  }
  assert.equal(notCommonProblem(securityKind("ZZZZ")), null, "unknown passes (no evidence)");
  assert.match(notCommonProblem(securityKind("SPY", { code: "f" })) ?? "", /a fund/);
  assert.equal(notCommonProblem(securityKind("SPY", { code: "f" }), { funds: true }), null);
});

test("the security fallback (name, then symbol form) against every row of the exchanges' symbol file: few misses, almost no common share turned away", async () => {
  const { listedDirectory } = await import("../listed-directory-data.ts");
  const NC = new Set(["preferred", "warrant", "unit", "right", "note"]);
  let nc = 0, ncCaught = 0, common = 0, commonOut = 0;
  for (const r of listedDirectory.rows) {
    const truth = { s: "common", a: "adr", f: "fund", p: "preferred", w: "warrant", u: "unit", r: "right", n: "note" }[r[3]] ?? "unknown";
    const k = securityKind(r[0], { name: r[1], nasdaq: r[2] === "Q" }).kind;
    if (NC.has(truth)) {
      nc++;
      if (NC.has(k)) ncCaught++;
    } else {
      common++;
      if (NC.has(k)) commonOut++;
    }
  }
  assert.ok(nc > 1000 && common > 10_000, `the file is whole: ${nc} non-common, ${common} other`);
  assert.ok(ncCaught / nc >= 0.9, `the fallback finds ${ncCaught} of ${nc} non-common listings`);
  assert.ok(commonOut / common <= 0.002, `the fallback turns away ${commonOut} of ${common} common shares, ADRs and funds`);
});

test("reasons name their guard; counts by guard put the door's own reasons under 'door'", () => {
  assert.equal(guardOf("guard share-count: shares below 10000 shares"), "share-count");
  assert.equal(guardOf("price at or below 0 dollars"), null);
  assert.deepEqual(countByGuard([{ reason: "guard share-count: a", n: 2 }, { reason: "price at or below 0 dollars", n: 5 }, { reason: "guard share-count: b", n: 4 }, { reason: "guard special-as-regular: c", n: 1 }]), [
    { guard: "share-count", n: 6 },
    { guard: "door", n: 5 },
    { guard: "special-as-regular", n: 1 },
  ]);
});

test("the store: guarded rows go to ingest_quarantine with the guard's reason, the rest are returned to write; Data status counts them by guard", async () => {
  const sql = await migratedDb();
  const { guarded, guardCounts } = await import("./guards.server.ts");
  const rows = [
    { s: "RLI", yT: 0.058, yF: 0.209, ttm: 3.52, fwd: 12.72, special: 0, raisePct: 16.67 },
    { s: "KO", yT: 0.029, yF: 0.03, ttm: 2.04, fwd: 2.12, special: 0, raisePct: 0.04 },
  ];
  const good = await guarded(sql, "dividends-view", "yahoo-chart", DIVIDEND_GUARDS, rows, { now: Date.now() });
  assert.deepEqual(good.map((r) => r.s), ["KO"]);
  const kept = await sql<{ dataset: string; source: string; reason: string; n: number; samples: Array<{ s: string }> }>`select dataset, source, reason, n, samples from ingest_quarantine`;
  assert.deepEqual(kept.map((k) => [k.dataset, k.source, guardOf(k.reason), k.n, k.samples.map((x) => x.s)]), [["dividends-view", "yahoo-chart", "special-as-regular", 1, ["RLI"]]]);
  await sql.query(`insert into ingest_quarantine (dataset, source, reason, n, samples, collector, at) values ('price_points', 'yahoo', 'price at or below 0 dollars', 3, '[]'::jsonb, 'local', now())`);
  assert.deepEqual(await guardCounts(sql), [{ guard: "door", n: 3 }, { guard: "special-as-regular", n: 1 }]);
});

test("the SEC figures' one writer: a cover page of 10 shares is kept out of sec-fundamentals and quarantined; the company's other figures stay", async () => {
  const sql = await migratedDb();
  const { loadFundamentals } = await import("../company-fundamentals.server.ts");
  const M = 1e6;
  const q = (y: number, i: number) => ({ start: `${y}-${["01-01", "04-01", "07-01"][i]}`, end: `${y}-${["03-31", "06-30", "09-30"][i]}`, val: (10 + i) * M, form: "10-Q", filed: `${y}-${["05", "08", "11"][i]}-10` });
  const json = {
    cik: 1937987,
    entityName: "Falcon's Beyond Global, Inc.",
    facts: {
      dei: { EntityCommonStockSharesOutstanding: { units: { shares: [{ end: "2026-11-12", val: 10, form: "10-Q", filed: "2026-11-14" }] } } },
      "us-gaap": { Revenues: { units: { USD: [q(2025, 0), q(2025, 1), q(2025, 2), q(2026, 0), q(2026, 1), q(2026, 2)] } } },
    },
  };
  const v = await loadFundamentals("FBYD", 10, NOW, { sql, tickers: async () => ({ FBYD: "0001937987" }), factsJson: async () => json } as never);
  assert.equal(v.status, "ok", "the revenue figures are kept");
  assert.equal(v.data?.shares ?? null, null, "no share count of 10");
  assert.equal(v.valuation.marketValue, null, "so no market value of $100");
  const kept = await sql<{ dataset: string; reason: string; samples: Array<{ symbol: string; value: number }> }>`select dataset, reason, samples from ingest_quarantine`;
  assert.deepEqual(kept.map((k) => [k.dataset, k.reason, k.samples[0].symbol, k.samples[0].value]), [["sec-fundamentals", "guard share-count: shares below 10000 shares", "FBYD", 10]]);
});

test("the Dividends table's one builder: a payer whose forward rate is a special read as regular is quarantined and left out of the table and the marks", async () => {
  const sql = await migratedDb();
  const { buildDividendsView, collectDividends } = await import("../dividends.server.ts");
  const keep = (key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = now()`;
  const t = (iso: string) => Date.parse(iso) / 1000;
  // A Yahoo monthly chart: flat at $50 for ten years, paying $0.50 on the 10th of Feb, May, Aug and Nov.
  const chart = () => {
    const timestamp: number[] = [];
    const close: number[] = [];
    for (let y = 2015; y <= 2026; y++) for (let m = 1; m <= 12; m++) { timestamp.push(t(`${y}-${String(m).padStart(2, "0")}-01T05:00:00Z`)); close.push(50); }
    const dividends: Record<string, { amount: number; date: number }> = {};
    for (let y = 2016; y <= 2026; y++) for (const mo of ["02", "05", "08", "11"]) dividends[`${y}${mo}`] = { amount: 0.5, date: t(`${y}-${mo}-10T14:30:00Z`) };
    return { chart: { result: [{ meta: { currency: "USD", instrumentType: "EQUITY" }, timestamp, indicators: { quote: [{ close }] }, events: { dividends } }] } };
  };
  const now = Date.parse("2026-12-12T02:00:00Z");
  await keep("day-quotes", { day: "2026-12-11", at: "2026-12-11T22:00:00Z", rows: { PAYR: [50, 49, 4e6], RLI: [50, 49, 3e6] } });
  const fetch = (async () => new Response(JSON.stringify(chart()), { status: 200, headers: { "content-type": "application/json" } })) as never;
  const listings = async () => new Map([["PAYR", { name: "Payer Corp", sector: "Utilities", kind: "Stock" as const }], ["RLI", { name: "RLI Corp.", sector: "Financial Services", kind: "Stock" as const }]]);
  await collectDividends(sql, { fetch, now, listings, perPass: 2 });
  // RLI's summary as the rule before tabs17's fix worked it: the newest payment (a $3.00 special with the $0.18
  // regular) read as regular, so the forward rate is 4 x $3.18 against $3.52 paid in the year.
  await sql`update dividend_profiles set summary = jsonb_set(jsonb_set(jsonb_set(summary, '{fwd}', '12.72'::jsonb), '{ttm}', '3.52'::jsonb), '{ttmSpecial}', '0'::jsonb) where symbol = 'RLI'`;
  // The collector's own build wrote this month's marks from the true summaries; start the record afresh.
  await sql`delete from dividend_marks`;
  const view = (await buildDividendsView(sql, now + 3_600_000, { listings }))!;
  assert.deepEqual(view.rows.map((r) => r.s), ["PAYR"], "RLI is not on the page");
  const marks = await sql<{ symbol: string }>`select symbol from dividend_marks`;
  assert.deepEqual(marks.map((m) => m.symbol), ["PAYR"], "nor in the forward record");
  const kept = await sql<{ dataset: string; reason: string; samples: Array<{ s: string; fwd: number }> }>`select dataset, reason, samples from ingest_quarantine`;
  assert.deepEqual(kept.map((k) => [k.dataset, guardOf(k.reason), k.samples[0].s, k.samples[0].fwd]), [["dividends-view", "special-as-regular", "RLI", 12.72]]);
});
