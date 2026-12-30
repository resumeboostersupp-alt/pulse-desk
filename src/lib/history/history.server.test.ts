// Stage C stores end to end against an in-memory Postgres (PGlite) with every migration. No request: the SEC readers
// get fakes.
import { closeAfter } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const { keepFilings, keepInsider, runSecBackfill } = await import("./sec-filings.server.ts");
const { runFtd } = await import("./ftd.server.ts");
const { runHistoryKeep, runFilingReactions } = await import("./keep.server.ts");
const { runJ1, runJ5, storedStudy } = await import("./studies.server.ts");
const { makeZip } = await import("../revgrowth-zip.server.ts");
const { setSwitch, switchLines, switchOn } = await import("./switches.ts");

async function memoryDb(): Promise<{ sql: Sql; skipped: string[] }> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../../migrations/", import.meta.url);
  const skipped: string[] = [];
  for (const f of readdirSync(root).filter((n) => n.endsWith(".sql")).sort()) {
    try {
      await pg.exec(readFileSync(new URL(f, root), "utf8"));
    } catch {
      skipped.push(f);
    }
  }
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return { sql, skipped };
}
const { sql, skipped } = await memoryDb();
const kv = (key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
const LATER = () => Date.now() + 60_000;
const NOW = Date.parse("2026-12-13T12:00:00Z");

const list = (acc: string, filed: string, accepted: string, form = "8-K", items = "2.02") => ({ filings: { recent: { accessionNumber: [acc], filingDate: [filed], reportDate: [""], acceptanceDateTime: [accepted], form: [form], items: [items], primaryDocument: ["a.htm"] } } });

test("migration 0089 applies", () => {
  assert.ok(!skipped.includes("0089_history_stores.sql"), `skipped: ${skipped.join(", ")}`);
});

test("both SEC steps are OFF by default: no request, and the view says it is the owner's decision", async () => {
  const never = async () => assert.fail("asked the SEC while switched off");
  assert.match(await runSecBackfill(sql, LATER(), { contact: true, now: NOW, pace: async () => {}, submissions: never }), /built, off: owner decision/);
  assert.match(await runFtd(sql, LATER(), { contact: true, now: NOW, download: never }), /built, off: owner decision/);
  const lines = await switchLines(sql);
  assert.ok(lines.length >= 2 && lines.every((l) => !l.on), "every switch is off by default (smalldeals added two)");
  assert.ok(lines.every((l) => l.words.startsWith("built, off: owner decision")));
  // Only an explicit { on: true } switches a step on.
  assert.deepEqual([switchOn(null), switchOn({ on: "true" }), switchOn("not json"), switchOn({ on: true })], [false, false, false, true]);
  await setSwitch(sql, "ftd", false);
  assert.match(await runFtd(sql, LATER(), { contact: true, now: NOW, download: never }), /built, off/);
});

test("filings and Form 4 rows are kept once each", async () => {
  assert.equal(await keepFilings(sql, "42", list("0000000042-24-000001", "2024-10-31", "2024-10-31T20:30:00.000Z")), 1);
  assert.equal(await keepFilings(sql, "42", list("0000000042-24-000001", "2024-10-31", "2024-10-31T20:30:00.000Z")), 0);
  const doc = { owners: [{ name: "A", isDirector: true, isOfficer: false, isTenPercentOwner: false, officerTitle: null }], plan: null, periodOfReport: null, transactions: [{ date: "2024-10-29", code: "P", security: "C", shares: 1, price: 2, acquired: true, ownedAfter: 3, direct: true }] };
  assert.equal(await keepInsider(sql, "ABC", "42", [{ accession: "F-1", filed: "2024-10-30", reportDate: null, doc: "a.xml", styled: null }], { "F-1": doc as never }), 1);
  assert.equal(await keepInsider(sql, "ABC", "42", [], { "F-1": doc as never }), 0);
});

test("the SEC backfill: nothing without a contact header; asks only for companies not read; a refusal pauses every SEC reader", async () => {
  await sql`insert into securities (security_id, kind, name, exchange, cik, first_seen, last_seen) values ('US-ABC', 's', 'ABC', 'Q', '42', '2026-01-01', '2026-12-12'), ('US-XYZ', 's', 'XYZ', 'Q', '43', '2026-01-01', '2026-12-12')`;
  await sql`insert into security_ids (security_id, scheme, value, valid_from) values ('US-ABC', 'yahoo', 'ABC', '2019-01-01'), ('US-XYZ', 'yahoo', 'XYZ', '2019-01-01')`;
  await setSwitch(sql, "sec-filings", true);
  assert.match(await runSecBackfill(sql, LATER(), { contact: false }), /not asked/);
  const asked: string[] = [];
  const note = await runSecBackfill(sql, LATER(), { contact: true, now: NOW, pace: async () => {}, submissions: async (cik) => (asked.push(cik), list(`${cik}-24-000002`, "2024-11-05", "2024-11-05T07:00:00.000Z")) });
  assert.deepEqual(asked, ["0000000042", "0000000043"]);
  assert.match(note, /2 companies asked, 2 filings added/);
  assert.match(await runSecBackfill(sql, LATER(), { contact: true, now: NOW + 1000, submissions: async () => assert.fail("asked again") }), /all 2 companies read/);
  const { SecRefused } = await import("../outside/sec-facts.ts");
  assert.match(await runSecBackfill(sql, LATER(), { contact: true, now: NOW + 40 * 86_400_000, pace: async () => {}, submissions: async () => { throw new SecRefused(429); } }), /refused \(429\)/);
  assert.match(await runSecBackfill(sql, LATER(), { contact: true, now: NOW + 40 * 86_400_000 + 1000 }), /paused/);
  await sql`delete from kv where key = 'sec-refusal'`;
});

test("fails to deliver: one file a run, the scan's stocks only, a missing file asked again later", async () => {
  const text = "SETTLEMENT DATE|CUSIP|SYMBOL|QUANTITY (FAILS)|DESCRIPTION|PRICE\n20261102|1|ABC|100|ABC INC|5\n20261102|2|NOPE|9|X|1\n";
  const zip = new Uint8Array(await makeZip([{ name: "cnsfails202611b.txt", text }]));
  const urls: string[] = [];
  await setSwitch(sql, "ftd", true);
  const note = await runFtd(sql, LATER(), { contact: true, now: NOW, download: async (u) => (urls.push(u), { status: 200, bytes: zip }) });
  assert.deepEqual(urls, ["https://www.sec.gov/files/data/fails-deliver-data/cnsfails202611b.zip"]);
  assert.match(note, /cnsfails202611b stored, 1 rows/);
  assert.match(await runFtd(sql, LATER(), { contact: true, now: NOW, download: async () => ({ status: 404, bytes: null }) }), /cnsfails202611a not read \(404\)/);
  const third = await runFtd(sql, LATER(), { contact: true, now: NOW + 1000, download: async (u) => (urls.push(u), { status: 404, bytes: null }) });
  assert.match(third, /cnsfails202610b/, "the missing file waits; the next one is asked");
  const [r] = await sql<{ n: number }>`select count(*)::int as n from fails_to_deliver where symbol = 'ABC'`;
  assert.equal(r.n, 1);
});

test("history keep: halts and short-interest reports outlive their stores", async () => {
  await sql`insert into estimates (kind, subject, slot, made_at, due_at, detail) values ('halt', 'ABC', '2026-12-10T10:00:00', '2026-12-10T15:00:00Z', '2027-02-08T00:00:00Z', ${JSON.stringify({ code: "LUDP", market: "NASDAQ", name: "ABC Inc", firstSeen: "2026-12-10T15:00:00Z", resumption: { date: "2026-12-10", quoteTime: "10:05:00", tradeTime: "10:10:00", at: null } })}::jsonb)`.catch((e) => assert.fail(String(e)));
  await kv("short-interest:2026-11-28", { ABC: [1000, 900, 50, 20, 1764000000, ""], XYZ: [5, 5, 1, 5, 1764000000, ""] });
  const note = await runHistoryKeep(sql);
  assert.match(note, /halts 1 new or updated; short interest 2 rows from 1 reports/);
  assert.match(await runHistoryKeep(sql), /halts 0 new or updated; short interest 0 rows from 0 reports/);
  // screener4: the other listings' rows of the same report copy too, and the site key's later rows still copy after them.
  await kv("short-interest-wide:2026-11-28", { WID: [7, 7, 1, 7, 1764000000, ""] });
  assert.match(await runHistoryKeep(sql), /short interest 1 rows from 1 reports/);
  await sql`update kv set value = value || ${JSON.stringify({ LATE: [3, 3, 1, 3, 1764000000, ""] })}::jsonb where key = 'short-interest:2026-11-28'`;
  assert.match(await runHistoryKeep(sql), /short interest 1 rows from 1 reports/);
  await sql`delete from estimates where kind = 'halt'`;
  const [h] = await sql<{ resume_trade: string; code: string }>`select resume_trade, code from halts where symbol = 'ABC'`;
  assert.deepEqual([h.code, h.resume_trade], ["LUDP", "2026-12-10T10:10:00"]);
  await sql`insert into insider_trades (accession, seq, symbol, trade_day, code, shares) values ('F-2', 0, 'ABC', '2026-12-01', 'P', 10)`;
  const j = await sql<{ settle_date: unknown; short_shares: number }>`select settle_date, short_shares from insider_short_join where symbol = 'ABC' order by trade_day desc`;
  assert.equal(j[0].short_shares, 1000, "the J2 view pairs the buy with the report settled before it");
});

test("J1 join and its run: a results filing placed on its reaction session; J5 runs on stored halts", async () => {
  const days = ["2024-10-29", "2024-10-30", "2024-10-31", "2024-11-01", "2024-11-04", "2024-11-05"];
  for (const [i, d] of days.entries()) await sql`insert into closes_daily (symbol, day, close, source) values ('ABC', ${d}::date, ${100 + (d === "2024-11-01" ? 10 : i)}, 't'), ('SPY', ${d}::date, ${500 + i}, 't')`;
  // Accepted 16:30 New York on 31 October: the reaction session is 1 November.
  const note = await runFilingReactions(sql, LATER());
  assert.match(note, /1 results filings joined/);
  const [r] = await sql<{ session: unknown; ret: number; symbol: string }>`select session, ret, symbol from filing_reactions where accession = '0000000042-24-000001'`;
  assert.equal(String(r.session instanceof Date ? r.session.toISOString().slice(0, 10) : r.session), "2024-11-01");
  assert.ok(Math.abs(r.ret - (110 / 102 - 1)) < 1e-12);
  // earn3: a row on the right clock is not J1's; its rows on the clock it was registered with are.
  const n = async () => ((await runJ1(sql)) as { A1?: { n: number } }).A1?.n ?? 0;
  assert.equal(await n(), 0);
  await sql`update filing_reactions set clock = 1`;
  assert.equal(await n(), 1);
  const j1 = (await runJ1(sql)) as { A1: { n: number; passes: boolean | null } };
  assert.equal(j1.A1.passes, null, "one filing: not judged");
  // earn4: the kept answer is read without a run; once it holds a verdict, a second call gives it back as it is.
  const kept = await storedStudy(sql, "j1");
  assert.equal((kept.stored as unknown as { A1: { n: number } }).A1.n, 1);
  assert.equal((await storedStudy(sql, "j5")).stored, null, "never run: null");
  await sql`update kv set value = jsonb_set(value, '{A1,passes}', 'false') where key = 'datafound-study:j1'`;
  const frozen = (await storedStudy(sql, "j1")).stored;
  assert.deepEqual(await runJ1(sql), { ...frozen, already: true });
  assert.deepEqual((await storedStudy(sql, "j1")).stored, frozen);
  const j5 = (await runJ5(sql)) as { groups: Array<{ group: string; n: number }> };
  assert.equal(j5.groups[0].n, 1);
});
