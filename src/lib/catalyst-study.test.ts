// The event study's record as the page reads it (src/lib/catalyst-study.ts) against the generated results file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { afterWords, bucketOf, cellFor, recordWords, studyKindOf, studyRows, NO_HISTORY, MIN_SHOWN } from "./catalyst-study.ts";
import { catalystStudy } from "./catalyst-study-results.ts";

test("only earnings has a record; beat and miss map to their own rows", () => {
  assert.equal(studyKindOf("earnings", "beat"), "beat");
  assert.equal(studyKindOf("earnings", "miss"), "miss");
  assert.equal(studyKindOf("earnings", "report"), "any");
  assert.equal(studyKindOf("fda", "approval"), null);
  assert.ok(NO_HISTORY.includes("FDA decision"));
  assert.ok(!NO_HISTORY.includes("Earnings report"));
});

test("buckets: dollar volume first, price second, nothing when neither is known", () => {
  assert.deepEqual(bucketOf({ dollarVolume: 5e6, price: 3 }), { kind: "dollar volume", label: "$1M-$10M" });
  assert.deepEqual(bucketOf({ price: 3 }), { kind: "price", label: "under $10" });
  assert.equal(bucketOf({}), null);
  assert.ok(cellFor("any", { kind: "price", label: "under $10" }));
});

test("a record line says N, the share of 25% moves against an ordinary day, and that it is not a direction call", () => {
  const r = recordWords("earnings", "report", { price: 4 });
  const cell = catalystStudy.cells.find((c) => c.type === "any" && c.bucket === "under $10")!;
  assert.match(r.long, new RegExp(cell.figures.n.toLocaleString("en-US")));
  assert.match(r.long, /an ordinary two sessions for stocks this size/);
  assert.match(r.long, /not a direction call/);
  assert.match(r.long, /Survivors only/);
  assert.ok(r.short);
});

test("a type with no stored history says so instead of a number", () => {
  const r = recordWords("offering", "atm");
  assert.equal(r.short, null);
  assert.match(r.long, /No dated history/);
});

test("a thin cell says too few", () => {
  const thin = catalystStudy.cells.find((c) => c.figures.n > 0 && c.figures.n < MIN_SHOWN);
  if (!thin) return;
  const ctx = thin.bucketKind === "price" ? { price: thin.bucket === "under $10" ? 5 : 50 } : { dollarVolume: { "under $1M a day": 5e5, "$1M-$10M": 5e6, "$10M-$100M": 5e7, "$100M+": 5e8 }[thin.bucket] };
  const r = recordWords("earnings", thin.type === "any" ? "report" : thin.type, ctx);
  assert.match(r.long, /too few/);
});

test("the table puts thin cells last and ranks the rest by the chance of a 25% move", () => {
  const rows = studyRows();
  const firstThin = rows.findIndex((r) => r.tooFew);
  if (firstThin >= 0) assert.ok(rows.slice(firstThin).every((r) => r.tooFew));
  const solid = rows.filter((r) => !r.tooFew);
  for (let i = 1; i < solid.length; i++) assert.ok((solid[i - 1].share25 ?? 0) >= (solid[i].share25 ?? 0));
});

test("after-the-news words name the test and its verdict, and say nothing under 10%", () => {
  assert.equal(afterWords(0.05), null);
  assert.match(afterWords(0.2) ?? "", /2026-12-13-catalysts4-after-the-news/);
  assert.match(afterWords(-0.2) ?? "", /betting against/);
});
