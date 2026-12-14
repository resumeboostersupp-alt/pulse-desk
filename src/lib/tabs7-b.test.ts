// tabs7-b: dataaudit9's O3, O4 and O5 (research/dataaudit9-findings.md), each failing first on integrator 6ebff7fd.
//
//   node --experimental-strip-types --test src/lib/tabs7-b.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, DB_STUB, migratedDb } from "./test-pglite.ts";
import { monthAdd, type ListingInfo } from "./dividends.ts";

aliasImports({ "@/lib/db": DB_STUB });

// ---------------------------------------------------------------- O3: a split after the read
// A payer read at $50 paying $0.50 a quarter ($2 a year: 4.0%), then split 2-for-1: the stored close is $25 while the
// stored payments are still per pre-split share, so ttm / close read 8.0% (dataaudit9: 4.0% shown, 2.0% true). The
// read's own last close is kept with the read; when the day's close is off it by a split-like ratio the row's yields are
// blanked (said in words), no forward mark is written from it, and the listing is read again first.
const t = (iso: string) => Date.parse(iso) / 1000;
function chart(price: number, amount: number) {
  const timestamp: number[] = [];
  const close: number[] = [];
  for (let m = "2014-10"; m <= "2026-12"; m = monthAdd(m, 1)) { timestamp.push(t(`${m}-01T05:00:00Z`)); close.push(price); }
  const dividends: Record<string, { amount: number; date: number }> = {};
  for (let y = 2015; y <= 2026; y++) for (const mo of ["02", "05", "08", "11"]) dividends[`${y}${mo}`] = { amount, date: t(`${y}-${mo}-10T14:30:00Z`) };
  return { chart: { result: [{ meta: { currency: "USD", instrumentType: "EQUITY" }, timestamp, indicators: { quote: [{ close }] }, events: { dividends } }] } };
}

test("O3 dividends: the split-like ratio between the read's close and today's close", async () => {
  const { basisBroken } = await import("./dividends.ts");
  assert.equal(basisBroken(50, 25), true, "2-for-1");
  assert.equal(basisBroken(10, 50), true, "1-for-5 reverse");
  assert.equal(basisBroken(50, 34), true, "3-for-2");
  assert.equal(basisBroken(50, 48), false);
  assert.equal(basisBroken(50, 40), false, "a 20% fall is a price move");
  assert.equal(basisBroken(null, 25), false, "no read close on file: not judged");
});

test("O3 dividends: after a split the row's yields are blanked, no mark is written from it, and it is read again first", async () => {
  const { buildDividendsView, collectDividends } = await import("./dividends.server.ts");
  const sql = await migratedDb();
  const keep = (key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = now()`;
  const NOW = Date.parse("2026-12-01T02:00:00Z");
  const LISTINGS = new Map<string, ListingInfo>([["PAYR", { name: "Payer Corp", sector: "Utilities", kind: "Stock" }], ["KEEP", { name: "Keeper Corp", sector: "Utilities", kind: "Stock" }]]);
  const listings = async () => LISTINGS;
  await keep("day-quotes", { day: "2026-11-30", rows: { PAYR: [50, 50, 4e6], KEEP: [50, 50, 3e6] } });
  const calls: string[] = [];
  const fetch = async (url: string) => {
    calls.push(decodeURIComponent(/chart\/([^?]+)/.exec(url)![1]));
    return new Response(JSON.stringify(chart(50, 0.5)), { status: 200, headers: { "content-type": "application/json" } });
  };
  await collectDividends(sql, { fetch, now: NOW, listings, perPass: 5 });
  // 2-for-1 on 12-08: PAYR closes at $25 on 12-11; KEEP drifts to $48.
  await keep("day-quotes", { day: "2026-12-11", rows: { PAYR: [25, 25.2, 4e6], KEEP: [48, 48, 3e6] } });
  await sql`delete from dividend_marks`;
  const view = (await buildDividendsView(sql, Date.parse("2026-12-12T02:00:00Z"), { listings }))!;
  const payr = view.rows.find((r) => r.s === "PAYR")!;
  const kept = view.rows.find((r) => r.s === "KEEP")!;
  assert.equal(payr.yT, null, "not 8.0%");
  assert.equal(payr.yF, null);
  assert.deepEqual(payr.basisBreak, { readClose: 50, readDay: "2026-12-01" });
  assert.ok(Math.abs(kept.yT! - 2 / 48) < 1e-12, "a price move keeps its yield");
  assert.equal(kept.basisBreak ?? null, null);
  const marks = await sql<{ symbol: string }>`select symbol from dividend_marks order by symbol`;
  assert.deepEqual(marks.map((m) => m.symbol), ["KEEP"], "no forward mark from a row on a broken basis");
  // Read again first, though a payer is otherwise not due for days.
  calls.length = 0;
  await collectDividends(sql, { fetch, now: Date.parse("2026-12-12T03:00:00Z"), listings, perPass: 5 });
  assert.deepEqual(calls, ["PAYR"]);
});

// ---------------------------------------------------------------- O4: the order-flow forward record, judged once
// Registered (2026-12-07-crypto-orderflow-forward): "Judged once, on 2027-03-07 (90 days)". writeTally recomputed every
// hour on every row, and verdictOf only asks today >= JUDGE_DAY, so the verdict would move with each new hour after the
// judge day (and KEEP_DAYS later deletes the early rows). Now: the hours before 2027-03-07 00:00 UTC are judged once,
// when every one of them is graded or given up (or 4 days after the judge day at the latest), the verdict is stored,
// and later runs do not recompute it. Before that, "filling in". No entry, verdict rule or bar changes.
test("O4 crypto order flow: judged once on the hours before the judge day, then never recomputed", async () => {
  const { gradeCoinFlow } = await import("./coin-desk.server.ts");
  const { RECORD_KIND } = await import("./coin-flow-forward.ts");
  const sql = await migratedDb();
  const put = async (coin: string, hourEnd: string, flow: number, r: number) => {
    const detail = { v: "orderflow-v1", coin, hourEnd, writtenAt: hourEnd, flow, pFlow: 0.5 + 0.1 * flow, pMom: 0.5 };
    await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at, outcome) values (${RECORD_KIND}, ${coin}, ${hourEnd}, ${hourEnd}::timestamptz, 100, ${JSON.stringify(detail)}::jsonb, now(), ${JSON.stringify({ r4: r, r24: r })}::jsonb)`;
  };
  const tally = async () => (await sql<{ value: { at: string; judgedAt?: string; verdicts: string[]; tallies: Array<{ rows: number }> } }>`select value from kv where key = 'coin-flow-forward-tally'`)[0]?.value;
  await put("BTC", "2027-03-05T10:00:00.000Z", 0.5, 0.01);
  await put("BTC", "2027-03-06T10:00:00.000Z", 0.5, 0.01);
  await put("BTC", "2027-03-07T00:00:00.000Z", -0.5, 0.01);
  await gradeCoinFlow(sql, { now: Date.parse("2027-03-06T12:00:00Z") });
  let t = await tally();
  assert.deepEqual(t.verdicts, ["filling in", "filling in"]);
  assert.equal(t.judgedAt ?? null, null);
  await gradeCoinFlow(sql, { now: Date.parse("2027-03-07T12:00:00Z") });
  t = await tally();
  assert.ok(t.judgedAt, "judged once every hour before the judge day is graded");
  assert.deepEqual(t.tallies.map((x) => x.rows), [2, 2], "only the hours before 2027-03-07 00:00 UTC count");
  assert.ok(t.verdicts.every((v) => v !== "filling in"));
  const first = JSON.stringify(t);
  await put("ETH", "2027-03-06T11:00:00.000Z", 0.5, -0.01);
  await gradeCoinFlow(sql, { now: Date.parse("2027-03-09T12:00:00Z") });
  assert.equal(JSON.stringify(await tally()), first, "never recomputed");
});

// ---------------------------------------------------------------- O5: explosive-v2 judged on its first 26 graded weeks
// Registered (2026-12-07-explosive-v2-forward): "Judged at 26 graded weeks or on 2028-01-31". v2ForwardTally judged on
// every graded week on every read, so weeks 27 onward kept moving the verdict (exploder-forward.ts already cuts to 26).
test("O5 explosive v2: judged on the first 26 graded weeks; later weeks do not move it", async () => {
  const { v2ForwardTally, JUDGE_WEEKS } = await import("./explosive-v2-forward.ts");
  const day = (i: number) => new Date(Date.parse("2026-12-11T00:00:00Z") + i * 7 * 86400_000).toISOString().slice(0, 10);
  const top20 = { v2: null, v1: null, base: null };
  // 26 weeks where v2 beats v1 by 0.010 +/- 0.002 and the base by 0.02; then 6 weeks where v2 loses by 0.2.
  const scores = Array.from({ length: 32 }, (_, i) => (i < JUDGE_WEEKS
    ? { day: day(i), n: 50, v2: 0.20, v1: 0.21 + (i % 2 ? 0.002 : -0.002), base: 0.22, top20 }
    : { day: day(i), n: 50, v2: 0.40, v1: 0.20, base: 0.22, top20 }));
  const weeks = scores.map((s) => ({ same: false, day: s.day })) as never[];
  const at26 = v2ForwardTally(weeks.slice(0, 26), scores.slice(0, 26), "2027-07-01");
  const later = v2ForwardTally(weeks, scores, "2027-09-01");
  assert.equal(at26.status, "HOLDS FORWARD");
  assert.equal(later.status, at26.status);
  assert.deepEqual(later.gainV1, at26.gainV1);
  assert.deepEqual(later.halves, at26.halves);
  assert.equal(later.weeksGraded, 32, "the count of graded weeks is still reported");
});
