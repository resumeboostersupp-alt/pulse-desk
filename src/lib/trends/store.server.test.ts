// earn6: the store side of "Company documents", the reader of report words and J1 on the right clock, on a made-up store and a
// made-up SEC. No request leaves here.
import { migratedDb } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { secPausedAt } from "../company-fundamentals.server.ts";
import type { Sql } from "../db.ts";
import { dropLease, takeLease } from "../filings/reader.server.ts";
import { runJ1Right, storedJ1Right } from "../history/j1-right.server.ts";
import { nextSession } from "../nyse-calendar.ts";
import { setSwitch } from "../history/switches.ts";
import { SecRefused } from "../outside/sec-facts.ts";
import { addDays } from "./across.ts";
import { build, joined, keepFigures, mayKeep, part, readPage, readStock, status } from "./store.server.ts";
import { FIRST_RUN, PER_DAY, PER_RUN, STATE_KEY, dueRows, passagesPart, runWords, wordsStatus, type Deps } from "./words.server.ts";

process.env.SEC_CONTACT = "Test test@site.example";
const addSessions = (d: string, n: number): string => (n ? addSessions(nextSession(d), n - 1) : d);
const HALF = 1_800_000, iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const kv = (sql: Sql, key: string, v: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(v)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;

// ---------------------------------------------------------------- figures and the page
const END = (i: number) => new Date(Date.UTC(2021, 3 + 3 * i, 0)).toISOString().slice(0, 10), LAST = 21, NOW_P = Date.parse(addDays(END(LAST), 50));
const G = [...Array(12).fill(0.3), 0.3, 0.28, 0.25, 0.22, 0.18, 0.14, 0.12, 0.1, 0.13, 0.17] as number[], SALES: number[] = [];
G.forEach((g, i) => SALES.push(i < 4 ? 1e8 : SALES[i - 4] * (1 + g)));
async function filed(sql: Sql, cik: string, symbol: string) {
  await sql`insert into filing_companies (cik, symbol) values (${cik}, ${symbol})`;
  const rows = SALES.map((s, i) => [addDays(END(i), 35), END(i), null, [null, null, null, null, null, null, null, null, null, s * 0.1, null, null, null], { Revenues: s }]);
  await sql`insert into filing_history (cik, version, days, rows) values (${cik}, 'fh1', ${rows.length}, ${JSON.stringify(rows)}::jsonb)`;
  await sql`insert into sec_filings (cik, accession, form, filed) values (${cik}, ${`0000000001-26-00000${cik}`}, '10-Q', ${addDays(END(LAST), 35)}::date), (${cik}, ${`0000000001-26-10000${cik}`}, '8-K', ${addDays(END(LAST), 35)}::date)`;
}
test("the page is worked out from the store with its papers; before that it is not there, and an empty store never writes over it", async () => {
  const sql = await migratedDb(); assert.equal(await readPage(sql), null); assert.equal(await readStock(sql, "AAPL"), null);
  assert.match((await build(sql, NOW_P)).note, /nothing written/); assert.equal(await readPage(sql), null);
  await filed(sql, "7", "AAPL"); const b = await build(sql, NOW_P); assert.equal(b.companies, 1); assert.equal(b.turns, 1);
  const p = (await readPage(sql))!, t = p.turns[0]; assert.deepEqual([t.s, t.key, t.way, t.filed], ["AAPL", "sales", "up", addDays(END(LAST), 35)]); assert.match(t.url!, /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/7\//); assert.ok(!t.url!.includes("10000"), "the report, not the notice of the same day"); assert.equal(t.lowUrl, null, "a paper that is not held has no link");
  assert.equal((await readStock(sql, "aapl"))!.trend!.t[0].way, "up"); assert.deepEqual(await readStock(sql, "ZZZZ"), { trend: null });
  await sql`insert into filing_companies (cik, symbol) values ('8', 'QQZZ')`; await sql`insert into filing_history (cik, version, days, rows) select '8', version, days, rows from filing_history where cik = '7'`; await sql`insert into securities (security_id, kind, name, cik, active, first_seen, last_seen) values ('US-QQZZ', 's', 'Quiet Zebra', '0000000008', true, '2020-01-01', '2026-01-19')`;
  await build(sql, NOW_P); assert.equal((await readPage(sql))!.turns.find((x) => x.s === "QQZZ")!.name, "Quiet Zebra", "a company the scan does not list still has its name"); await sql`delete from filing_companies where cik = '8'`; await build(sql, NOW_P);
  await sql`delete from filing_history`; await sql`delete from filing_companies`; await build(sql, NOW_P); assert.equal((await readPage(sql))!.turns.length, 1); assert.equal((await status(sql)).page!.turns, 1);
});
const fact = (end: string, val: number, on: string) => ({ end, val, filed: on, form: "10-Q", accn: `a-${on}`, fy: 2026, fp: "Q2" });
test("the figures: off by default, one row a company, first filed; the store named first stands where two hold one figure", async () => {
  const sql = await migratedDb(); assert.equal(await mayKeep(sql), false); await setSwitch(sql, "company-figures", true); assert.equal(await mayKeep(sql), true);
  const raw = { cik: 7, facts: { "us-gaap": { Assets: { units: { USD: [fact("2026-06-30", 100, "2026-08-01")] } }, InventoryNet: { units: { USD: [fact("2026-06-30", 9, "2026-08-01"), fact("2026-06-30", 8, "2026-09-01")] } } } } };
  assert.equal(await keepFigures(sql, "ACME", raw), 1); assert.equal(await keepFigures(sql, "ACME", raw), 1); assert.equal(await keepFigures(sql, "ACME", { facts: {} }), 0); assert.equal(await keepFigures(sql, "ACME", null), 0);
  const got = await part(sql, ""); assert.equal(got.companies.length, 1); assert.equal(got.next, null); assert.match(JSON.stringify(got.companies[0].rows), /9/); assert.equal((await status(sql)).figures.companies, 1);
  const q = joined([{ end: "2026-06-30", sales: { A: [1, "2026-08-01"] } }], [{ end: "2026-06-30", sales: { A: [2, "2026-08-02"] }, inventory: [9, "2026-08-01"] }]); assert.deepEqual(q, [{ end: "2026-06-30", sales: { A: [1, "2026-08-01"] }, inventory: [9, "2026-08-01"] }]);
});

test("the collector's step keeps them out of the file it has just downloaded: nothing while off, and never a request more", async () => {
  const sql = await migratedDb(), raw = { cik: 7, facts: { "us-gaap": { Assets: { units: { USD: [fact("2026-06-30", 100, "2026-08-01")] } }, InventoryNet: { units: { USD: [fact("2026-06-30", 9, "2026-08-01")] } } } } };
  const { collectSecFigures } = await import("../sec-figures.server.ts"), asked: string[] = [], now = Date.now();
  const go = () => collectSecFigures(sql, { now, deps: { contact: true, onLists: ["ACME"], cheap: [], asked: [], wide: null, universe: [], pauseMs: 0, read: async (s) => { asked.push(s); return { paused: false, status: "ok", raw }; } } });
  assert.doesNotMatch(await go(), /first-filed/); assert.equal((await part(sql, "")).companies.length, 0);
  await setSwitch(sql, "company-figures", true); assert.match(await go(), /first-filed quarters kept for 1/); assert.equal((await part(sql, "")).companies[0].symbol, "ACME"); assert.deepEqual(asked, ["ACME", "ACME"]);
});

// ---------------------------------------------------------------- the reader of words
const OPEN = Math.floor(Date.now() / HALF) * HALF, NOW = OPEN + 8 * 60_000 + 5_000, TODAY = iso(NOW);
const acc = (n: number) => `0000000001-26-${String(n).padStart(6, "0")}`;
const RISK = Array.from({ length: 6 }, (_, i) => `Our plant in ${["Ohio", "Utah", "Iowa", "Maine", "Texas", "Idaho"][i]} could be harmed by weather events and storms of many kinds in the coming year.`);
const paper = (more = "") => `<p>Item 1A. Risk Factors</p><p>${RISK.join(" ")} ${more}</p><p>Item 1B. Unresolved Staff Comments</p><p>None.</p><p>Item 7. Management's Discussion and Analysis</p><p>HIDDEN Demand for our pumps decreased in the second half of the year. ${"Net sales rose because our stores sold more pumps than before. ".repeat(6)}</p><p>Item 7A. Quantitative Disclosures</p>`;
function world(answer: (n: number) => string | null | number = () => paper()) {
  let t = NOW; const asked: string[] = [];
  const deps: Deps = { clock: () => t, wait: async (ms) => { t += ms; }, pace: async () => { t += 500; }, text: async (u) => { asked.push(u); const a = answer(asked.length); if (typeof a === "number") throw new SecRefused(a, "", u); return a; } };
  return { deps, asked, set: (ms: number) => { t = ms; } };
}
/** `firms` companies with seven yearly reports each: the oldest filed in 2024, the newest five in 2025 or later. */
async function store(firms = 1): Promise<Sql> {
  const sql = await migratedDb(); let n = 0;
  for (let c = 1; c <= firms; c++) for (const [i, day] of ["2024-02-01", "2025-02-01", "2025-05-01", "2025-08-01", "2025-11-01", "2026-02-01", "2026-05-01"].entries())
    await sql`insert into filing_queue (accession, cik, form, kind, filed, pass, status, primary_doc) values (${acc(++n)}, ${String(c)}, '10-K', 'periodic', ${day}::date, 1, 'done', ${`r${i}.htm`})`;
  await setSwitch(sql, "filings", true); await setSwitch(sql, "filings-new", true); await kv(sql, "filings-new", { ranAt: new Date(OPEN + 180_000).toISOString(), due: [] });
  return sql;
}
test("the words: off, and last in line: after the same day's papers and after cause3's reader; nothing is asked before its turn", async () => {
  const sql = await store(), w = world(), nothing = async (why: RegExp) => { const r = await runWords(sql, w.deps); assert.match(r.note, why); assert.equal(w.asked.length, 0); assert.equal(r.ok, true); w.set(NOW); };
  await nothing(/off/); await setSwitch(sql, "report-words", true);
  await kv(sql, "filings-new", { ranAt: new Date(OPEN - 60_000).toISOString(), due: [] }); await nothing(/has not finished/); await kv(sql, "filings-new", { ranAt: new Date(OPEN + 180_000).toISOString(), due: [] });
  await setSwitch(sql, "cause-papers", true); await nothing(/news papers come first/); await kv(sql, "cause-papers", { ranAt: new Date(OPEN + 482_000).toISOString() });
  assert.ok(await takeLease(sql, NOW, 600_000)); await nothing(/another filings read is running/); await dropLease(sql);
  assert.equal((await runWords(sql, w.deps)).requests, FIRST_RUN);
});
test("the words: oldest of five first, none of 2024, one request each, small, resumable; only the newest four keep their marks", async () => {
  const sql = await store(4), w = world((n) => paper(n % 5 === 0 ? "HIDDEN A new rule on pumps would raise what we pay for steel and copper by a large amount." : "")); await setSwitch(sql, "report-words", true);
  assert.equal((await dueRows(sql, 99)).length, 20); assert.ok((await dueRows(sql, 99)).every((r) => r.filed >= "2025-05-01"), "the newest five of a company");
  const a = await runWords(sql, w.deps); assert.equal(a.read, 3); assert.match(w.asked[0], /\/r2\.htm$/); w.set(NOW); const b = await runWords(sql, w.deps); assert.equal(b.read, PER_RUN); w.set(NOW); assert.equal((await runWords(sql, w.deps)).read, 7); w.set(NOW); assert.equal((await runWords(sql, w.deps)).requests, 0); assert.equal(new Set(w.asked).size, 20);
  const rows = await sql<{ cik: string; filed: string; compared: number; n: { risk: { fresh: number | null } }; marks: boolean }>`select cik, filed::text as filed, compared, n, hashes is not null as marks from report_words where cik = '1' order by filed`;
  assert.deepEqual(rows.map((r) => [Number(r.compared), r.marks]), [[0, false], [0, true], [2, true], [3, true], [4, true]]); assert.equal(rows[4].n.risk.fresh, 1);
  const s = await wordsStatus(sql, NOW); assert.equal(s.read, 20); assert.equal(s.asked[TODAY], 20); assert.doesNotMatch(JSON.stringify([a, b, s]), /HIDDEN/); const p = await passagesPart(sql, ""); assert.equal(p.reports.length, 20); assert.match(JSON.stringify(p), /HIDDEN/); assert.equal(p.next, null);
  await kv(sql, STATE_KEY, { read: 20, asked: { [TODAY]: PER_DAY } }); await sql`delete from report_words`; w.set(NOW); assert.match((await runWords(sql, w.deps)).note, /requests are used/);
});
test("the words: a refusal stops every SEC reader; reports in another shape stop this one; no answer three times ends the run", async () => {
  for (const status of [403, 429]) { const sql = await store(), w = world((n) => (n === 2 ? status : paper())); await setSwitch(sql, "report-words", true); const r = await runWords(sql, w.deps); assert.equal(r.refused, true); assert.equal(w.asked.length, 2); assert.ok(await secPausedAt(sql, NOW) != null); w.set(NOW); assert.match((await runWords(sql, w.deps)).note, /paused until/); assert.equal(w.asked.length, 2); assert.ok(await takeLease(sql, NOW + 1), "its lease is given back"); }
  const sql = await store(2), w = world(() => "<p>another shape</p>"); await setSwitch(sql, "report-words", true); await runWords(sql, w.deps); w.set(NOW); assert.match((await runWords(sql, w.deps)).note, /five reports in a row/); w.set(NOW); assert.match((await runWords(sql, w.deps)).note, /mended parser/); assert.equal(w.asked.length, 5);
  const none = await store(), x = world(() => null); await setSwitch(none, "report-words", true); await kv(none, STATE_KEY, { read: 9 }); const r = await runWords(none, x.deps); assert.match(r.note, /three requests in a row/); assert.equal(x.asked.length, 3);
});

// ---------------------------------------------------------------- J1 on the right clock
test("J1 read right: the session the news reached, against the one before and the one the late reading named; no closed year; stored once", async () => {
  const sql = await migratedDb(); let n = 0, day = "2025-02-03"; const closes: Array<[string, string, number]> = [], put = (raw: string, s: string) => sql`insert into sec_filings (cik, accession, form, filed, accepted_raw, items) values ('1', ${acc(++n)}, '8-K', ${raw.slice(0, 10)}::date, ${raw}, '2.02')`.then(() => sql`insert into filing_reactions (accession, symbol, accepted_at, session) values (${acc(n)}, ${s}, now(), ${raw.slice(0, 10)}::date)`);
  // 17:30 UTC is 12:30 in New York, in the session; read late it was 17:30 and the next session. The jump is on the day itself.
  for (let i = 0; i < 120; i++) { const s = `S${i}`, d = [day, addSessions(day, 1), addSessions(day, 2), addSessions(day, 3), addSessions(day, 4)]; await put(`${d[2]}T17:30:00.000Z`, s); [100, 100, 110, 110, 110].forEach((c, k) => closes.push([s, d[k], c])); if (i % 4 === 0) day = addSessions(day, 1); }
  await put("2023-05-03T17:30:00.000Z", "S0"); await put("2024-05-03T17:30:00.000Z", "S0");
  for (let d = "2025-02-03", k = 0; k < 40; k++, d = addSessions(d, 1)) closes.push(["SPY", d, 500]);
  for (const [s, d, c] of closes) await sql`insert into closes_daily (symbol, day, close, source) values (${s}, ${d}::date, ${c}, 't') on conflict do nothing`;
  assert.equal(await storedJ1Right(sql), null); const { result: r, already } = await runJ1Right(sql); assert.equal(already, false); assert.equal(r.filings, 120); assert.equal(r.A1.n, 120); assert.equal(r.A1.passes, null, "under 300: not judged"); assert.equal(r.A2.n, 0); assert.equal(r.A3.n, 120); assert.equal(r.A3.passes, true); assert.equal(r.counts.otherSession, 120);
  await sql`delete from closes_daily`; const again = await runJ1Right(sql); assert.equal(again.already, true); assert.deepEqual(again.result, r);
});
