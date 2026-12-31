// earn11: signs of trouble on a made-up store: off until both switches are on, facts with their papers, the wrong company never named,
// and the stricter labels. No request leaves here.
import { migratedDb } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Sql } from "../db.ts";
import { filingFlags } from "../filings/view.server.ts";
import { setSwitch } from "../history/switches.ts";
import { META_KEY, NUMBERS_KEY } from "./numbers.server.ts";
import { buildSigns, readSign, readSignsMeta, readStockSigns, sentenceLot, signsHeld, signsStatus } from "./signs.server.ts";

const NOW = Date.parse("2026-12-31T12:00:00Z"), acc = (n: number) => `0000000001-26-${String(n).padStart(6, "0")}`;
const queue = (sql: Sql, n: number, cik: string, form: string, filed: string, period: string | null = null) => sql`insert into filing_queue (accession, cik, form, kind, filed, report_date, pass) values (${acc(n)}, ${cik}, ${form}, 'event', ${filed}::date, ${period}::date, 1)`;
const listed = (sql: Sql, n: number, cik: string, form: string, filed: string, items = "", period: string | null = null) => sql`insert into sec_filings (accession, cik, form, filed, items, report_date) values (${acc(n)}, ${cik}, ${form}, ${filed}::date, ${items}, ${period}::date)`;
async function store() {
  const sql = await migratedDb();
  await sql`insert into filing_companies (cik, symbol) values ('7', 'AAPL'), ('8', 'MSFT'), ('9', 'NVDA'), ('10', 'NVDA'), ('11', 'ZZZZNOTLISTED')`;
  await queue(sql, 1, "7", "NT 10-Q", "2026-05-11", "2026-03-31"); await listed(sql, 2, "7", "10-Q", "2026-05-14", "", "2026-03-31"); await queue(sql, 2, "7", "10-Q", "2026-05-14", "2026-03-31"); await listed(sql, 3, "7", "S-3", "2026-06-01");
  await listed(sql, 4, "8", "8-K", "2026-08-03", "4.02,9.01"); await listed(sql, 5, "8", "8-K", "2026-09-03", "3.01");
  await queue(sql, 6, "9", "NT 10-K", "2026-04-01", "2025-12-31"); await queue(sql, 7, "11", "NT 10-K", "2026-04-01", "2025-12-31");
  return sql;
}
const numbers = async (sql: Sql) => {
  await setSwitch(sql, "number-trends", true);
  const mark = (end: string, x: number, day: string) => ({ end, x, day, url: "https://example.test/r" }), good = { kind: "gross-better", from: mark("2025-09-30", 0.4, "2025-11-04"), to: mark("2026-09-30", 0.44, "2026-11-04") };
  for (const [k, v] of [[META_KEY, { v: 1, asOf: "2026-12-31", builtAt: "2026-12-31T00:00:00Z", companies: 1, read: 1, byKind: {} }], [NUMBERS_KEY, { AAPL: { name: "x", end: "2026-09-30", filed: "2026-11-04", unread: [], lines: [good] } }]] as const) await sql`insert into kv (key, value, at) values (${k}, ${JSON.stringify(v)}::jsonb, now())`;
};
test("off by default; it waits for the good trends; then each sign with its paper and what came afterwards", async () => {
  const sql = await store(); assert.match((await buildSigns(sql, { now: NOW })).note, /off/); await setSwitch(sql, "company-signs", true);
  assert.match((await buildSigns(sql, { now: NOW })).note, /wait for/); assert.equal(await readSignsMeta(sql), null); await numbers(sql);
  const dry = await buildSigns(sql, { now: NOW, dry: true }); assert.equal(dry.written, false); assert.equal(await readSignsMeta(sql), null);
  const b = await buildSigns(sql, { now: NOW }); assert.equal(b.written, true); assert.deepEqual(b.bySign, { withdrawn: 1, late: 1, "cash-low": 0 }); assert.equal(b.companies, 2, "a symbol two companies share, and one not on our lists, name nobody");
  const a = (await readStockSigns(sql, "aapl"))!.stock; assert.equal(a.signs[0]!.kind, "late"); assert.ok(a.signs[0]!.kind === "late" && a.signs[0]!.after?.day === "2026-05-14" && /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/7\//.test(a.signs[0]!.paper.url ?? "")); assert.deepEqual(a.good.map((l) => l.kind), ["gross-better"]); assert.deepEqual(a.ordinary.map((o) => o.kind), ["shelf"]);
  const m = (await readStockSigns(sql, "MSFT"))!.stock; assert.equal(m.unread, null); assert.deepEqual(m.ordinary, []); assert.deepEqual((await readSign(sql, "withdrawn")).map((r) => r.s), ["MSFT"]); assert.equal(await readStockSigns(sql, "NVDA"), null);
  await setSwitch(sql, "number-trends", false); assert.equal(await readStockSigns(sql, "AAPL"), null, "never the bad without the good"); await setSwitch(sql, "number-trends", true); await setSwitch(sql, "company-signs", false); assert.equal(await readStockSigns(sql, "AAPL"), null);
});
test("what is held: counts by company, nothing written; the lot for the readers leaves 2023 and 2024 out", async () => {
  const sql = await store(), h = await signsHeld(sql, NOW); assert.equal(h.companies["late notice"], 1); assert.equal(h.companies["exchange notice (3.01)"], 1); assert.deepEqual(h.onThePage, { one: 2, two: 0, threeOrMore: 0 }); assert.equal(h.allKinds.two, 2);
  await sql`insert into filing_events (accession, arm, cik, quote) values (${acc(1)}, 'GC_NEW', '7', 'one')`; await queue(sql, 20, "8", "10-K", "2024-03-01"); await sql`insert into filing_events (accession, arm, cik, quote) values (${acc(20)}, 'GC_NEW', '8', 'closed')`;
  assert.deepEqual((await sentenceLot(sql, "doubt")).rows.map((r) => r.text), ["one"]); assert.deepEqual((await sentenceLot(sql, "weak")).rows, []); assert.equal((await signsStatus(sql, NOW)).on, false);
});
test("the labels on lists: unchanged while the switch is off; on, only where the sentence states it", async () => {
  const sql = await migratedDb(), today = new Date().toISOString().slice(0, 10), said = [["AAPL", "7", "assessing the risk that a material weakness exists"], ["MSFT", "8", "We have identified a material weakness in our internal control over financial reporting."]] as const;
  for (const [i, [s, cik, quote]] of said.entries()) { await sql`insert into filing_companies (cik, symbol) values (${cik}, ${s})`; await queue(sql, 30 + i, cik, "10-K", today); await sql`insert into filing_events (accession, arm, cik, quote) values (${acc(30 + i)}, 'MW_NEW', ${cik}, ${quote})`; }
  await queue(sql, 40, "7", "NT 10-K", today); await sql`insert into filing_events (accession, arm, cik) values (${acc(40)}, 'LATE', '7')`;
  const arms = async () => Object.fromEntries(Object.entries(await filingFlags(sql, ["AAPL", "MSFT"])).map(([s, f]) => [s, f.map((x) => x.arm).sort()]));
  assert.deepEqual(await arms(), { AAPL: ["LATE", "MW_NEW"], MSFT: ["MW_NEW"] }); await setSwitch(sql, "filing-label-strict", true); assert.deepEqual(await arms(), { AAPL: ["LATE"], MSFT: ["MW_NEW"] });
});
