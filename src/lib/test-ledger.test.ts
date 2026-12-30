// The ledger of registered tests stays true: every register entry has a mapping, every mapped results file still
// carries the fields the mapping reads, and every verdict is one of the fixed categories, read from the file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LEDGER, VERDICTS, claimLine, fromPass, fromUnits, partsOf, valuesAt, verdictFor, type RegisterEntry } from "./test-ledger.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const register = (JSON.parse(readFileSync(`${root}research/register.json`, "utf8")) as { entries: RegisterEntry[] }).entries.filter((e) => typeof e?.id === "string");

test("every register entry has a ledger mapping", () => {
  const missing = register.map((e) => e.id).filter((id) => !LEDGER[id]);
  assert.deepEqual(missing, [], `register ids with no mapping in src/lib/test-ledger.ts: ${missing.join(", ")}`);
});

test("the ledger maps nothing that is not in the register", () => {
  const ids = new Set(register.map((e) => e.id));
  assert.deepEqual(Object.keys(LEDGER).filter((id) => !ids.has(id)), []);
});

test("every mapped results file exists and carries every field its mapping reads", async () => {
  for (const [id, src] of Object.entries(LEDGER)) {
    if (!src.file) {
      assert.equal(src.fields.length, 0, `${id} reads fields but names no file`);
      continue;
    }
    assert.ok(src.exportName, `${id} names a file but no export`);
    const mod = (await import(`${root}${src.file}`)) as Record<string, unknown>;
    const data = mod[src.exportName!];
    assert.ok(data && typeof data === "object", `${src.file} has no export ${src.exportName}`);
    assert.ok(src.fields.includes("registerId"), `${id}'s mapping does not check the file's registerId`);
    for (const path of src.fields) {
      const values = valuesAt(data, path);
      assert.ok(values.length > 0 && values.every((v) => v !== undefined), `${src.file} (${src.exportName}) lacks ${path}, which the mapping for ${id} reads`);
    }
  }
});

test("every register entry reads a settled verdict from its own file", async () => {
  for (const e of register) {
    const out = await verdictFor(e.id, register);
    assert.ok(VERDICTS.includes(out.verdict), `${e.id}: unknown verdict ${out.verdict}`);
    assert.notEqual(out.verdict, "see results file", `${e.id} could not be settled from its results file (or the file names another test)`);
    if (out.verdict === "passed in part") {
      assert.ok(out.parts && out.parts.passed.length > 0 && out.parts.not.length > 0, `${e.id} passed in part but does not say which part`);
    }
  }
});

test("the cross-asset verdicts follow their files' own per-part verdicts", async () => {
  const swing = await verdictFor("2026-12-02-swing-size-forecast", register);
  const { swingSize } = await import("./swing-size-results.ts");
  assert.equal(swing.verdict, swingSize.cells.every((c) => c.pass) ? "passed" : "passed in part");
  assert.equal(swing.parts?.passed.length, swingSize.cells.filter((c) => c.pass).length);

  const ranges = await verdictFor("2026-12-02-range-calibration", register);
  const { rangeCalibration } = await import("./range-calibration-results.ts");
  assert.equal(ranges.parts?.passed.length, rangeCalibration.cells.filter((c) => c.verdict === "calibrated").length);
  // No stock-fund range is listed as holding.
  assert.ok(!(ranges.parts?.passed ?? []).some((p) => /stock funds/i.test(p)));
  // The long research indexes (the "French" series) are evidence only: glossed as such, never shown by their raw label.
  for (const out of [swing, ranges]) {
    const all = [...(out.parts?.passed ?? []), ...(out.parts?.not ?? []).flatMap((g) => g.items)];
    assert.ok(!all.some((p) => /French/.test(p)), `${out.registerId}: a raw long-index label is shown`);
    assert.ok(all.filter((p) => /research index/.test(p)).every((p) => /evidence only, not a fund/.test(p)));
  }

  for (const id of ["2026-12-02-xasset-swing-within", "2026-12-02-xasset-flip-recal"]) assert.equal((await verdictFor(id, register)).verdict, "void");
  for (const id of ["2026-12-02-xasset-comovement-record", "2026-12-02-archive-calibration-atlas"]) assert.equal((await verdictFor(id, register)).verdict, "descriptive record");
  for (const id of ["2026-12-02-options-implied-swing", "2026-12-02-portfolio-comovement"]) assert.equal((await verdictFor(id, register)).verdict, "did not pass");
  assert.equal((await verdictFor("2026-12-02-outside-forward", register)).verdict, "running");
  for (const id of ["2026-12-01-cheap-yes-forward", "2026-12-02-live-scorecard-tier-test"]) assert.equal((await verdictFor(id, register)).verdict, "did not pass");
  assert.equal((await verdictFor("2026-11-30-pullback-repeat", register)).verdict, "withdrawn");
});

test("an unmapped id, or a file naming another test, shows 'see results file'", async () => {
  assert.equal((await verdictFor("no-such-test", register)).verdict, "see results file");
  // pullback-repeat-results.ts names 2026-11-30-pullback-corrected; read as another id it must not count.
  const saved = LEDGER["2026-11-30-pullback-corrected"];
  LEDGER["x-other"] = saved;
  try {
    assert.equal((await verdictFor("x-other", register)).verdict, "see results file");
  } finally {
    delete LEDGER["x-other"];
  }
});

test("the verdict helpers", () => {
  assert.equal(fromPass("a", true).verdict, "passed");
  assert.equal(fromPass("a", false, "Too few to tell: 2 episodes").verdict, "too few to tell");
  assert.equal(fromPass("a", false, "no pass").verdict, "did not pass");
  assert.equal(fromPass("a", null).verdict, "see results file");
  const u = [
    { label: "A", ok: true, verdict: "passes" },
    { label: "B", ok: false, verdict: "too few to tell" },
    { label: "C", ok: false, verdict: "not seen on early data (smallest detectable 0.1)" },
    { label: "D", ok: false, verdict: "not seen on early data (smallest detectable 0.2)" },
  ];
  assert.deepEqual(partsOf(u), { passed: ["A"], not: [{ verdict: "too few to tell", items: ["B"] }, { verdict: "not seen on early data", items: ["C", "D"] }] });
  assert.equal(fromUnits("a", true, u).verdict, "passed in part");
  assert.equal(fromUnits("a", true, [u[0]]).verdict, "passed");
  assert.equal(fromUnits("a", false, u).verdict, "did not pass");
  assert.deepEqual(valuesAt({ a: [{ b: 1 }, { b: 2 }] }, "a.*.b"), [1, 2]);
  assert.deepEqual(valuesAt({ a: [{ b: 1 }, {}] }, "a.*.b"), [1, undefined]);
});

test("bug sweep 2026-12-07: the Model tab's one-line claim skips the records' boilerplate, so no two folded rows read the same", () => {
  assert.equal(claimLine("Descriptive only, with no pass or fail. For 14 fixed asset classes: how they move. More."), "For 14 fixed asset classes: how they move.");
  assert.equal(claimLine("A rule picks stocks that rise 2.5% more. Second sentence."), "A rule picks stocks that rise 2.5% more.");
  assert.equal(claimLine("Descriptive only, with no pass or fail."), "Descriptive only, with no pass or fail.");
  const lines = register.map((e) => claimLine(typeof e.claim === "string" ? e.claim : "")).filter((l) => /^Descriptive only, with no pass or fail\.$/.test(l));
  assert.deepEqual(lines, [], "no register entry's line is the bare boilerplate");
});
