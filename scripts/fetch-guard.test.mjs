// audit15 (test hygiene, standing rule 2026-12-23): no new test may import an outside reader without a fake network.
// audit14 found a test whose first read ran before its fake fetch was in place, so it may have reached Kalshi from a
// builder's Mac. Two guards, repo-wide:
//   1. scripts/no-real-fetch.mjs, a preload that makes any request to a host other than this machine throw (used by
//      the audit15 suite's children; any builder can run tests with NODE_OPTIONS="--import ./scripts/no-real-fetch.mjs");
//   2. this file: a src test that imports a module calling fetch (a reader) must replace fetch (globalThis.fetch = …,
//      mock.method(globalThis, "fetch"), an injected fetch or getter) or load the preload. The 50 tests that did not on
//      2026-12-23 import the preload first since audit16; KNOWN is empty and may never grow.
// Static, no network, a second or so.
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

/**
 * Tests that imported a reader without a fake network on 2026-12-23 (50 then). audit16 gave every one the guard as
 * its first import (import ".../scripts/no-real-fetch.mjs"), so the list is empty; it may never grow.
 */
export const KNOWN = [];

const STUBBED = /globalThis\.fetch\s*=|mock\.method\(\s*globalThis\s*,\s*["']fetch|no-real-fetch|fetchImpl|fetcher|\bget\s*:|\bfetch\s*:|\bfetch\s*=/;

/** Test files that import a reader (a src module whose code calls fetch) and set up no fake network. */
export function unguardedTests(files, read) {
  const src = new Map(files.map((f) => [f, read(f)]));
  const reader = new Set([...src].filter(([f, s]) => !/\.test\.tsx?$/.test(f) && /\bfetch\s*\(/.test(s.replace(/\/\/.*$/gm, ""))).map(([f]) => f));
  const resolve = (from, spec) => {
    const base = spec.startsWith("@/") ? `src/${spec.slice(2)}` : spec.startsWith(".") ? path.posix.join(path.posix.dirname(from), spec) : null;
    if (!base) return null;
    for (const c of [base, `${base}.ts`, `${base}.tsx`, base.replace(/\.js$/, ".ts"), `${base}/index.ts`]) if (src.has(c)) return c;
    return null;
  };
  const out = [];
  for (const t of files.filter((f) => /\.test\.tsx?$/.test(f))) {
    const s = src.get(t);
    const hits = [...s.matchAll(/(?:from\s+|import\s*\(\s*)["']([^"']+)["']/g)].map((m) => resolve(t, m[1])).filter((r) => r && reader.has(r));
    if (hits.length && !STUBBED.test(s)) out.push(t);
  }
  return out;
}

const listed = () => execSync("git ls-files 'src/*.ts' 'src/*.tsx'", { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);

test("no new test imports an outside reader without a fake network", () => {
  const files = listed();
  assert.ok(files.length > 500, "the file list is not empty");
  const bad = unguardedTests(files, (f) => readFileSync(path.join(root, f), "utf8"));
  const fresh = bad.filter((f) => !KNOWN.includes(f));
  assert.deepEqual(fresh, [], `these tests import a reader and replace no fetch; give each a fake network (globalThis.fetch = …) or run them under scripts/no-real-fetch.mjs:\n${fresh.join("\n")}`);
});

test("the known list only shrinks: every entry is still a test file", () => {
  const files = new Set(listed());
  assert.deepEqual(KNOWN.filter((f) => !files.has(f)), [], "remove deleted tests from KNOWN");
});

test("the guard's own rule on made-up files: a reader import with no fake fetch is named; a stubbed one is not", () => {
  const fake = {
    "src/lib/r.ts": "export async function read() { return fetch('https://example.invalid/x'); }",
    "src/lib/pure.ts": "export const one = 1;",
    "src/lib/a.test.ts": "import { read } from './r.ts';",
    "src/lib/b.test.ts": "import { read } from '@/lib/r';\nglobalThis.fetch = async () => { throw new Error('no'); };",
    "src/lib/c.test.ts": "import { one } from './pure.ts';",
  };
  assert.deepEqual(unguardedTests(Object.keys(fake), (f) => fake[f]), ["src/lib/a.test.ts"]);
});

test("the preload refuses an outside request without sending it and lets this machine through", async () => {
  const before = globalThis.fetch;
  const { guardedFetch, refusedByGuard } = await import("./no-real-fetch.mjs");
  try {
    await assert.rejects(guardedFetch("https://example.invalid/never-sent"), /no-real-fetch: a test tried to reach example\.invalid/);
    assert.equal(refusedByGuard.at(-1), "example.invalid");
  } finally {
    globalThis.fetch = before;
  }
});
