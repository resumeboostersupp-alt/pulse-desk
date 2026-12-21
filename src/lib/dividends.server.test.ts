// The Dividends tab's store against an in-memory database with every migration applied: the collector step reading
// Yahoo's monthly chart through a stub, the table built from stored closes, a refusal pausing the step, a read that
// did not answer, summaries re-worked when the SEC figures change, and the drawer's read with Marketstack's rows held
// behind its own gate. No network: every request goes to the stub, and only Yahoo's chart host is ever asked.
//
//   node --experimental-strip-types --test src/lib/dividends.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import { SUMMARY_RULE, VIEW_KEY, monthAdd, type DivView, type ListingInfo } from "./dividends.ts";

aliasImports();
const { buildDividendsView, collectDividends, loadDividendDetail, loadDividendsView, resummarise } = await import("./dividends.server.ts");

type Db = Awaited<ReturnType<typeof migratedDb>>;
const NOW = Date.parse("2026-12-12T02:00:00Z");
const keep = (sql: Db, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = now()`;
const t = (iso: string) => Date.parse(iso) / 1000;

/** A Yahoo monthly chart answer: flat at `price` from 2014-10, paying `amount` on the 10th of Feb, May, Aug and Nov. */
function chart(price: number, amount: number | null) {
  const timestamp: number[] = [];
  const close: number[] = [];
  for (let m = "2014-10"; m <= "2026-12"; m = monthAdd(m, 1)) { timestamp.push(t(`${m}-01T05:00:00Z`)); close.push(price); }
  const dividends: Record<string, { amount: number; date: number }> = {};
  if (amount != null) for (let y = 2015; y <= 2026; y++) for (const mo of ["02", "05", "08", "11"]) dividends[`${y}${mo}`] = { amount, date: t(`${y}-${mo}-10T14:30:00Z`) };
  return { chart: { result: [{ meta: { currency: "USD", instrumentType: "EQUITY" }, timestamp, indicators: { quote: [{ close }] }, events: { dividends } }] } };
}

function stub(answers: Record<string, { status?: number; body?: unknown }>) {
  const calls: string[] = [];
  const fetch = async (url: string) => {
    calls.push(url);
    const symbol = decodeURIComponent(/chart\/([^?]+)/.exec(url)?.[1] ?? "");
    const a = answers[symbol] ?? { status: 404 };
    return new Response(a.status && a.status !== 200 ? null : JSON.stringify(a.body), { status: a.status ?? 200, headers: { "content-type": "application/json" } });
  };
  return { fetch, calls };
}

const LISTINGS = new Map<string, ListingInfo>([
  ["PAYR", { name: "Payer Corp", sector: "Utilities", kind: "Stock" }],
  ["GROW", { name: "No Dividend Inc", sector: "Technology", kind: "Stock" }],
  ["FUND", { name: "Income Fund", sector: "", kind: "Fund" }],
]);
const listings = async () => LISTINGS;
// close, the close before, the session's volume. By dollars traded: PAYR, FUND, GROW, GONE, BRK-B.
const QUOTES = { day: "2026-12-11", at: "2026-12-11T22:00:00Z", rows: { PAYR: [50, 49, 4e6], FUND: [25, 25, 3e6], GROW: [100, 99, 5e5], GONE: [5, 5, 1e5], "BRK-B": [400, 400, 1e3] } };

test("the step waits for stored closes, then reads the most traded first and builds the table from payers only", async () => {
  const sql = await migratedDb();
  const none = stub({});
  assert.equal(await collectDividends(sql, { fetch: none.fetch, now: NOW, listings }), "dividends: waiting for the first day's stored closes");
  assert.equal(none.calls.length, 0);
  await keep(sql, "day-quotes", QUOTES);
  const web = stub({ PAYR: { body: chart(50, 0.5) }, FUND: { body: chart(25, 0.25) }, GROW: { body: chart(100, null) }, "BRK-B": { body: chart(400, null) } });
  const note = await collectDividends(sql, { fetch: web.fetch, now: NOW, listings, perPass: 3 });
  assert.equal(note, "dividends: 3 read (2 paying); 3 of 5 listings read, 2 payers, 2 waiting");
  assert.deepEqual(web.calls.map((u) => /chart\/([^?]+)/.exec(u)![1]), ["PAYR", "FUND", "GROW"], "most traded first");
  for (const u of web.calls) assert.match(u, /^https:\/\/query1\.finance\.yahoo\.com\/v8\/finance\/chart\/[^?]+\?period1=\d+&period2=\d+&interval=1mo&events=div%2Csplit$/);
  const view = (await loadDividendsView(sql))!;
  assert.deepEqual(view.rows.map((r) => r.s), ["FUND", "PAYR"], "both yield 4%; ties by symbol; the non-payer is not a row");
  const payr = view.rows[1];
  assert.deepEqual([payr.p, payr.pDay, payr.n, payr.sec, payr.kind, payr.freq, payr.asOf, payr.through], [50, "2026-12-11", "Payer Corp", "Utilities", "Stock", "quarterly", "2026-12-12", "2026-11"]);
  assert.ok(Math.abs(payr.yT! - 0.04) < 1e-12 && Math.abs(payr.yF! - 0.04) < 1e-12);
  assert.ok(Math.abs(payr.tr10! - (1.01 ** 4 - 1)) < 1e-9, "flat price, 1% a quarter reinvested");
  assert.ok(Math.abs(payr.pr10!) < 1e-12);
  assert.deepEqual([payr.noCut, payr.noCutPlus, payr.streak, payr.nextEst, payr.traps, payr.secEnd], [10, true, 0, "2027-02-10", [], null]);
  assert.equal(view.rows[0].poNote, "n/c", "a fund's payout ratio is not comparable");
  assert.deepEqual([view.day, view.counts.listed, view.counts.read, view.counts.payers], ["2026-12-11", 5, 3, 2]);
  // The next pass takes the two left; GONE is not carried by Yahoo (404): an answer, kept as a non-payer.
  const second = await collectDividends(sql, { fetch: web.fetch, now: NOW + 60_000, listings, perPass: 3 });
  assert.equal(second, "dividends: 2 read (0 paying); 5 of 5 listings read, 2 payers");
  assert.deepEqual(web.calls.slice(3).map((u) => /chart\/([^?]+)/.exec(u)![1]), ["GONE", "BRK-B"]);
  // Nothing is due for two weeks: no request at all.
  const third = await collectDividends(sql, { fetch: web.fetch, now: NOW + 3 * 86_400_000, listings });
  assert.equal(web.calls.length, 5);
  assert.equal(third, "dividends: 0 read (0 paying); 5 of 5 listings read, 2 payers");
  // After 14 days the payers are due again, the non-payers not yet.
  await collectDividends(sql, { fetch: web.fetch, now: NOW + 15 * 86_400_000, listings });
  assert.deepEqual(web.calls.slice(5).map((u) => /chart\/([^?]+)/.exec(u)![1]).sort(), ["FUND", "PAYR"]);
});

test("a refusal stops the step for a day; a read that does not answer is not asked again for three days", async () => {
  const sql = await migratedDb();
  await keep(sql, "day-quotes", QUOTES);
  const refused = stub({ PAYR: { status: 429 } });
  const note = await collectDividends(sql, { fetch: refused.fetch, now: NOW, listings });
  assert.match(note, /^dividends paused: query1\.finance\.yahoo\.com answered 429; not asked for a day/);
  assert.equal(refused.calls.length, 1, "nothing else is tried after a refusal");
  const again = stub({ PAYR: { body: chart(50, 0.5) } });
  assert.match(await collectDividends(sql, { fetch: again.fetch, now: NOW + 3_600_000, listings }), /^dividends paused/);
  assert.equal(again.calls.length, 0);
  // A day later it reads again. PAYR answers; FUND's answer is a server error (not an answer).
  const flaky = stub({ PAYR: { body: chart(50, 0.5) }, FUND: { status: 500 }, GROW: { body: chart(100, null) } });
  const day2 = NOW + 25 * 3_600_000;
  assert.equal(await collectDividends(sql, { fetch: flaky.fetch, now: day2, listings, perPass: 3 }), "dividends: 2 read (1 paying), 1 not answered; 2 of 5 listings read, 1 payers, 2 waiting");
  const next = stub({ FUND: { body: chart(25, 0.25) }, "BRK-B": { body: chart(400, null) } });
  await collectDividends(sql, { fetch: next.fetch, now: day2 + 3_600_000, listings, perPass: 3 });
  assert.deepEqual(next.calls.map((u) => /chart\/([^?]+)/.exec(u)![1]), ["GONE", "BRK-B"], "FUND waits three days");
  await collectDividends(sql, { fetch: next.fetch, now: day2 + 4 * 86_400_000, listings, perPass: 3 });
  assert.deepEqual(next.calls.slice(2).map((u) => /chart\/([^?]+)/.exec(u)![1]), ["FUND"]);
});

test("stored SEC figures join the row without a request, and a later SEC read re-works the summary", async () => {
  const sql = await migratedDb();
  await keep(sql, "day-quotes", QUOTES);
  const web = stub({ PAYR: { body: chart(50, 0.5) } });
  await collectDividends(sql, { fetch: web.fetch, now: NOW, listings, perPass: 1 });
  assert.equal((await loadDividendsView(sql))!.rows[0].paid, null, "no SEC figures on file yet");
  // The "sec figures" step reads the company (a kept copy with the payouts block).
  await sql`update dividend_profiles set summed_at = now() - interval '1 hour'`;
  await keep(sql, "sec-fundamentals:PAYR", { at: NOW, ok: true, cik: "0000000001", data: {
    payouts: { years: [], ttm: { end: "2026-09-30", basis: "four quarters", dividendsPerShare: 2, dividendsPaid: 200e6, buybacks: 100e6 } },
    ttm: { end: "2026-09-30", netIncome: 400e6, eps: 4, freeCashFlow: 250e6 }, years: [], latest: { end: "2026-09-30", netDebt: 0 },
  } });
  assert.equal(await resummarise(sql), 1);
  assert.equal(await resummarise(sql), 0, "worked once, not again until the SEC copy changes");
  const view = (await buildDividendsView(sql, NOW, { listings }))!;
  const r = view.rows[0];
  assert.deepEqual([r.s, r.paid, r.buy, r.secEnd, r.check, r.asOf], ["PAYR", 200e6, 100e6, "2026-09-30", "agrees", "2026-12-12"]);
  assert.ok(Math.abs(r.poE! - 0.5) < 1e-12 && Math.abs(r.poF! - 0.8) < 1e-12);
  assert.equal(web.calls.length, 1, "no request for any of it");
  assert.deepEqual((await sql<{ key: string }>`select key from kv where key = ${VIEW_KEY}`).length, 1);
});

test("the drawer's read: stored payments with one-offs marked, year-end closes, and Marketstack's rows held behind its own gate", async () => {
  const sql = await migratedDb();
  await keep(sql, "day-quotes", QUOTES);
  const body = chart(50, 0.5);
  (body.chart.result[0].events.dividends as Record<string, { amount: number; date: number }>).special = { amount: 5, date: t("2026-06-20T13:30:00Z") };
  const web = stub({ PAYR: { body } });
  await collectDividends(sql, { fetch: web.fetch, now: NOW, listings, perPass: 1 });
  // Marketstack holds rows for the listing, but its accuracy comparison has not passed: they must not be shown.
  await sql`insert into marketstack_dividends (symbol, ex_day, amount, pay_day, record_day, declared_day, frequency) values ('PAYR', '2026-11-10', 0.5, '2026-12-01', '2026-11-10', '2026-10-20', 'quarterly')`;
  const d = (await loadDividendDetail("payr", sql))!;
  assert.deepEqual([d.symbol, d.readAt, d.currency, d.source], ["PAYR", "2026-12-12T02:00:00.000Z", "USD", "Yahoo monthly chart, dividend and split events"]);
  assert.equal(d.events.length, 49);
  assert.deepEqual(d.payments.slice(0, 3), [{ day: "2026-11-10", amount: 0.5, special: false }, { day: "2026-08-10", amount: 0.5, special: false }, { day: "2026-06-20", amount: 5, special: true }]);
  assert.deepEqual(d.yearEnd.slice(-2), [{ year: 2025, close: 50 }, { year: 2026, close: 50 }]);
  assert.ok(Math.abs(d.summary!.ttm - 7) < 1e-12 && Math.abs(d.summary!.ttmSpecial - 5) < 1e-12 && Math.abs(d.summary!.fwd! - 2) < 1e-12);
  // Owner 2026-12-14: Marketstack's rows are shown before their comparison, labelled.
  assert.equal(d.marketstack.shown, true);
  assert.equal(d.marketstack.source, "Marketstack, not yet cross-checked");
  assert.ok(d.marketstack.why && d.marketstack.why.length > 0, "the gate's own reason is passed on");
  const view = (await loadDividendsView(sql)) as DivView;
  assert.deepEqual(view.rows[0].traps, ["special"]);
  // A listing never read, and an empty symbol.
  const none = (await loadDividendDetail("NOPE", sql))!;
  assert.deepEqual([none.readAt, none.summary, none.events, none.marketstack.rows], [null, null, [], []]);
  assert.equal(await loadDividendDetail("", sql), null);
  assert.equal(web.calls.length, 1, "the drawer contacts no host");
});

test("the monthly marks: one row per payer per month of the stored closes, written once and never rewritten", async () => {
  const sql = await migratedDb();
  await keep(sql, "day-quotes", QUOTES);
  const web = stub({ PAYR: { body: chart(50, 0.5) }, FUND: { body: chart(25, 0.25) } });
  await collectDividends(sql, { fetch: web.fetch, now: NOW, listings, perPass: 2 });
  type Mark = { month: string; symbol: string; day: string; close: number; kind: string; score: number | null; why: string | null; flags: string[]; version: number; parts: unknown };
  const read = () => sql<Mark>`select month, symbol, to_char(day, 'YYYY-MM-DD') as day, close, kind, score, why, flags, version, parts from dividend_marks order by month, symbol`;
  const first = await read();
  assert.deepEqual(first.map((m) => [m.month, m.symbol, m.day, m.close, m.kind, m.score, m.version]), [["2026-12", "FUND", "2026-12-11", 25, "Fund", null, 1], ["2026-12", "PAYR", "2026-12-11", 50, "Stock", null, 1]]);
  assert.match(first[1].why!, /no SEC figures/);
  // SEC figures arrive and the table is built again in the same month: the row shows the score, the mark keeps its first row.
  await sql`update dividend_profiles set summed_at = now() - interval '1 hour'`;
  await keep(sql, "sec-fundamentals:PAYR", { at: NOW, ok: true, data: {
    payouts: { years: [], ttm: { end: "2026-09-30", basis: "four quarters", dividendsPerShare: 2, dividendsPaid: 200e6, buybacks: null } },
    ttm: { end: "2026-09-30", netIncome: 400e6, eps: 4, freeCashFlow: 250e6 }, years: [], latest: { end: "2026-09-30", netDebt: -1 },
  } });
  await resummarise(sql);
  const view = (await buildDividendsView(sql, NOW + 3_600_000, { listings }))!;
  const payr = view.rows.find((r) => r.s === "PAYR")!;
  // 30 (50% of profit) + 8 (80% of free cash flow: over 75%) + 15 (net cash) + 20 (ten years) + 10 = 83.
  assert.deepEqual([payr.sc, payr.scp], [83, [30, 8, 15, 20, 10]]);
  assert.equal(view.counts.scored, 1);
  assert.deepEqual((await read()).map((m) => m.score), [null, null], "never rewritten within the month");
  // The next month's closes: a new row each, with the score as it now stands.
  await keep(sql, "day-quotes", { ...QUOTES, day: "2027-01-04", at: "2027-01-04T22:00:00Z" });
  await buildDividendsView(sql, NOW + 30 * 86_400_000, { listings });
  const later = await read();
  assert.deepEqual(later.map((m) => [m.month, m.symbol, m.score]), [["2026-12", "FUND", null], ["2026-12", "PAYR", null], ["2027-01", "FUND", null], ["2027-01", "PAYR", 83]]);
  assert.equal((later[3].parts as unknown[]).length, 5);
  assert.deepEqual(later[3].flags, []);
});

test("tabs17: a summary worked by an older rule is worked again once from the stored read, with no SEC copy and no request", async () => {
  const sql = await migratedDb();
  await keep(sql, "day-quotes", QUOTES);
  const web = stub({ PAYR: { body: chart(50, 0.5) } });
  await collectDividends(sql, { fetch: web.fetch, now: NOW, listings, perPass: 1 });
  assert.equal(await resummarise(sql), 0, "a summary worked by today's rule is left alone");
  // As stored before tabs17: no rule in the summary.
  await sql`update dividend_profiles set summary = summary - 'rule'`;
  assert.equal(await resummarise(sql), 1);
  const [row] = await sql<{ rule: number }>`select (summary->>'rule')::int as rule from dividend_profiles where symbol = 'PAYR'`;
  assert.equal(row.rule, SUMMARY_RULE);
  assert.equal(await resummarise(sql), 0, "worked once");
  assert.equal(web.calls.length, 1, "no request for it");
});
