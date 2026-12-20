// tabs12 (2026-12-20): the most-opened tabs. Checks read from the components' source (the repository's tests run without
// a browser); the live check measures the effect on the deployed build.
//   node --experimental-strip-types --test src/lib/tabs12.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (f: string) => readFileSync(new URL(`../components/${f}`, import.meta.url), "utf8");

test("a market page holds the Signals firing line before its market is picked (it was drawn after, 74 px under it moved)", () => {
  const desk = src("desk.tsx");
  assert.match(desk, /tab === "markets" && !selected && board === null && !boardError \? \(\s*\/\/[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*<section aria-label="Signals firing" className="card mb-4" data-strip-hold>/);
});
