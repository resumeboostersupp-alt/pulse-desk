// A hook is called on every render, never behind ??, && or || (debugall C2, 2026-12-13: eslint's rules-of-hooks found
// usePageView() after ?? in buying-windows.tsx and cheap-context.tsx and after && in ui/windowed-table.tsx). A component
// that skipped the call stopped following the page's view; a hook with state there would crash the page.
//   node --experimental-strip-types --test src/lib/hooks-order.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

test("no use…() hook call sits after ??, && or || in a component", () => {
  const dir = new URL("../components/", import.meta.url);
  const bad: string[] = [];
  for (const f of readdirSync(dir, { recursive: true }).map(String).filter((x) => x.endsWith(".tsx"))) {
    readFileSync(new URL(f, dir), "utf8").split("\n").forEach((line, i) => {
      if (/(\?\?|&&|\|\|)\s*[!(]*\s*use[A-Z]\w*\(/.test(line)) bad.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});
