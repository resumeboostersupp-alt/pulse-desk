// sig16 (buy signals round 16 of 40, 2026-12-26; focus G2 and G4; register 2026-12-26-sig16-corpus-sic-source): the
// filing-list backfill keeps each list's SIC code from the reply it already makes, asks the $9.50-$12.50 band's companies
// first, and past its 400 MB cap asks only the band's companies without a kept code (no filing stored, same count a run);
// the blank-check corpus reads that code when the Form 4 reader kept none.
//   node --experimental-strip-types --test src/lib/sig16/sig16.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const { sicOfList, backfillQueue, runSecBackfill, BACKFILL_KEY, BACKFILL_PER_RUN } = await import("../history/sec-filings.server.ts");
const { setSwitch } = await import("../history/switches.ts");

type Sql = Awaited<ReturnType<typeof migratedDb>>;
const LATER = () => Date.now() + 60_000;
// The clock is injected (never a fixed calendar day that could pass): every "now" below is relative to the run's clock.
const NOW = Date.now();
const DAY = "2026-12-24";

const list = (cik: string, sic: unknown, text = "Blank Checks") => ({ sic, sicDescription: text, filings: { recent: { accessionNumber: [`${cik.padStart(10, "0")}-24-000001`], filingDate: ["2024-11-05"], reportDate: [""], acceptanceDateTime: ["2024-11-05T07:00:00.000Z"], form: ["8-K"], items: ["2.02"], primaryDocument: ["a.htm"] } } });

async function screenerRow(sql: Sql, v: { symbol: string; name: string; close: number; ret20?: number; kind?: string }) {
  const cols = (await sql.query(`select column_name as c, data_type as t from information_schema.columns where table_name = 'screener_rows' and is_nullable = 'NO' and column_default is null`)) as unknown as Array<{ c: string; t: string }>;
  const want = new Map<string, unknown>([["symbol", v.symbol], ["name", v.name], ["close", v.close], ["kind", v.kind ?? "stock"], ["day", DAY], ["ret20", v.ret20 ?? 0.001], ["verdict", 1]]);
  const all = [...new Set([...cols.map((x) => x.c), ...want.keys()])];
  const val = (c: string) => (want.has(c) ? want.get(c) : /bool/.test(cols.find((x) => x.c === c)?.t ?? "") ? false : /char|text/.test(cols.find((x) => x.c === c)?.t ?? "") ? "" : 0);
  await sql.query(`insert into screener_rows (${all.join(", ")}) values (${all.map((_, i) => `$${i + 1}`).join(", ")})`, all.map(val));
}
async function company(sql: Sql, symbol: string, cik: string) {
  await sql.query(`insert into securities (security_id, kind, name, exchange, cik, first_seen, last_seen) values ($1, 's', $2, 'Q', $3, '2026-01-01', '2026-12-24')`, [`US-${symbol}`, symbol, cik]);
  await sql.query(`insert into security_ids (security_id, scheme, value, valid_from) values ($1, 'yahoo', $2, '2019-01-01')`, [`US-${symbol}`, symbol]);
}
const state = async (sql: Sql) => {
  const rows = (await sql.query(`select value from kv where key = $1`, [BACKFILL_KEY])) as unknown as Array<{ value: unknown }>;
  const v = rows[0]?.value;
  return (typeof v === "string" ? JSON.parse(v) : v) as { read?: Record<string, number>; sic?: Record<string, [string | null, string | null]> };
};

test("sicOfList reads the list's own SIC code and words; no code keeps no words", () => {
  assert.deepEqual(sicOfList(list("1", "6770")), ["6770", "Blank Checks"]);
  assert.deepEqual(sicOfList(list("1", 2834, "Pharmaceutical Preparations")), ["2834", "Pharmaceutical Preparations"]);
  assert.deepEqual(sicOfList(list("1", "")), [null, null]);
  assert.deepEqual(sicOfList(list("1", "67x0")), [null, null]);
  assert.deepEqual(sicOfList(null), [null, null]);
});

test("backfillQueue: the band's companies without a kept code first (even if read lately); past the cap only those", () => {
  const ciks = ["10", "20", "30", "40", "50"];
  const band = new Set(["40", "20"]);
  const st = { read: { "10": NOW - 1000, "20": NOW - 1000, "30": NOW - 40 * 86_400_000 }, sic: { "40": ["6770", "Blank Checks"] as [string, string] } };
  // 20: band, read an hour ago but no code kept -> first; 40: band, code kept, never read -> due, also first.
  assert.deepEqual(backfillQueue(ciks, band, st, NOW, false), ["20", "40", "30", "50"]);
  assert.deepEqual(backfillQueue(ciks, band, st, NOW, true), ["20"], "past the cap: only the band's companies without a kept code");
  assert.deepEqual(backfillQueue(ciks, new Set(), st, NOW, false), ["30", "40", "50"], "with no band the order is the CIK order it was");
});

test("the backfill keeps the SIC code from the same reply, band first; past the cap it asks the band only, for the code alone", async () => {
  const sql = await migratedDb();
  await setSwitch(sql, "sec-filings", true);
  // Two band companies (a blank check and an operating one), one outside the band, one band row with no CIK.
  await company(sql, "SBXE", "1900001");
  await company(sql, "EVC", "1109116");
  await company(sql, "AAPL", "320193");
  await screenerRow(sql, { symbol: "SBXE", name: "SilverBox Corp V", close: 10.31 });
  await screenerRow(sql, { symbol: "EVC", name: "Entravision Communications Corporation", close: 10.2, ret20: 0.07 });
  await screenerRow(sql, { symbol: "AAPL", name: "Apple Inc.", close: 250 });
  await screenerRow(sql, { symbol: "NOCIK", name: "No Cik Corp", close: 10 });
  const sics: Record<string, string> = { "0001900001": "6770", "0001109116": "4833", "0000320193": "3571" };
  const asked: string[] = [];
  const reply = async (cik: string) => (asked.push(cik), list(cik, sics[cik], sics[cik] === "6770" ? "Blank Checks" : "Other"));

  // Past the cap (a 1-byte cap): only the band's two companies are asked, nothing is stored in sec_filings.
  const full = await runSecBackfill(sql, LATER(), { contact: true, now: NOW, pace: async () => {}, submissions: reply, cap: 1 });
  assert.deepEqual(asked, ["0001109116", "0001900001"], "the band only, in CIK order; Apple waits for the cap");
  assert.match(full, /past 0\.0+\d* MB|past [\d.e-]+ MB/);
  assert.match(full, /2 band companies asked for their SIC code only \(no filing stored\), 2 codes kept, 0 lists not read, 0 of 2 \$9\.50-\$12\.50 companies without a kept SIC code left/);
  const [{ n }] = (await sql.query(`select count(*)::int as n from sec_filings`)) as unknown as Array<{ n: number }>;
  assert.equal(n, 0, "no filing is stored past the cap");
  let st = await state(sql);
  assert.deepEqual(st.sic, { "1109116": ["4833", "Other"], "1900001": ["6770", "Blank Checks"] });
  assert.deepEqual(st.read, {}, "the companies stay due for their filings once the cap is raised");
  // Covered: the next run past the cap asks nothing.
  asked.length = 0;
  assert.match(await runSecBackfill(sql, LATER(), { contact: true, now: NOW + 1000, pace: async () => {}, submissions: reply, cap: 1 }), /the band's SIC codes are kept \(2 companies\)/);
  assert.deepEqual(asked, []);

  // Under the cap: filings stored, codes kept, the band's due companies first, the per-run count unchanged.
  const note = await runSecBackfill(sql, LATER(), { contact: true, now: NOW + 2000, pace: async () => {}, submissions: reply });
  assert.deepEqual(asked, ["0001109116", "0001900001", "0000320193"], "band first, then the rest in CIK order");
  assert.match(note, /^sec filings: 3 companies asked, 3 filings added, 3 SIC codes kept, 0 lists not read, 0 left \(0 of 2 \$9\.50-\$12\.50 companies without a kept SIC code left\)$/);
  st = await state(sql);
  assert.deepEqual(Object.keys(st.read ?? {}).sort(), ["1109116", "1900001", "320193"]);
  assert.equal(st.sic?.["320193"]?.[0], "3571");
  assert.equal(BACKFILL_PER_RUN, 30, "the per-run count is unchanged");

  // The corpus reads the backfill's code when the Form 4 reader kept none; the Form 4 copy decides when both hold one.
  await sql.query(`insert into kv (key, value, at) values ('sec-form4:EVC', $1::jsonb, now())`, [JSON.stringify({ at: NOW, ok: true, cik: "1109116", sic: "4841", sicText: "Cable" })]);
  const { runSig12 } = await import("../sig12/checks.server.ts");
  const r = (await runSig12(sql, new URLSearchParams("step=corpus"))) as Record<string, unknown> & { rows: unknown[][]; columns: string[]; sicStores: Record<string, unknown>; labelled: { all: number; bySource: Record<string, number>; blank: number }; reads: Record<string, number> };
  const by = Object.fromEntries(r.rows.map((x) => [x[0], Object.fromEntries(r.columns.map((c, i) => [c, x[i]]))]));
  assert.deepEqual([by.SBXE.sic, by.SBXE.label, by.SBXE.source, by.SBXE.sicFrom], ["6770", "blank", "sic", "backfill"]);
  assert.deepEqual([by.EVC.sic, by.EVC.label, by.EVC.sicFrom], ["4841", "operating", "form4"]);
  assert.deepEqual([by.NOCIK.sic, by.NOCIK.label, by.NOCIK.sicFrom], [null, null, null]);
  assert.deepEqual(r.sicStores, { cikKnown: 2, noCik: 1, backfillKept: 2, fromForm4: 1, fromBackfill: 1, disagree: ["EVC"], sic6770: 1 });
  assert.deepEqual(r.reads, { sicKept: 1, sic6770: 0, figuresKept: 0, inDirectory: r.reads.inDirectory }, "sig15's reads stay the Form 4 reader's");
  assert.deepEqual([r.labelled.all, r.labelled.bySource.sic, r.labelled.blank], [2, 2, 1]);
});

test("past the cap a band company the SEC does not answer is kept as no code, so it is not asked every run", async () => {
  const sql = await migratedDb();
  await setSwitch(sql, "sec-filings", true);
  await company(sql, "GONE", "1999999");
  await screenerRow(sql, { symbol: "GONE", name: "Gone Acquisition Corp", close: 10.05 });
  let n = 0;
  const note = await runSecBackfill(sql, LATER(), { contact: true, now: NOW, pace: async () => {}, submissions: async () => (n++, null), cap: 1 });
  assert.match(note, /1 band companies asked for their SIC code only \(no filing stored\), 0 codes kept, 1 lists not read/);
  assert.match(await runSecBackfill(sql, LATER(), { contact: true, now: NOW + 1000, pace: async () => {}, submissions: async () => (n++, null), cap: 1 }), /SIC codes are kept/);
  assert.equal(n, 1);
});
