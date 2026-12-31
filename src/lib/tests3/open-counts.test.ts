// tests3: the NFL pages show how many games an open test has graded, never how it is doing so far.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { clvLine } from "../nfl-clv.ts";

const dir = fileURLToPath(new URL("../../components/", import.meta.url));
const SCORE = /\.(modelLogLoss|anchoredLogLoss|marketLogLoss|modelBrier|anchoredBrier|marketBrier)\b|(anchoredForward|\baf)\??\.bands/g;
export const scores = (text: string): string[] => text.match(SCORE) ?? [];

test("no NFL component prints an open test's running score", () => {
  const files = readdirSync(dir).filter((f) => /^nfl-.*\.tsx$/.test(f));
  assert.ok(files.includes("nfl-desk.tsx"));
  for (const f of files) assert.deepEqual(scores(readFileSync(dir + f, "utf8")), [], f);
  assert.equal(scores("${num(af.anchoredLogLoss, 3)} {view.anchoredForward.bands.map(").length, 2, "the check can fail");
});

test("the closing-line sentence gives counts only", () => {
  const line = clvLine({ joined: 30, leaned: 12, toward: 9, against: 2, unmoved: 1, mean: 0.0123, t: 2.5, weeks: 4 } as Parameters<typeof clvLine>[0]);
  assert.match(line, /in 12 of 30 games/);
  assert.doesNotMatch(line, /1\.23|2\.5|\b9\b|toward/);
});
