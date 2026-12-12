// The model audit's data: every row points at real register entries, the markdown file is what the data prints, and
// a card's line can never read as a call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AUDIT_DATE, MODEL_AUDIT, UNREAD_FEATURES, auditCounts, auditMarkdown, knownWeaknessesLine } from "./model-audit.ts";
import { FEATURES } from "./store/features.ts";
import { ENSEMBLE_FORWARD_V2_ID } from "./swing2-v2.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("every row names register entries that exist, and each weakness is complete", () => {
  const ids = new Set((JSON.parse(read("../../research/register.json")) as { entries: Array<{ id: string }> }).entries.map((e) => e.id));
  const seen = new Set<string>();
  for (const r of MODEL_AUDIT) {
    assert.ok(!seen.has(r.id), `${r.id} once`);
    seen.add(r.id);
    assert.ok(r.registerIds.length > 0, `${r.id} has a verdict to point at`);
    for (const id of r.registerIds) assert.ok(ids.has(id), `${r.id}: ${id} is in the register`);
    if (r.upgrade) assert.ok(ids.has(r.upgrade.registerId), `${r.id}: the fixed version is registered`);
    assert.ok(r.weaknesses.length > 0);
    for (const w of r.weaknesses) for (const k of ["text", "evidence", "fix", "checked"] as const) assert.ok(w[k].trim().length > 10 || k === "checked", `${r.id}: ${k}`);
  }
  assert.equal(MODEL_AUDIT.find((r) => r.id === "swing2")?.upgrade?.registerId, ENSEMBLE_FORWARD_V2_ID);
});

test("the markdown file is exactly what the data prints (edit the data, then run scripts/model-audit-md.mjs)", () => {
  assert.equal(read("../../research/model-audit-2026-12-08.md"), auditMarkdown());
  const c = auditCounts();
  assert.equal(c.models, MODEL_AUDIT.length);
  assert.ok(c.checkedNow > 0 && c.checkedNow < c.weaknesses, "says which rows were examined now and which are carried");
  assert.ok(MODEL_AUDIT.some((r) => r.weaknesses.some((w) => w.checked === AUDIT_DATE)));
});

test("every stored feature has a place to be tried next, once", () => {
  const listed = UNREAD_FEATURES.flatMap((f) => f.features);
  assert.deepEqual([...listed].sort(), FEATURES.map((f) => f.id).sort());
  for (const f of UNREAD_FEATURES) for (const id of f.features) assert.equal(FEATURES.find((x) => x.id === id)?.signal, f.signal, id);
});

test("a card's line: most severe first, plain words, never advice; nothing for an unknown model", () => {
  const line = knownWeaknessesLine("swing2")!;
  assert.match(line, /^Known weaknesses: Stocks pinned in a tiny range/);
  assert.match(line, /\(2 more in the model audit\.\)$/);
  assert.equal(knownWeaknessesLine("no-such-model"), null);
  for (const r of MODEL_AUDIT) {
    const l = knownWeaknessesLine(r.id)!;
    assert.doesNotMatch(l, /\b(buy|sell) (it|this|these|now)\b|you should/i, r.id);
    assert.doesNotMatch(l, /[—]/, "no long dashes");
  }
});
