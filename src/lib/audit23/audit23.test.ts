// audit23 (audit track round 12 of 40, 2026-12-25): the settlement cross-check (G2, register
// 2026-12-25-audit23-settlement-cross-check) and the gap record's reading by rule (register
// 2026-12-25-audit23-gap-reading-by-rule). Run through scripts/audit23-suite.test.mjs (no-real-fetch preloaded). No test
// reads a live state or assumes another round's merge: each builds its own replies, rows and spells.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { KEEP_EXAMPLES, kalshiCross, mergeTally, polymarketCross, recheckOf, spareOf, type RunFindings } from "./settle-check.ts";
import { GAP_RULES, LASTING, TRANSITION_MS, eraTable, readingOf, ruleOf, type Spell } from "./gap-eras.ts";

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600000).toISOString();

// ------------------------------------------------------------------ Grading: the cross-check's pure parts

test("free places: none for an empty list or a full last request; the rest of the last request otherwise", () => {
  assert.equal(spareOf(0, 60), 0);
  assert.equal(spareOf(60, 60), 0);
  assert.equal(spareOf(120, 60), 0);
  assert.equal(spareOf(1, 60), 59);
  assert.equal(spareOf(61, 60), 59);
  assert.equal(spareOf(25, 40), 15);
  assert.equal(spareOf(Number.NaN, 40), 0);
});

test("Kalshi: the settlement value and the status are read apart from our verdict", () => {
  assert.deepEqual(kalshiCross({ result: "yes", status: "finalized", settlement_value_dollars: "1.0000" }), { verdict: "yes", value: "agree", status: "agree" });
  assert.deepEqual(kalshiCross({ result: "no", status: "settled", settlement_value: 0 }), { verdict: "no", value: "agree", status: "agree" });
  // A yes that paid nothing, a no that paid a dollar: the other field disagrees.
  assert.equal(kalshiCross({ result: "yes", status: "finalized", settlement_value_dollars: "0.0000" })!.value, "disagree");
  assert.equal(kalshiCross({ result: "no", status: "finalized", settlement_value: 100 })!.value, "disagree");
  // The dollars field is read before the cents field.
  assert.equal(kalshiCross({ result: "yes", settlement_value_dollars: "1", settlement_value: 0 })!.value, "agree");
  // No field is counted as absent, never as agreement; a trading status beside a result disagrees.
  assert.deepEqual(kalshiCross({ result: "yes" }), { verdict: "yes", value: "no field", status: "no field" });
  assert.equal(kalshiCross({ result: "yes", status: "active" })!.status, "disagree");
  // A market our verdict does not settle is not counted.
  assert.equal(kalshiCross({ result: "", status: "closed" }), null);
  assert.equal(kalshiCross({ result: "void" }), null);
});

test("Polymarket: the resolution status and exact payouts are read apart from our verdict", () => {
  assert.deepEqual(polymarketCross({ closed: true, umaResolutionStatus: "resolved", outcomePrices: "[\"1\", \"0\"]" }), { verdict: "yes", status: "agree", exact: "agree" });
  assert.deepEqual(polymarketCross({ closed: true, umaResolutionStatus: "resolved", outcomePrices: ["0", "1"] }), { verdict: "no", status: "agree", exact: "agree" });
  // Our verdict settles a closed market with no status, and one at 0.995 and 0.005: both are counted, apart.
  assert.deepEqual(polymarketCross({ closed: true, outcomePrices: "[\"0.995\", \"0.005\"]" }), { verdict: "yes", status: "no field", exact: "disagree" });
  // Still in dispute or open: our verdict does not settle it, so it is not counted.
  assert.equal(polymarketCross({ closed: true, umaResolutionStatus: "disputed", outcomePrices: "[\"1\", \"0\"]" }), null);
  assert.equal(polymarketCross({ closed: false, outcomePrices: "[\"1\", \"0\"]" }), null);
});

test("a stored result against the exchange's word now: same, flipped, unsettled, settled now, not returned", () => {
  const s = (yes: boolean | null, reason: string | null = null) => ({ venue: "kalshi", id: "K", yes, reason });
  assert.equal(recheckOf(s(true), "yes"), "same");
  assert.equal(recheckOf(s(false), "no"), "same");
  assert.equal(recheckOf(s(true), "no"), "flipped");
  assert.equal(recheckOf(s(false), "yes"), "flipped");
  assert.equal(recheckOf(s(true), "void"), "unsettled");
  assert.equal(recheckOf(s(false), "open"), "unsettled");
  assert.equal(recheckOf(s(true), "pending"), "unsettled");
  assert.equal(recheckOf(s(null, "exchange-void"), "yes"), "settled now");
  assert.equal(recheckOf(s(null), "void"), "same");
  assert.equal(recheckOf(s(null), "pending"), "same");
  assert.equal(recheckOf(s(true), undefined), "not returned");
});

test("the kept tally adds each run, keeps at most 40 examples newest first, and starts again on another shape", () => {
  const run = (at: string, flips: number): RunFindings => ({
    at,
    spare: { kalshi: 10, polymarket: 0 },
    kalshiMarkets: [{ ticker: "K1", result: "yes", status: "finalized", settlement_value_dollars: "1" }],
    polymarketMarkets: [{ id: "9", closed: true, outcomePrices: "[\"0.995\",\"0.005\"]" }],
    rechecked: Array.from({ length: flips }, (_, i) => ({ stored: { venue: "kalshi", id: `F${i}`, yes: true, reason: null }, now: "no" as const })),
  });
  const a = mergeTally(null, run("2026-12-25T10:00:00Z", 1));
  assert.equal(a.runs, 1);
  assert.equal(a.since, "2026-12-25T10:00:00Z");
  assert.deepEqual(a.cross.kalshi, { settled: 1, "value agree": 1, "status agree": 1 });
  assert.deepEqual(a.cross.polymarket, { settled: 1, "status no field": 1, "exact disagree": 1 });
  assert.deepEqual(a.recheck.kalshi, { flipped: 1 });
  assert.equal(a.examples.length, 2, "the inexact Polymarket payout and the flip");
  const b = mergeTally(a, run("2026-12-25T10:30:00Z", 50));
  assert.equal(b.runs, 2);
  assert.equal(b.since, "2026-12-25T10:00:00Z");
  assert.equal(b.recheck.kalshi.flipped, 51);
  assert.equal(b.cross.kalshi.settled, 2);
  assert.equal(b.examples.length, KEEP_EXAMPLES);
  assert.equal(b.examples[0].at, "2026-12-25T10:30:00Z");
  assert.deepEqual(b.last.recheck.kalshi, { flipped: 50 });
  const c = mergeTally({ v: 0 } as never, run("2026-12-25T11:00:00Z", 0));
  assert.equal(c.runs, 1);
});

// ------------------------------------------------------------------ Grading: the cross-check inside gradeBets

async function grading() {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const server = await import("../bets.server.ts");
  const guard = await import("../bets-guard.ts");
  guard.forgetTurns();
  guard.forgetRefusals();
  const mark = (venue: string, id: string, closes: string) =>
    sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, closes_at) values ($1, $2, current_date - 1, 0.6, 0.59, 0.61, $3)`, [venue, id, closes]);
  const stored = (venue: string, id: string, yes: boolean | null, checked: string, reason: string | null = null) =>
    sql.query(`insert into bet_results (venue, id, yes, reason, checked_at) values ($1, $2, $3, $4, $5)`, [venue, id, yes, reason, checked]);
  return { sql, server, mark, stored };
}

function fakeExchange(asked: string[], kalshi: Record<string, Record<string, unknown>>, poly: Record<string, Record<string, unknown>> = {}) {
  return (async (input: string | URL) => {
    const url = decodeURIComponent(String(input));
    asked.push(url);
    if (url.includes("kalshi.com")) return Response.json({ markets: Object.entries(kalshi).filter(([t]) => url.includes(t)).map(([ticker, m]) => ({ ticker, ...m })) });
    if (url.includes("polymarket.com")) return Response.json(Object.entries(poly).filter(([id]) => url.includes(`id=${id}`)).map(([id, m]) => ({ id, ...m })));
    throw new Error(`no network in this test (${url})`);
  }) as typeof fetch;
}

test("gradeBets asks stored results again in its last request's free places: no new request, nothing rewritten", async () => {
  const { sql, server, mark, stored } = await grading();
  await mark("kalshi", "K-DUE", hoursAgo(30));
  await mark("polymarket", "71", hoursAgo(30));
  // Written a day and ten minutes ago: in the slice re-asked. One flipped since, one the same; and one written an hour
  // ago, outside the slice; and a ceiling void, which the grader asks again itself.
  await stored("kalshi", "K-FLIP", true, hoursAgo(24.17));
  await stored("kalshi", "K-SAME", false, hoursAgo(24.2));
  await stored("kalshi", "K-NEW", true, hoursAgo(1));
  await stored("polymarket", "81", null, hoursAgo(24.1), "exchange-void");
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = fakeExchange(
    asked,
    {
      "K-DUE": { result: "yes", status: "finalized", settlement_value_dollars: "1.0000" },
      "K-FLIP": { result: "no", status: "finalized", settlement_value_dollars: "0.0000" },
      "K-SAME": { result: "no", status: "finalized" },
      "K-NEW": { result: "no", status: "finalized" },
    },
    { "71": { closed: true, outcomePrices: "[\"0.995\",\"0.005\"]" }, "81": { closed: true, umaResolutionStatus: "resolved", outcomePrices: "[\"0\",\"1\"]" } },
  );
  try {
    assert.match(await server.gradeBets(sql, Date.now() + 20000), /^bets graded 2 of 2 closed/);
  } finally {
    globalThis.fetch = real;
  }
  const k = asked.filter((u) => u.includes("kalshi.com"));
  const p = asked.filter((u) => u.includes("polymarket.com"));
  assert.equal(k.length, 1, "one Kalshi request, as before");
  assert.equal(p.length, 1, "one Polymarket request, as before");
  assert.ok(k[0].includes("K-DUE") && k[0].includes("K-FLIP") && k[0].includes("K-SAME"), k[0]);
  assert.ok(!k[0].includes("K-NEW"), "a result written an hour ago is not in the slice");
  assert.ok(p[0].includes("id=71") && p[0].includes("id=81"), p[0]);
  // Nothing stored is rewritten: the flip stays as stored, the void stays void.
  const results = Object.fromEntries((await sql<{ venue: string; id: string; yes: boolean | null }>`select venue, id, yes from bet_results`).map((r) => [`${r.venue}|${r.id}`, r.yes]));
  assert.equal(results["kalshi|K-FLIP"], true);
  assert.equal(results["polymarket|81"], null);
  assert.equal(results["kalshi|K-DUE"], true);
  assert.equal(results["polymarket|71"], true);
  // The re-asked results leave no grading-queue rows.
  const checks = (await sql<{ id: string }>`select id from bet_grade_checks order by id`).map((r) => r.id);
  assert.deepEqual(checks, ["71", "K-DUE"]);
  const { readSettleCheck } = await import("./settle-read.server.ts");
  const r = await readSettleCheck(sql);
  assert.ok(r.tally);
  assert.deepEqual(r.tally!.recheck.kalshi, { flipped: 1, same: 1 });
  assert.deepEqual(r.tally!.recheck.polymarket, { "settled now": 1 });
  // The due bets' replies are cross-read (and the re-asked ones are not counted twice there).
  assert.equal(r.tally!.cross.kalshi.settled, 1);
  assert.equal(r.tally!.cross.kalshi["value agree"], 1);
  assert.equal(r.tally!.cross.polymarket["exact disagree"], 1);
  assert.equal(r.tally!.last.spare.kalshi, 59);
  assert.equal(r.tally!.last.spare.polymarket, 39);
  assert.ok(r.tally!.examples.some((e) => e.id === "K-FLIP" && /stored yes, now no/.test(e.what)));
});

test("a full last request carries no stored result", async () => {
  const { sql, server, mark, stored } = await grading();
  for (let i = 0; i < 60; i++) await mark("kalshi", `K${String(i).padStart(2, "0")}`, hoursAgo(30));
  await stored("kalshi", "K-OLD", true, hoursAgo(24.2));
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = fakeExchange(asked, {});
  try {
    await server.gradeBets(sql, Date.now() + 20000);
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(asked.length, 1);
  assert.ok(!asked[0].includes("K-OLD"));
  const { readSettleCheck } = await import("./settle-read.server.ts");
  assert.equal((await readSettleCheck(sql)).tally!.last.spare.kalshi, 0);
});

test("the route grades every graded BUY verdict again from today's results and names any that would change", async () => {
  const { regradeVerdicts } = await import("./settle-read.server.ts");
  const base = { venue: "kalshi", id: "K", kind: "model", side: "yes", cost: 0.4, other_side: null, other_cost: null, placebo_cost: null, has: true, other_has: false };
  const r = regradeVerdicts([
    { ...base, result: 0.6, voided: false, yes: true },
    { ...base, id: "K2", result: -0.4, voided: false, yes: true },
    { ...base, id: "K3", result: null, voided: true, yes: false },
  ]);
  assert.equal(r.rows, 3);
  assert.equal(r.same, 1);
  assert.equal(r.differ, 2);
  assert.deepEqual(r.examples.map((e) => e.key), ["kalshi|K2|model|yes", "kalshi|K3|model|yes"]);
});

test("the grader's hook: one pick call a venue on the free places, the cross-read on the same replies, one kv write a run", () => {
  const src = read("src/lib/bets.server.ts");
  assert.match(src, /const spare = \{ kalshi: spareOf\(sizes\.kalshi, RECHECK_PER_ASK\.kalshi\), polymarket: spareOf\(sizes\.polymarket, RECHECK_PER_ASK\.polymarket\) \}/);
  assert.match(src, /recheckPicks\(sql, "kalshi", spare\.kalshi\)/);
  assert.match(src, /recheckPicks\(sql, "polymarket", spare\.polymarket\)/);
  // Only the last request of each exchange carries them.
  assert.match(src, /const more = n === lastBatch\[venue\] \? extra\[venue\]\.map\(\(x\) => x\.id\) : \[\];/);
  assert.match(src, /keepSettleCheck\(sql, \{/);
  // The stored results asked again never reach the grade rows or the queue's memory.
  assert.doesNotMatch(src, /outcomes\.push\(\{ venue, ids: \[\.\.\.batch/);
  assert.doesNotMatch(src, /read(Kalshi|Polymarket)Markets\(more, (markets|body), read\)/);
});

// ------------------------------------------------------------------ Formulas: the 2027-03-06 reading by rule

const at = (iso: string) => Date.parse(iso);
const spell = (source: string, kind: string, first: string, minutes: number, checks = 2): Spell => ({ source, kind, firstSeen: at(first), lastSeen: at(first) + minutes * 60000, checks, bestProfit: 1 });

test("a spell belongs to the rule in force at its first sighting; the 3 hours after a rule's commit are apart", () => {
  const audit21 = at("2026-12-25T01:10:30Z");
  assert.equal(ruleOf(spell("gaps", "cross", "2026-12-20T00:00:00Z", 10)).rule, "original");
  assert.equal(ruleOf(spell("gaps", "cross", "2026-12-24T21:00:00Z", 10)).rule, "2026-12-24-audit20-gap-sightings-at-size");
  assert.equal(ruleOf({ ...spell("gaps", "cross", "2026-12-25T00:00:00Z", 10), firstSeen: audit21 + TRANSITION_MS - 1 }).rule, "in transition");
  assert.equal(ruleOf({ ...spell("gaps", "cross", "2026-12-25T00:00:00Z", 10), firstSeen: audit21 + TRANSITION_MS }).rule, "2026-12-24-audit21-gap-books-walked");
  // audit21 touched cross pairs only: a ladder first seen after it is still under audit20.
  assert.equal(ruleOf(spell("gaps", "ladder", "2026-12-25T06:00:00Z", 10)).rule, "2026-12-24-audit20-gap-sightings-at-size");
  // Fields: audit16's rule, not audit20's.
  assert.equal(ruleOf(spell("gaps", "field", "2026-12-24T21:00:00Z", 10)).rule, "2026-12-23-audit16-gap-sightings-field-fee");
  // The related check: audit20 only.
  assert.equal(ruleOf(spell("related", "nested", "2026-12-25T06:00:00Z", 10)).rule, "2026-12-24-audit20-gap-sightings-at-size");
  // A spell open across a later rule's start stays with its first rule and is counted in spans.
  const across = ruleOf(spell("gaps", "cross", "2026-12-24T23:00:00Z", 180));
  assert.deepEqual(across, { rule: "2026-12-24-audit20-gap-sightings-at-size", spans: true });
});

test("every rule in GAP_RULES is a registered amendment of the gap record, with a real time", () => {
  const ids = new Set((JSON.parse(read("research/register.json")).entries as Array<{ id: string; amends?: string }>).filter((e) => (e.amends ?? "").includes("2026-12-06-h10-gap-sightings")).map((e) => e.id));
  for (const r of GAP_RULES) {
    assert.ok(ids.has(r.id), r.id);
    assert.ok(Number.isFinite(Date.parse(r.at)), `${r.id} at ${r.at}`);
  }
  // In time order.
  const times = GAP_RULES.map((r) => Date.parse(r.at));
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
});

test("the registered reading over every spell is unchanged; the same reading per rule sits beside it", () => {
  // 30 cross spells of 40 minutes under audit20, 10 of 5 minutes before it: pooled median 40 over 40 spells, lasting.
  const xs = [
    ...Array.from({ length: 30 }, (_, i) => spell("gaps", "cross", `2026-12-24T2${1 + (i % 3)}:0${i % 10}:00Z`, 40)),
    ...Array.from({ length: 10 }, (_, i) => spell("gaps", "cross", `2026-12-22T0${i}:00:00Z`, 5)),
  ];
  const t = eraTable(xs);
  assert.deepEqual(t.pooled, [{ kind: "cross", spells: 40, medianMinutes: 40, word: "lasting", tooFew: false }]);
  const byRule = Object.fromEntries(t.byRule.map((r) => [r.rule, r]));
  assert.equal(byRule.original.spells, 10);
  assert.equal(byRule.original.word, "fleeting");
  assert.equal(byRule.original.tooFew, true);
  assert.equal(byRule["2026-12-24-audit20-gap-sightings-at-size"].spells, 30);
  assert.equal(byRule["2026-12-24-audit20-gap-sightings-at-size"].word, "lasting");
  assert.equal(t.current.find((c) => c.kind === "cross")!.rule, GAP_RULES.filter((r) => r.kinds !== "all" && r.kinds.includes("cross")).at(-1)!.id);
  // The bar is the registered one.
  assert.deepEqual(LASTING, { medianMinutes: 30, minSpells: 30 });
  assert.equal(readingOf([]).word, "fleeting");
});

test("the rules route reads arb_sightings by rule with selects only, and the collect route answers inside the window only", async () => {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const ins = (key: string, kind: string, source: string, first: string, minutes: number) =>
    sql.query(`insert into arb_sightings (key, kind, source, first_seen, last_seen, checks, best_profit) values ($1, $2, $3, $4::timestamptz, $4::timestamptz + make_interval(mins => $5), 3, 0.5)`, [key, kind, source, first, minutes]);
  await ins("a", "cross", "gaps", "2026-12-20T00:00:00Z", 10);
  await ins("b", "cross", "gaps", "2026-12-26T00:00:00Z", 45);
  await ins("c", "field", "gaps", "2026-12-24T00:00:00Z", 5);
  const { readGapRules } = await import("./gap-eras.server.ts");
  const r = await readGapRules(sql);
  assert.equal(r.transitionHours, 3);
  assert.equal(r.since, "2026-12-20T00:00:00.000Z");
  assert.deepEqual(r.table.byRule.map((x) => `${x.kind}:${x.rule}:${x.spells}`), ["cross:original:1", "cross:2026-12-25-audit22-gap-record-at-100:1", "field:2026-12-23-audit16-gap-sightings-field-fee:1"]);
  const route = read("src/routes/api/collect.ts");
  const block = route.slice(route.indexOf('params.get("only") === "audit23"'), route.indexOf('params.get("only") === "db-audit"'));
  assert.match(block, /tickWindowOpen\(new Date\(\)\)/);
  assert.match(block, /step === "settle"/);
  assert.match(block, /step === "rules"/);
  for (const f of ["src/lib/audit23/settle-read.server.ts", "src/lib/audit23/gap-eras.server.ts"]) assert.doesNotMatch(read(f), /\b(insert|update|delete)\s+(into|from)?\s*\w/i, `${f} only selects`);
});
