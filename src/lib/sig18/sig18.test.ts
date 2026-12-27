// sig18 (signals round 18 of 50, 2026-12-27): the blank-check label from stored SEC form history (register
// 2026-12-27-sig18-blank-check-form-label) and its read-only route ?only=audit1&family=sig12&step=corpus-forms.
//   node --experimental-strip-types --test src/lib/sig18/sig18.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Filing, FormRow } from "./form-label.ts";

aliasImports();
const { formLabel, judgeForms, GATES, FORM_LABEL_ID } = await import("./form-label.ts");
const { halfOf } = await import("../sig15/corpus.ts");

const f = (form: string, filed: string, items = ""): Filing => ({ form, filed, items });
/** A blank check's listing as its filings state it: registration, prospectus, the closing 8-K, the audited balance sheet 8-K. */
const LISTING = [f("S-1", "2025-02-03"), f("424B4", "2025-03-05"), f("8-K", "2025-03-07", "1.01,3.02,5.03,8.01,9.01"), f("8-K", "2025-03-13", "8.01,9.01")];

test("the label reads forms and item numbers only: results or the end of shell status first, then the listing pattern", () => {
  assert.deepEqual(formLabel(LISTING), { label: "blank", reason: "listing pattern", listed: "2025-03-05" });
  assert.deepEqual(formLabel([...LISTING, f("8-K", "2026-06-01", "2.01,5.06,9.01")]), { label: "operating", reason: "shell status ended", listed: "2025-03-05" }, "a closed merger ends it");
  assert.deepEqual(formLabel([...LISTING, f("8-K", "2026-08-01", "2.02,9.01")]).label, "operating", "a company reporting results is not a blank check");
  assert.equal(formLabel([f("8-K", "2025-05-01", "2.02,9.01")]).label, "operating");
  // 12.02 or 2.021 are not item 2.02: items are compared whole.
  assert.equal(formLabel([...LISTING, f("8-K", "2026-08-01", "12.02, 5.061")]).label, "blank");
  // The two items may sit in two 8-Ks of the window, in either separator the SEC's list uses.
  assert.equal(formLabel([f("F-1/A", "2025-03-05"), f("424B1", "2025-03-05"), f("8-K", "2025-03-05", "1.01, 9.01"), f("8-K", "2025-03-19", "3.02")]).label, "blank", "day 14 is inside");
  assert.equal(formLabel([f("S-1", "2025-02-03"), f("424B4", "2025-03-05"), f("8-K", "2025-03-07", "1.01"), f("8-K", "2025-03-20", "3.02")]).reason, "listing without the pattern", "day 15 is outside");
  assert.equal(formLabel([f("S-1", "2025-02-03"), f("424B4", "2025-03-05"), f("8-K", "2025-03-04", "1.01,3.02")]).label, null, "an 8-K before the listing is not of it");
});

test("what cannot be told is unlabelled with its reason, never guessed", () => {
  assert.equal(formLabel(null).reason, "no CIK");
  assert.equal(formLabel([]).reason, "no stored list");
  assert.equal(formLabel([f("8-K", "2025-03-07", "1.01,3.02")]).reason, "no listing prospectus");
  assert.equal(formLabel([f("424B5", "2025-03-05"), f("S-1", "2025-01-01"), f("8-K", "2025-03-07", "1.01,3.02")]).reason, "no listing prospectus", "a shelf supplement is not a listing");
  assert.equal(formLabel([f("S-1", "2025-04-01"), ...LISTING.slice(1)]).reason, "no registration before it");
  assert.equal(formLabel([f("S-1", "2025-02-03"), f("424B4", "2025-03-05"), f("8-K/A", "2025-03-07", "1.01,3.02")]).label, null, "an amended 8-K is not read");
  assert.equal(formLabel([f("8-K/A", "2025-03-07", "2.02")]).label, null);
});

/** `n` symbols of each half with a prefix, so every fixture fills both halves. */
function symbols(prefix: string, n: number): string[] {
  const out: string[] = [];
  for (const half of ["learn", "held"] as const) for (let i = 0, k = 0; k < n; i++) {
    if (halfOf(`${prefix}${i}`) !== half) continue;
    out.push(`${prefix}${i}`);
    k++;
  }
  return out;
}
const RESULTS = [f("8-K", "2025-05-01", "2.02,9.01")];
const mk = (symbol: string, o: Partial<FormRow>): FormRow => ({ symbol, name: `${symbol} Inc.`, kind: "stock", close: 10.2, ret20: 0.06, verdict: 1, siblings: "", sic: null, revenue: null, filings: RESULTS, ...o });
/** Per half: 60 named blank checks (15 of them under another SIC code), 20 with units only, 90 operating companies. */
function corpus(over: { opUnits?: number; sicWrong?: number; unread?: number } = {}): FormRow[] {
  const rows: FormRow[] = [];
  symbols("NB", 60).forEach((s, i) => rows.push(mk(s, { name: `${s} Acquisition Corp.`, siblings: "uw", ret20: 0.003, filings: LISTING, sic: i % 4 === 0 ? "7372" : "6770" })));
  symbols("UB", 20).forEach((s) => rows.push(mk(s, { name: `${s} Holdings X`, siblings: "u", ret20: 0.002, filings: LISTING, sic: "6770" })));
  symbols("OP", 90).forEach((s, i) => rows.push(mk(s, { sic: i % 90 < (over.sicWrong ?? 0) ? "6770" : "2834", siblings: i % 90 < (over.opUnits ?? 0) ? "u" : "" })));
  symbols("UR", over.unread ?? 0).forEach((s) => rows.push(mk(s, { filings: [] })));
  return rows;
}

test("the gates pass, the rule is chosen on the learn half and judged once on the held-out half", () => {
  const j = judgeForms(corpus());
  assert.deepEqual([j.corpus, j.labelled.all, j.labelled.learn.blank, j.labelled.held.operating], [340, 340, 80, 90]);
  assert.deepEqual([j.gates.G1, j.gates.G2, j.gates.G3, j.gates.sicAgreeLearn], [true, true, true, 1]);
  assert.equal(j.judged, true);
  assert.equal(j.chosen, "widen-unit");
  assert.equal(j.cleared, true, j.verdict);
  assert.match(j.verdict, /^cleared: widen-unit on the held-out half is right on 80 of 80 marked rows \(precision 1\.000\), 20 more blank checks than the name rule$/);
  // The blank checks under another industry's code count for the name rule here (sig15's label counted them against it).
  assert.equal(j.scores!.learn.name.precision, 1);
  assert.equal(j.againstSic.both!.sicOther.blank, 30);
});

test("operating companies with units sink the wider rule: the bar is sig15's 0.95, not lowered", () => {
  const j = judgeForms(corpus({ opUnits: 20 }));
  assert.equal(j.judged, true);
  assert.ok((j.scores!.learn["widen-unit"].precision ?? 1) < 0.95);
  assert.equal(j.chosen, "widen-unit-flat", "the flat move leaves them out");
  assert.equal(j.errors!.falsePositives["widen-unit"]!.length, 40);
});

test("a failed gate prints counts only: no score, no error list, no held-out agreement", () => {
  const sealed = (rows: FormRow[], why: RegExp) => {
    const j = judgeForms(rows);
    assert.match(j.verdict, why);
    assert.deepEqual([j.judged, j.cleared, j.chosen, j.scores, j.errors, j.againstSic.both], [false, false, null, null, null, null]);
  };
  sealed(corpus({ unread: 10 }), /^not judged yet \(G1\): 340 of 360 companies with a CIK have a stored filing list \(94\.4%\)/);
  sealed(corpus().slice(0, 299), /^not judged yet \(G2\)/);
  // 300 rows and more, but too few operating companies in each half.
  sealed([...corpus().filter((r) => !r.symbol.startsWith("OP")), ...symbols("ZB", 40).map((s) => mk(s, { filings: LISTING, sic: "6770" })), ...symbols("ZO", 49).map((s) => mk(s, {}))], /^not judged yet \(G2\): 338 labelled rows/);
  sealed(corpus({ sicWrong: 10 }), /^not judged, for good \(G3\): 86\.7% of the learn rows/);
  assert.deepEqual([GATES.coverage, GATES.labelled, GATES.perLabelPerHalf, GATES.sicAgree], [0.95, 300, 50, 0.9]);
});

test("the label never sees the name, the price, the directory or the SIC code", () => {
  const src = readFileSync(new URL("./form-label.ts", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("export function formLabel"), src.indexOf("export type FormRow"));
  assert.doesNotMatch(body, /\b(name|close|siblings|sic|ret20|revenue)\b/);
  const reg = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, string>> }).entries.find((e) => e.id === FORM_LABEL_ID)!;
  assert.match(reg.label, /2\.02 \(results of operations\) or 5\.06/);
  assert.match(reg.gates, /at least 95%.*at least 300 labelled rows, with at least 50 of each label in each half.*at least 90% read blank check/s);
});

type Sql = Awaited<ReturnType<typeof migratedDb>>;
async function listing(sql: Sql, symbol: string, name: string, cik: string | null, filings: Filing[]) {
  const cols = (await sql.query(`select column_name as c, data_type as t from information_schema.columns where table_name = 'screener_rows' and is_nullable = 'NO' and column_default is null`)) as unknown as Array<{ c: string; t: string }>;
  const want = new Map<string, unknown>([["symbol", symbol], ["name", name], ["close", 10.3], ["kind", "stock"], ["day", "2026-12-24"], ["ret20", 0.004], ["verdict", 1]]);
  const all = [...new Set([...cols.map((x) => x.c), ...want.keys()])];
  const val = (c: string) => (want.has(c) ? want.get(c) : /bool/.test(cols.find((x) => x.c === c)?.t ?? "") ? false : /char|text/.test(cols.find((x) => x.c === c)?.t ?? "") ? "" : 0);
  await sql.query(`insert into screener_rows (${all.join(", ")}) values (${all.map((_, i) => `$${i + 1}`).join(", ")})`, all.map(val));
  if (!cik) return;
  await sql.query(`insert into securities (security_id, kind, name, exchange, cik, first_seen, last_seen) values ($1, 's', $2, 'Q', $3, '2026-01-01', '2026-12-24')`, [`US-${symbol}`, name, cik]);
  await sql.query(`insert into security_ids (security_id, scheme, value, valid_from) values ($1, 'yahoo', $2, '2019-01-01')`, [`US-${symbol}`, symbol]);
  for (const [i, x] of filings.entries()) await sql.query(`insert into sec_filings (cik, accession, form, filed, items) values ($1, $2, $3, $4::date, $5)`, [cik, `${cik.padStart(10, "0")}-25-${String(i).padStart(6, "0")}`, x.form, x.filed, x.items]);
}

test("step=corpus-forms: labels from sec_filings by CIK; under the gates the held-out half is neither listed nor scored; store reads only", async () => {
  const sql = await migratedDb();
  const { runSig12 } = await import("../sig12/checks.server.ts");
  const rows: Array<[string, string, string | null, Filing[]]> = [
    ["SBXE", "SilverBox Corp V", "1900001", LISTING], ["EVC", "Entravision Communications Corporation", "1109116", RESULTS],
    ["TENK", "Ten K Only Inc.", "1900002", [f("10-K", "2025-03-01")]], ["NOLIST", "No List Inc.", "1900003", []], ["NOCIK", "No Cik Corp", null, []],
  ];
  for (const r of rows) await listing(sql, ...r);
  const none = (() => Promise.reject(new Error("the store was asked outside the window"))) as unknown as Sql;
  assert.deepEqual(await runSig12(none, new URLSearchParams("step=corpus-forms"), new Date("2026-01-05T18:10:00Z")), { ok: false, error: "outside the database window (minutes 0 to 9 and 30 to 39)" });
  const r = (await runSig12(sql, new URLSearchParams("step=corpus-forms"), new Date("2026-01-05T18:39:59Z"))) as { ok: boolean; registerId: string; corpus: number; withCik: number; withList: number; reasons: Record<string, number>; judged: boolean; scores: unknown; rows: unknown[][]; listedHalves: string };
  assert.equal(r.ok, true);
  assert.equal(r.registerId, FORM_LABEL_ID);
  assert.deepEqual([r.corpus, r.withCik, r.withList], [5, 4, 3], "a company with only a 10-K has a list; one with no stored row has none");
  assert.deepEqual(r.reasons, { "listing pattern": 1, "results 8-K": 1, "no listing prospectus": 1, "no stored list": 1, "no CIK": 1 });
  assert.deepEqual([r.judged, r.scores], [false, null]);
  assert.match(r.listedHalves, /^learn only/);
  assert.deepEqual(r.rows.map((x) => x[0]).sort(), rows.map((x) => x[0]).filter((s) => halfOf(s) === "learn").sort());
  assert.ok(r.rows.length < 5, "at least one fixture row is in the held-out half");
  for (const file of ["./form-corpus.server.ts", "./form-label.ts"]) assert.doesNotMatch(readFileSync(new URL(file, import.meta.url), "utf8"), /\b(insert|update|delete)\s+(into|from)?\s*\w|\bfetch\(/i);
});
