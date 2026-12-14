// 2026-12-14: the site would not start on Safari before iOS 16.4. A regex literal with a lookbehind ("(?<=" or "(?<!")
// is a syntax error there, and one in a shared browser chunk stopped the whole chunk from loading: the page showed its
// server copy, nothing could be clicked, and "The site was updated: reload" came back after every reload. Browser code
// may not hold such a literal; a `new RegExp(...)` built at run time fails only where it is called.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$|\.server\.tsx?$/.test(n) ? [p] : [];
  });
}

test("no regex literal with a lookbehind in code that can reach the browser", () => {
  const bad: string[] = [];
  for (const f of files("src")) {
    readFileSync(f, "utf8").split("\n").forEach((line, i) => {
      if (/^\s*(\/\/|\*)/.test(line)) return;
      if (/(^|[=(,:!&|?;{}\[\s])\/[^/\s*][^/\n]*\(\?<[=!]/.test(line) && !/RegExp\(/.test(line)) bad.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});
