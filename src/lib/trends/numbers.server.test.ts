// earn8: "What the numbers show" on a made-up store: off until switched on, at most three lines, each with its reports, and the
// words a visitor reads. No request leaves here.
import { migratedDb } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Sql } from "../db.ts";
import { HISTORY_KEYS } from "../filings/history.ts";
import { setSwitch } from "../history/switches.ts";
import { KINDS, SIDE, type Kind } from "./numbers.ts";
import { HEADS, SHOWN, figuresOf, headOf, pick, type Line } from "./numbers-page.ts";
import { numbersResults } from "./numbers-results.ts";
import { MORE_ROOM, buildNumbers, industriesHeld, keepMore, mayKeepMore, morePart, numbersStatus, readKind, readMeta, readStockNumbers } from "./numbers.server.ts";

const END = (i: number) => new Date(Date.UTC(2024, 9 + 3 * i, 0)).toISOString().slice(0, 10), plus = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10), NOW = Date.parse(plus(END(8), 60));
const SALES = [100, 105, 110, 115, 120, 122, 123, 124, 124], SHARES = [50, 50, 50, 50, 50, 51, 52, 53, 54];
async function filed(sql: Sql, cik: string, symbol: string) {
  await sql`insert into filing_companies (cik, symbol) values (${cik}, ${symbol})`;
  const rows = SALES.map((s, i) => { const v = HISTORY_KEYS.map(() => null as number | null); v[HISTORY_KEYS.indexOf("ttm_ni")] = 5e6; v[HISTORY_KEYS.indexOf("ttm_cfo")] = 9e6; v[HISTORY_KEYS.indexOf("shares_out")] = SHARES[i] * 1e6; return [plus(END(i), 35), END(i), null, v, { Revenues: s * 1e6 }]; });
  await sql`insert into filing_history (cik, version, days, rows) values (${cik}, 'fh1', ${rows.length}, ${JSON.stringify(rows)}::jsonb)`;
  await sql`insert into sec_filings (cik, accession, form, filed) values (${cik}, ${`0000000001-26-00000${cik}`}, '10-Q', ${plus(END(8), 35)}::date), (${cik}, ${`0000000001-26-10000${cik}`}, '8-K', ${plus(END(8), 35)}::date)`;
}
test("off: nothing is worked out or shown, a dry run counts and writes nothing; on: lines with their report; a bank is not read", async () => {
  const sql = await migratedDb(); await filed(sql, "7", "AAPL"); await filed(sql, "8", "JPM");
  assert.match((await buildNumbers(sql, { now: NOW })).note, /off/); const dry = await buildNumbers(sql, { now: NOW, dry: true }); assert.equal(dry.written, false); assert.equal(dry.read, 1); assert.equal(dry.byKind["sales-slower"], 1); assert.equal(await readMeta(sql), null); assert.equal(await readStockNumbers(sql, "AAPL"), null);
  await setSwitch(sql, "number-trends", true); assert.equal(await readStockNumbers(sql, "AAPL"), null, "not worked out yet"); const b = await buildNumbers(sql, { now: NOW }); assert.equal(b.written, true);
  const s = (await readStockNumbers(sql, "aapl"))!.stock!; assert.deepEqual(s.lines.map((l) => l.kind), ["sales-slower", "shares-more"]); assert.deepEqual(s.unread, ["gross-better"]); assert.match(s.lines[0].to.url!, /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/7\//); assert.ok(!s.lines[0].to.url!.includes("10000"), "the report, not the notice of the same day"); assert.equal(s.lines[0].from.url, null, "a report that is not held has no link");
  assert.deepEqual(await readStockNumbers(sql, "JPM"), { stock: null }); assert.deepEqual((await readKind(sql, "shares-more")).map((r) => r.s), ["AAPL"]); assert.deepEqual(await readKind(sql, "cash-low"), []);
  const st = await numbersStatus(sql); assert.equal(st.show.on, true); assert.equal(st.held.history, 2); assert.equal(st.show.built!.byKind["shares-more"], 1); assert.ok(st.show.bytes > 0);
  await sql`delete from filing_history`; assert.match((await buildNumbers(sql, { now: NOW })).note, /nothing written/); assert.ok((await readStockNumbers(sql, "AAPL"))!.stock, "an empty store never writes over lines that stand");
  await setSwitch(sql, "number-trends", false); assert.equal(await readStockNumbers(sql, "AAPL"), null, "switched off, the lines go at once");
});
test("the six more figures: off by default, one row a company, never a request", async () => {
  const sql = await migratedDb(); assert.equal(await mayKeepMore(sql), false); await setSwitch(sql, "number-figures", true); assert.equal(await mayKeepMore(sql), true); assert.ok(MORE_ROOM <= 12 * 1024 * 1024);
  const raw = { cik: 7, facts: { "us-gaap": { Assets: { units: { USD: [{ end: "2026-06-30", val: 100, filed: "2026-08-01", form: "10-Q", accn: "a" }] } }, StockholdersEquity: { units: { USD: [{ end: "2026-06-30", val: 40, filed: "2026-08-01", form: "10-Q", accn: "a" }] } } } } };
  assert.equal(await keepMore(sql, "ACME", raw), 1); assert.equal(await keepMore(sql, "ACME", raw), 1); assert.equal(await keepMore(sql, "ACME", null), 0);
  assert.deepEqual(await morePart(sql, ""), { next: null, companies: [{ cik: "7", symbol: "ACME", rows: [["2026-08-01", "2026-06-30", [null, null, null, null, null, 40]]] }] });
  const { collectSecFigures } = await import("../sec-figures.server.ts"), asked: string[] = []; await sql`delete from company_figures_more`;
  await collectSecFigures(sql, { now: Date.now(), deps: { contact: true, onLists: ["ACME"], cheap: [], asked: [], wide: null, universe: [], pauseMs: 0, read: async (s) => { asked.push(s); return { paused: false, status: "ok", raw }; } } }); assert.equal((await morePart(sql, "")).companies.length, 1); assert.deepEqual(asked, ["ACME"]);
});
const mark = (end: string, x: number | null) => ({ end, x, day: plus(end, 35), url: null }), line = (kind: Line["kind"], a: number | null, b: number): Line => ({ kind, from: mark("2025-09-30", a), to: mark("2026-09-30", b) });
test("only kinds that passed are shown, good and bad among them, and the stored judging says so itself", () => {
  const k = numbersResults.kinds, passed = Object.entries(k).filter(([, v]) => v.taken >= 12 && v.there >= 12 && v.right / v.taken >= 0.9 && v.found / v.there >= 0.7).map(([x]) => x).sort();
  assert.deepEqual([...SHOWN].sort(), passed); for (const [x, v] of Object.entries(k)) assert.equal(v.answer === "passed", passed.includes(x)); assert.deepEqual([...new Set(SHOWN.map((x) => SIDE[x]))].sort(), ["bad", "good"]);
  const whole = JSON.parse(readFileSync(new URL("../../../research/earn/round8.json", import.meta.url), "utf8")); assert.deepEqual(JSON.parse(JSON.stringify(k)), whole.kinds); assert.equal(numbersResults.judged, whole.judged); assert.ok(numbersResults.judged >= 300);
});
test("at most three lines, a good and a bad one before a second of the same side", () => {
  const all = (["cash-low", "sales-slower", "gross-better", "shares-more"] as const).map((x) => line(x, 1, 0.5)); assert.deepEqual(pick(all).map((l) => l.kind), ["cash-low", "sales-slower", "gross-better"]); assert.ok(pick([...all].reverse()).some((l) => SIDE[l.kind] === "good"));
  const k = (x: Kind) => ({ kind: x }); assert.deepEqual(pick([k("cash-low"), k("sales-slower"), k("shares-more"), k("shares-fewer")]).map((x) => x.kind), ["cash-low", "sales-slower", "shares-fewer"]); assert.deepEqual(pick([]), []); assert.ok(SHOWN.every((x) => HEADS[x] && KINDS.includes(x)));
});
test("the words of each line", () => {
  assert.deepEqual(figuresOf(line("sales-slower", 0.18, 0.043)), ["Sales of the 12 months to September 2026 were 4.3% higher than in the 12 months before.", "A year earlier (to September 2025) they were 18% higher than in the 12 months before."]); assert.equal(headOf(line("sales-slower", 0.18, -0.02)), "Sales were growing, and now fall");
  assert.equal(figuresOf(line("gross-better", 0.401, 0.44))[0], "Of every $100 of sales, $44.00 was left after paying to make or buy what it sold, in the 12 months to September 2026."); assert.match(figuresOf(line("gross-better", -0.05, 0.02))[1], /nothing was left: it paid \$105\.00 for every \$100 of sales/);
  assert.match(figuresOf(line("cash-low", 22, 8.6))[0], /would last about 9 months from then\.$/); assert.match(figuresOf(line("cash-low", null, 8.6))[1], /took in more cash than it used/); assert.match(figuresOf(line("shares-more", 50e6, 56e6))[0], /^56\.0 million shares in the report for September 2026, 12% more than a year earlier\.$/); assert.match(figuresOf(line("shares-fewer", 2.5e9, 2.4e9))[0], /^2\.40 billion shares .* 4\.0% fewer/);
});
test("earn9, companies that can be read by industry: counts now and a year before, no word of a trend, nothing written", async () => {
  const sql = await migratedDb(); await filed(sql, "7", "AAPL"); await filed(sql, "8", "JPM"); const kv = async () => Number((await sql<{ n: number }>`select count(*)::int as n from kv`)[0].n), before = await kv();
  const h = await industriesHeld(sql, NOW); assert.equal(h.quarter, "2026Q3"); assert.deepEqual(h.days, { now: "2026-11-29", then: "2025-11-29" }); assert.equal(h.industries, 1, "a bank is not counted");
  assert.deepEqual([h.rows[0]?.industry, h.enough["shares-more"], h.enoughWords], [undefined, 0, 0], "under five companies an industry is counted, not listed"); assert.equal(await kv(), before);
  assert.equal((await industriesHeld(sql, Date.parse("2026-11-10"))).quarter, "2026Q2");
});
