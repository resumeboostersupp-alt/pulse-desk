// sig15 (buy signals round 15 of 40, 2026-12-26; focus G2 and G4): the blank-check corpus test
// (register 2026-12-26-sig15-blank-check-corpus): labels from stored SEC data only, the hash split, the fixed rules and the
// bar, and the read-only route ?only=audit1&family=sig12&step=corpus.
//   node --experimental-strip-types --test src/lib/sig15/sig15.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { CorpusRow } from "./corpus.ts";

aliasImports();
const { labelOf, halfOf, judge, RULES, siblingIndex, wilsonLow, MIN_LABELLED } = await import("./corpus.ts");
const { keptRevenue } = await import("./corpus.server.ts");

const row = (symbol: string, o: Partial<CorpusRow> = {}): CorpusRow => ({ symbol, name: `${symbol} Inc.`, kind: "stock", close: 10.2, ret20: 0.05, verdict: 1, siblings: "", sic: null, revenue: null, ...o });

test("labels come from stored SEC data only: SIC 6770, another SIC, else revenue on file; the name never labels", () => {
  assert.deepEqual(labelOf({ sic: "6770", revenue: 5e6 }), { label: "blank", source: "sic" }, "the SIC code decides before revenue");
  assert.deepEqual(labelOf({ sic: "2834", revenue: null }), { label: "operating", source: "sic" });
  assert.deepEqual(labelOf({ sic: null, revenue: 1 }), { label: "operating", source: "revenue" });
  assert.equal(labelOf({ sic: null, revenue: 0 }), null, "no revenue is not a label: a pre-revenue company is not thereby a blank check");
  assert.equal(labelOf({ sic: "", revenue: null }), null);
  assert.equal(labelOf({ sic: "bad", revenue: null }), null);
  assert.equal(keptRevenue("0", JSON.stringify([{ revenue: 12 }, { revenue: null }, { revenue: 30 }])), 30);
  assert.equal(keptRevenue(null, [{ revenue: 0 }]), null);
  assert.equal(keptRevenue("2500000", "not json"), 2500000);
});

test("the split is a fixed hash of the symbol, about half and half, and the rules are the registered ones", () => {
  assert.equal(halfOf("SBXE"), halfOf("SBXE"));
  const n = Array.from({ length: 2000 }, (_, i) => halfOf(`S${i}`)).filter((h) => h === "held").length;
  assert.ok(n > 900 && n < 1100, `held ${n} of 2000`);
  assert.deepEqual(Object.keys(RULES), ["name", "unit", "flat", "unit-flat", "widen-unit", "widen-unit-flat", "widen-flat"]);
  const silver = row("SBXE", { name: "SilverBox Corp V", siblings: "uw", ret20: 0.004 });
  const cantor = row("CEPF", { name: "Cantor Equity Partners IV, Inc.", siblings: "", ret20: 0.003 });
  const armada = row("AACI", { name: "Armada Acquisition Corp. III", siblings: "uw", ret20: 0.03 });
  const warrantsOnly = row("OPCO", { name: "Opco Holdings", siblings: "w", ret20: 0.001 });
  const hit = (r: CorpusRow) => Object.entries(RULES).filter(([, f]) => f(r)).map(([k]) => k);
  assert.deepEqual(hit(silver), ["unit", "flat", "unit-flat", "widen-unit", "widen-unit-flat", "widen-flat"]);
  assert.deepEqual(hit(cantor), ["flat", "widen-flat"], "a shares-only listing is reached by the price alone");
  assert.deepEqual(hit(armada), ["name", "unit", "widen-unit", "widen-unit-flat", "widen-flat"]);
  assert.deepEqual(hit(warrantsOnly), ["flat", "widen-flat"], "a warrant alone is not a unit or a right");
  assert.ok(Math.abs((wilsonLow(19, 20) ?? 0) - 0.7639) < 0.001);
  assert.equal(wilsonLow(0, 0), null);
});

test("siblingIndex reads the directory's other kinds under the identical issuer name, by page symbol", () => {
  const dir = [["SBXE", "SilverBox Corp V", "N", "s", 0], ["SBXE.U", "SilverBox Corp V", "N", "u", 0], ["SBXE.W", "SilverBox Corp V", "N", "w", 0], ["CEPF", "Cantor Equity Partners IV, Inc.", "Q", "s", 0], ["BRK.B", "Berkshire", "N", "s", 0]] as const;
  const page = (s: string) => s.replace(/\.U$/, "-UN").replace(/\.W$/, "-WT").replace(/\.([A-Z])$/, "-$1");
  const idx = siblingIndex(dir as unknown as Array<[string, string, string, string, 0 | 1]>, page);
  assert.deepEqual([idx.get("SBXE"), idx.get("CEPF"), idx.get("BRK-B"), idx.get("SBXE-UN"), idx.has("NOPE")], ["uw", "", "", "sw", false]);
});

test("the stored directory: sig14's six names, which rule reaches each (the directory read the entry discloses)", async () => {
  const [{ listedDirectory }, { pageSymbol }] = await Promise.all([import("../listed-directory-data.ts"), import("../listed-directory.ts")]);
  const idx = siblingIndex(listedDirectory.rows, pageSymbol);
  const got = Object.fromEntries(["SBXE", "BCSS", "CEPF", "SCPQ", "BDCI", "GTEN"].map((s) => [s, /[ur]/.test(idx.get(s) ?? "")]));
  assert.deepEqual(got, { SBXE: true, BCSS: true, CEPF: false, SCPQ: true, BDCI: true, GTEN: true });
});

/** n labelled rows: blanks named or with units as asked, operating companies flat or not. */
function corpus(spec: { namedBlank: number; unitBlank: number; sharesBlank: number; operating: number; operatingFlat: number; operatingUnit?: number; unitRet20?: number; unlabelled?: number }): CorpusRow[] {
  const out: CorpusRow[] = [];
  let i = 0;
  const add = (k: number, o: Partial<CorpusRow>) => { for (let j = 0; j < k; j++) out.push(row(`T${i++}`, o)); };
  add(spec.namedBlank, { name: "Some Acquisition Corp", siblings: "uw", sic: "6770", ret20: 0.003 });
  add(spec.unitBlank, { name: "Some Capital Corp", siblings: "uw", sic: "6770", ret20: 0.004 });
  add(spec.sharesBlank, { name: "Equity Partners", siblings: "", sic: "6770", ret20: 0.002 });
  add(spec.operating, { siblings: "", revenue: 1e8, ret20: 0.08 });
  add(spec.operatingFlat, { siblings: "", sic: "4911", ret20: 0.01 });
  add(spec.operatingUnit ?? 0, { siblings: "uw", revenue: 2e7, ret20: spec.unitRet20 ?? -0.2 });
  add(spec.unlabelled ?? 0, { siblings: "", ret20: 0.001 });
  return out;
}

test("judge: under 300 labelled rows the test is not judged, whatever the precision", () => {
  const j = judge(corpus({ namedBlank: 20, unitBlank: 20, sharesBlank: 0, operating: 100, operatingFlat: 0, unlabelled: 400 }));
  assert.equal(j.labelled.all, 140);
  assert.equal(j.cleared, false);
  assert.match(j.verdict, /^not judged: 140 labelled rows, under the 300/);
  assert.equal(j.unlabelled.rows, 400);
  assert.equal(j.unlabelled.markedBy.flat, 400);
  assert.equal(MIN_LABELLED, 300);
});

test("judge: a unit rule that adds blank checks without false marks clears; the price-only rule does not", () => {
  const j = judge(corpus({ namedBlank: 60, unitBlank: 40, sharesBlank: 10, operating: 250, operatingFlat: 60 }));
  assert.equal(j.labelled.all, 420);
  assert.equal(j.labelled.blank, 110);
  assert.equal(j.chosen, "widen-unit");
  assert.equal(j.cleared, true, j.verdict);
  assert.match(j.verdict, /^cleared: widen-unit holds \d+ of \d+ marked held-out rows \(precision 1\.000\), \d+ more blank checks than the name rule$/);
  assert.ok((j.learn["widen-flat"].precision ?? 1) < 0.95, "60 flat operating companies sink the price-only widening");
  assert.equal(j.held.name.fp + j.learn.name.fp, 0);
  assert.equal(j.nameMisses.length, 50);
  assert.ok(!j.falsePositives["widen-unit"], "no false positives for the chosen rule");
});

test("judge: operating companies with units (a merged blank check keeps them) sink widen-unit; the flat test then decides", () => {
  const moving = judge(corpus({ namedBlank: 40, unitBlank: 20, sharesBlank: 0, operating: 200, operatingFlat: 40, operatingUnit: 40 }));
  assert.equal(moving.labelled.all, 340);
  assert.equal(moving.falsePositives["widen-unit"]?.length, 40);
  assert.equal(moving.chosen, "widen-unit-flat", "units on a moving price are left to the flat test");
  assert.equal(moving.cleared, true, moving.verdict);
  const flatToo = judge(corpus({ namedBlank: 40, unitBlank: 20, sharesBlank: 0, operating: 200, operatingFlat: 40, operatingUnit: 40, unitRet20: 0.005 }));
  assert.equal(flatToo.chosen, null);
  assert.equal(flatToo.cleared, false);
  assert.match(flatToo.verdict, /^not cleared: no candidate reaches 0\.95 precision on the learn half$/);
});

test("judge: rows outside the trust band or of another kind are not in the corpus", () => {
  const j = judge([row("A", { close: 9.49, sic: "6770" }), row("B", { close: 12.51, sic: "6770" }), row("C", { kind: "fund", sic: "6770" }), row("D", { close: 9.5, sic: "6770" }), row("E", { close: 12.5, sic: "1311" })]);
  assert.equal(j.corpus, 2);
  assert.deepEqual([j.labelled.blank, j.labelled.operating], [1, 1]);
});

async function screenerRow(sql: Awaited<ReturnType<typeof migratedDb>>, v: { symbol: string; name: string; close: number; ret20?: number; kind?: string; verdict?: number | null }) {
  const cols = (await sql.query(`select column_name as c, data_type as t from information_schema.columns where table_name = 'screener_rows' and is_nullable = 'NO' and column_default is null`)) as unknown as Array<{ c: string; t: string }>;
  const want = new Map<string, unknown>([["symbol", v.symbol], ["name", v.name], ["close", v.close], ["kind", v.kind ?? "stock"], ["day", "2026-12-24"], ["ret20", v.ret20 ?? 0.001], ["verdict", v.verdict ?? 1]]);
  const all = [...new Set([...cols.map((x) => x.c), ...want.keys()])];
  const val = (c: string) => (want.has(c) ? want.get(c) : /bool/.test(cols.find((x) => x.c === c)?.t ?? "") ? false : /char|text/.test(cols.find((x) => x.c === c)?.t ?? "") ? "" : 0);
  await sql.query(`insert into screener_rows (${all.join(", ")}) values (${all.map((_, i) => `$${i + 1}`).join(", ")})`, all.map(val));
}

test("step=corpus: the near-$10 stock rows with their kept SIC, kept revenue, directory siblings, label and half; store reads only", async () => {
  const sql = await migratedDb();
  const { runSig12 } = await import("../sig12/checks.server.ts");
  await screenerRow(sql, { symbol: "SBXE", name: "SilverBox Corp V", close: 10.31 });
  await screenerRow(sql, { symbol: "CEPF", name: "Cantor Equity Partners IV, Inc.", close: 10.6 });
  await screenerRow(sql, { symbol: "EVC", name: "Entravision Communications Corporation", close: 10.2, ret20: 0.07 });
  await screenerRow(sql, { symbol: "AAPL", name: "Apple Inc.", close: 250 });
  await screenerRow(sql, { symbol: "SBXE-UN", name: "SilverBox Corp V", close: 10.5, kind: "other" });
  const kv = (key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now())`, [key, JSON.stringify(value)]);
  await kv("sec-form4:SBXE", { at: Date.now(), ok: true, cik: "1", sic: "6770", sicText: "Blank Checks" });
  await kv("sec-form4:CEPF", { at: Date.now(), ok: false, cik: "2", sic: "6770" });
  await kv("sec-fundamentals:EVC", { at: Date.now(), ok: true, cik: "3", data: { ttm: { revenue: 1.2e9 }, years: [{ revenue: 1.1e9 }] } });
  const r = (await runSig12(sql, new URLSearchParams("step=corpus"))) as Record<string, unknown> & { rows: unknown[][]; columns: string[]; reads: Record<string, number>; labelled: { all: number; bySource: Record<string, number> }; corpus: number; verdict: string };
  assert.equal(r.day, "2026-12-24");
  assert.equal(r.corpus, 3, "AAPL is out of the band; the unit row is not a stock");
  assert.deepEqual(r.reads, { sicKept: 1, sic6770: 1, figuresKept: 1, inDirectory: 3 });
  assert.deepEqual(r.labelled.bySource, { sic: 1, revenue: 1 });
  const by = Object.fromEntries(r.rows.map((x) => [x[0], Object.fromEntries(r.columns.map((c, i) => [c, x[i]]))]));
  assert.deepEqual([by.SBXE.siblings, by.SBXE.sic, by.SBXE.label, by.SBXE.source], ["uw", "6770", "blank", "sic"]);
  assert.deepEqual([by.CEPF.siblings, by.CEPF.sic, by.CEPF.label], ["", null, null], "a failed read is not a label");
  assert.deepEqual([by.EVC.revenue, by.EVC.label, by.EVC.source, by.EVC.marked], [1.2e9, "operating", "revenue", ""]);
  assert.equal(by.SBXE.marked, "unit flat unit-flat widen-unit widen-unit-flat widen-flat");
  assert.match(r.verdict, /^not judged: 2 labelled rows/);
  const { readFileSync } = await import("node:fs");
  for (const f of ["./corpus.server.ts", "./corpus.ts"]) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /\b(insert|update|delete)\s+(into|from)?\s*\w|\bfetch\(/i);
});
