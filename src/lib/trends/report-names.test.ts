// earn13: the sentences of a whole report that name another listed company, and their small store: off by default, two rows a company, a cap
// and an end. Made-up reports; no request.
import { migratedDb } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { VERSION } from "../filings/define.ts";
import { cleanBatch, storeBatch } from "../filings/reader.server.ts";
import { setSwitch } from "../history/switches.ts";
import { CAP, KEEP_DAYS, keepNames, keptLot, namesKept } from "./report-names.server.ts";
import { CLIP, cleanNames, cutAround, pickNames, type NamesRow } from "./report-names.ts";
import { nameList } from "./who-names.ts";
import { namesLot } from "./who-names.server.ts";

const LIST = nameList([["WMT", "Walmart Inc."], ["COST", "Costco Wholesale Corporation"], ["INTC", "Intel Corporation"], ["MRK", "Merck & Co. Inc."], ["GS", "Goldman Sachs Group Inc."], ["AAPL", "Apple Inc."], ["GOOGL", "Alphabet Inc."], ["ADBE", "Adobe Inc."]]);
const NOW = Date.parse("2026-12-31T12:00:00Z"), acc = (n: number) => `0000000001-26-${String(n).padStart(6, "0")}`;
const row = (n: number, cik: string, filed: string, form = "10-K", text = "We compete with Adobe."): NamesRow => ({ accession: acc(n), cik, form, filed, found: 1, said: [["Adobe", ["ADBE"], text]] });

test("one sentence of each tie comes first; lenders, people and repeats stay out", () => {
  const text = ["The case of Adobe shows how fast this changes.", "We compete with Adobe in most markets.", "We compete with Adobe in most countries.", "We compete with Google in search.", "Mr. Lee served as an officer of Intel Corporation.",
    "We entered into a credit agreement with Goldman Sachs Bank as administrative agent.", "Walmart accounted for 31% of our net sales.", "Our collaboration with Merck covers two drugs.", "We purchase our chips from Intel Corporation.", "Nothing is named here."].join("\n");
  const k = pickNames(text, LIST, "AAPL", "10-K"); assert.equal(k.found, 7);
  assert.deepEqual(k.said.map((x) => x[1][0]), ["ADBE", "WMT", "MRK", "INTC", "GOOGL"]); assert.match(k.said[0]?.[2] ?? "", /^We compete/);
  assert.equal(pickNames(text, LIST, "AAPL", "10-Q").said.length, 2); assert.ok(!pickNames(text, LIST, "ADBE", "10-K").said.some((x) => x[1].includes("ADBE")), "never the company itself");
  assert.deepEqual(pickNames("We are well.", LIST, "AAPL", "10-K"), { found: 0, said: [] });
});
test("a long sentence is cut so that the name stays in it", () => {
  const long = `${"and more words ".repeat(60)}we compete with Adobe ${"and others ".repeat(60)}`, at = long.indexOf("Adobe"), cut = cutAround(long, at, 5);
  assert.ok(cut.length <= CLIP && cut.includes("compete with Adobe") && cut.startsWith("… ")); assert.equal(cutAround("We compete with Adobe.", 16, 5), "We compete with Adobe.");
  assert.ok(cutAround(`${"x".repeat(900)} Adobe`, 901, 5).endsWith("Adobe"));
});
test("rows that are not rows are dropped", () => {
  const bad = [null, "x", { ...row(2, "8", "2026-03-01"), form: "8-K" }, { ...row(3, "9", "soon") }, { ...row(4, "9", "2026-03-01"), said: [["Adobe", ["ADBE"], "The name is not in it."]] }, { ...row(5, "9", "2026-03-01"), said: [["Adobe", ["no ticker!"], "Adobe."]] }];
  assert.deepEqual(cleanNames([row(1, "0007", "2026-03-01"), ...bad]).map((r) => r.cik), ["7"]);
  assert.equal(cleanNames([{ ...row(1, "7", "2026-03-01", "10-Q"), said: Array(9).fill(row(1, "7", "2026-03-01").said[0]) }])[0]?.said.length, 2);
});
test("the store: nothing while off; the newest yearly and quarterly report of each company; a cap and an end", async () => {
  const sql = await migratedDb(); assert.equal(await keepNames(sql, [row(1, "7", "2026-03-01")], NOW), 0); await setSwitch(sql, "report-names", true);
  assert.equal(await keepNames(sql, [row(1, "7", "2026-03-01"), row(2, "7", "2026-05-01", "10-Q"), row(3, "7", "2026-08-01", "10-Q"), row(4, "9", "2025-01-01")], NOW), 2, "one yearly, one quarterly; none older than the days kept");
  assert.equal(await keepNames(sql, [row(2, "7", "2026-05-01", "10-Q"), row(1, "7", "2026-03-01")], NOW), 0, "an older report, or the same once more, writes nothing");
  const held = await namesKept(sql); assert.deepEqual([held.on, held.companies, held.byKind.map((k) => [k.kind, k.reports, k.kept, k.newest])], [true, 1, [["yearly", 1, 1, "2026-03-01"], ["quarterly", 1, 1, "2026-08-01"]]]); assert.ok(held.bytes > 0 && CAP === 20_000_000);
  assert.ok(!/Adobe/.test(JSON.stringify(held)), "counts only"); assert.deepEqual((await keptLot(sql)).rows.map((r) => [r.paper, r.name, r.place]).sort(), [[acc(1), "Adobe", 0], [acc(3), "Adobe", 0]]);
  assert.equal(await keepNames(sql, [row(9, "8", "2026-09-01")], NOW, 1), 0, "no room, no row");
  await setSwitch(sql, "report-names", false); await keepNames(sql, [row(9, "8", "2026-09-01")], NOW + KEEP_DAYS * 86_400_000); assert.deepEqual((await namesKept(sql)).byKind, [], "old rows go while it is off, too");
});
test("the job's batch carries them, and the site keeps them only while the switch is on", async () => {
  const sql = await migratedDb(), today = new Date().toISOString().slice(0, 10), b = cleanBatch({ version: VERSION, names: [row(1, "7", today)] }); assert.ok(b);
  assert.equal((await storeBatch(sql, b)).names, undefined, "off"); await setSwitch(sql, "report-names", true); assert.equal((await storeBatch(sql, b)).names, 1);
});
test("part one's file: kept sentences of one open year that name another company, in the store's own order", async () => {
  const sql = await migratedDb(); await sql`insert into filing_companies (cik, symbol) values ('7', 'AAPL')`;
  for (const [n, filed] of [[1, "2026-05-01"], [2, "2024-05-01"], [3, "2026-06-01"]] as const) {
    await sql`insert into filing_queue (accession, cik, form, kind, filed, pass, status) values (${acc(n)}, '7', '10-Q', 'periodic', ${filed}::date, 1, 'done')`;
    for (const [section, added] of [["Q2", ["We compete with Microsoft Corporation.", "We have a credit agreement with Microsoft Corporation."]], ["QII1A", ["Walmart accounted for 12% of our sales."]]] as const) await sql`insert into filing_changes (accession, section, prior_accession, added, removed) values (${acc(n)}, ${section}, 'x', ${JSON.stringify(added)}::jsonb, '[]'::jsonb)`;
  }
  const l = await namesLot(sql, { year: 2026, now: NOW, clock: () => 0 }); assert.ok(l); assert.equal(l.next, null);
  assert.deepEqual(l.rows.map((r) => [r.paper, r.place, r.name]), [[acc(1), 0, "Microsoft"], [acc(1), 2, "Walmart"], [acc(3), 0, "Microsoft"], [acc(3), 2, "Walmart"]]); assert.equal(await namesLot(sql, { year: 2024, now: NOW }), null);
  let t = 0; const slow = { year: 2026, now: NOW, page: 1, budgetMs: 5, clock: () => (t += 10) }, part = await namesLot(sql, slow); assert.equal(part?.next, acc(1)); assert.equal((await namesLot(sql, { ...slow, after: acc(1) }))?.rows.length, 2);
});
