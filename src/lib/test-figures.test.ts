// The page-sized copy of a results file or register entry: lists are capped with their true length kept, nothing
// unprintable is sent, the size limit holds for the largest file, and only a file the ledger names can be opened.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { cutList, isAmendmentKey, isFlatRow, plainKey, plainNumber, plainValue, registerFields, trimFigures, MAX_BYTES, MAX_ROWS } from "./test-figures.ts";
import { LEDGER } from "./test-ledger.ts";
import { EXTRA_FILES, openableFiles, testDetail } from "./test-figures.server.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const entries = (JSON.parse(readFileSync(`${root}research/register.json`, "utf8")) as { entries: Array<Record<string, unknown>> }).entries;

test("short values are kept as they are", () => {
  const v = { a: 1, b: "x", c: [1, 2, 3], d: { e: null, f: true } };
  assert.deepEqual(trimFigures(v), { figures: v, rowCap: MAX_ROWS, cutHard: false });
});

test("a long list is capped and keeps its true length", () => {
  const { figures } = trimFigures({ rows: Array.from({ length: 500 }, (_, i) => ({ i })) });
  const cut = cutList((figures as { rows: never }).rows);
  assert.equal(cut?.rows.length, 40);
  assert.equal(cut?.total, 500);
});

test("NaN, Infinity, undefined and functions are never sent", () => {
  const { figures } = trimFigures({ a: NaN, b: Infinity, c: undefined, d: () => 1, e: [NaN, undefined] });
  assert.deepEqual(figures, { a: null, b: null, e: [null, null] });
});

test("the size limit holds by cutting lists harder", () => {
  const big = { rows: Array.from({ length: 40 }, () => ({ inner: Array.from({ length: 40 }, () => "x".repeat(200)) })) };
  const out = trimFigures(big);
  assert.ok(JSON.stringify(out.figures).length <= MAX_BYTES);
  assert.equal(out.cutHard, true);
  assert.ok(out.rowCap < 40);
});

test("a depth cap stops the copy", () => {
  let deep: Record<string, unknown> = { end: 1 };
  for (let i = 0; i < 30; i++) deep = { deep };
  assert.match(JSON.stringify(trimFigures(deep).figures), /more detail in the file/);
});

test("a field name is spelled out in plain words", () => {
  assert.equal(plainKey("mustAlsoReport"), "Must also report");
  assert.equal(plainKey("amendment1"), "Amendment 1");
  assert.equal(plainKey("excludedSumBelow80"), "Excluded sum below 80");
  assert.equal(plainKey("crowd_brier-se"), "Crowd brier se");
  assert.equal(plainKey(""), "–");
});

test("numbers are rounded for reading and nothing prints as NaN or undefined", () => {
  assert.equal(plainNumber(2026), "2026");
  assert.equal(plainNumber(123456), "123,456");
  assert.equal(plainNumber(0.123456), "0.1235");
  assert.equal(plainNumber(-3.994), "-3.994");
  assert.equal(plainNumber(NaN), "–");
  assert.equal(plainValue(null), "–");
  assert.equal(plainValue(undefined), "–");
  assert.equal(plainValue({}), "–");
  assert.equal(plainValue(false), "no");
});

test("flat rows and amendment keys are recognised", () => {
  assert.equal(isFlatRow({ a: 1, b: null, c: "x" }), true);
  assert.equal(isFlatRow({ a: { b: 1 } }), false);
  assert.equal(isFlatRow([]), false);
  assert.equal(isAmendmentKey("amendment2"), true);
  assert.equal(isAmendmentKey("amendedBeforeData"), true);
  assert.equal(isAmendmentKey("forwardAmendment"), true);
  assert.equal(isAmendmentKey("placebo"), false);
});

test("a register entry's fields are all carried, the usual ones first with plain headings", () => {
  const fields = registerFields({ id: "x", registered: "2026-12-02", claim: "c", why: "w", passRule: ["a", "b"], amendment1: { note: "n" }, odd: 3, empty: "", none: null });
  assert.deepEqual(fields.map((f) => f.key), ["passRule", "why", "amendment1", "odd"]);
  assert.equal(fields[0].label, "What passes");
  assert.equal(fields[2].amendment, true);
  assert.equal(fields[3].label, "Odd");
});

test("every field of every real register entry is carried", () => {
  for (const e of entries) {
    const want = Object.keys(e).filter((k) => !["id", "registered", "claim"].includes(k) && e[k] != null && e[k] !== "" && !(Array.isArray(e[k]) && (e[k] as unknown[]).length === 0));
    assert.deepEqual(registerFields(e).map((f) => f.key).sort(), want.sort(), String(e.id));
  }
});

test("every results file the ledger names can be opened", () => {
  const open = new Set(openableFiles());
  for (const [id, src] of Object.entries(LEDGER)) if (src.file) assert.ok(open.has(src.file), `${id}: ${src.file}`);
  for (const extra of Object.values(EXTRA_FILES)) assert.ok(open.has(extra.file));
});

test("every registered test's detail is page-sized and its figures come from its own file", async () => {
  for (const e of entries) {
    const id = String(e.id);
    const d = await testDetail(id, entries);
    assert.ok(d, id);
    const src = LEDGER[id];
    assert.equal(d.file, src?.file ?? null, id);
    if (src?.file) assert.notEqual(d.figures, null, `${id}: figures`);
    else assert.equal(d.figures, null, id);
    assert.ok(JSON.stringify(d.figures).length <= MAX_BYTES, `${id}: ${JSON.stringify(d.figures).length}`);
    assert.ok(!/NaN|undefined|\[object Object\]/.test(JSON.stringify(d)), id);
  }
});

test("the code check is shown, and an id that is not known is refused", async () => {
  assert.notEqual((await testDetail("check:picks", entries))?.figures, null);
  assert.equal(await testDetail("../../package.json", entries), null);
  assert.equal(await testDetail("constructor", entries), null);
  assert.equal(await testDetail("", entries), null);
});
