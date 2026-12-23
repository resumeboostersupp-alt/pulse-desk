// weak3 (W5, 2026-12-23): a test about a results file must pass both before and after the file is scored. The
// stance-variants test asserted `assert.equal(f.weak1FastHistory, null)` unconditionally and went red the moment the
// integrator wrote the score (fixed on main in 87d463a7, which reads each variant's state first). This repo check finds
// any test that asserts a results-file export is null without first asking whether it is still null.
// Results files: every file src/lib/results-files.ts lists, plus every *-results.ts / results.ts under src/lib (a file
// holding a not-yet-scored answer is not listed until its score is written). An assertion is state-aware when one of
// the 8 lines before it is an `if` (or a ternary) that tests the same export against null.
// Expected answer, written first: no unaware assertion on main; the pre-fix stance-variants test is flagged twice.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

function walk(dir: string, keep: (p: string) => boolean, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, keep, out);
    else if (keep(p)) out.push(p);
  }
  return out;
}

/** The results modules (repo-relative path, without extension) and the names each exports. */
export function resultsModules(root = ROOT): Map<string, string[]> {
  const listed = [...readFileSync(join(root, "src/lib/results-files.ts"), "utf8").matchAll(/"(src\/lib\/[^"]+\.ts)": \(\)/g)].map((m) => m[1]);
  const named = walk(join(root, "src/lib"), (p) => /(^|[/-])results\.ts$/.test(p)).map((p) => relative(root, p));
  const out = new Map<string, string[]>();
  for (const rel of new Set([...listed, ...named])) {
    let text = "";
    try {
      text = readFileSync(join(root, rel), "utf8");
    } catch {
      continue;
    }
    const names = [...text.matchAll(/^export const (\w+)/gm)].map((m) => m[1]);
    if (names.length) out.set(rel.replace(/\.ts$/, ""), names);
  }
  return out;
}

export type Unaware = { line: number; name: string; text: string };

/**
 * The null assertions on a results export in one test file's text that do not first ask whether it is still null.
 * `importsOf` gives the export names of the results modules this file imports.
 */
export function unawareNullAsserts(text: string, names: readonly string[]): Unaware[] {
  if (!names.length) return [];
  const lines = text.split("\n");
  const out: Unaware[] = [];
  const alt = names.map((n) => n.replace(/\$/g, "\\$")).join("|");
  const assertRe = new RegExp(`assert\\.(?:equal|strictEqual|deepEqual|deepStrictEqual)\\(\\s*(?:[\\w$]+(?:\\?)?\\.)*(${alt})\\s*,\\s*null\\s*[,)]|assert\\.ok\\(\\s*(?:[\\w$]+(?:\\?)?\\.)*(${alt})\\s*===?\\s*null\\s*[,)]`);
  for (let i = 0; i < lines.length; i++) {
    const m = assertRe.exec(lines[i]);
    if (!m) continue;
    const name = m[1] ?? m[2];
    const nameRe = new RegExp(`\\b${name.replace(/\$/g, "\\$")}\\b`);
    // A line that tests this export against null inside an if or a ternary.
    const guards = (l: string) => nameRe.test(l) && /(==|!=)=?\s*null\b|\bnull\s*(==|!=)/.test(l) && /\bif\s*\(|\?\s/.test(l) && !/assert\./.test(l);
    if (lines.slice(Math.max(0, i - 8), i).some(guards)) continue;
    out.push({ line: i + 1, name, text: lines[i].trim() });
  }
  return out;
}

/** The export names of the results modules a test file imports (static or dynamic, by its relative path). */
export function importedResultNames(file: string, text: string, modules: Map<string, string[]>, root = ROOT): string[] {
  const names: string[] = [];
  for (const m of text.matchAll(/(?:from\s+|import\(\s*)["'](\.{1,2}\/[^"']+|@\/[^"']+)["']/g)) {
    const spec = m[1];
    const abs = spec.startsWith("@/") ? join(root, "src", spec.slice(2)) : join(file, "..", spec);
    const rel = relative(root, abs).replace(/\.(ts|mjs|js)$/, "");
    names.push(...(modules.get(rel) ?? []));
  }
  return [...new Set(names)];
}

test("no test asserts a results-file export is null without first asking whether it is still null", () => {
  const modules = resultsModules();
  assert.ok(modules.size > 100, `results modules found: ${modules.size}`);
  const tests = [...walk(join(ROOT, "src"), (p) => /\.test\.(ts|mjs)$/.test(p)), ...walk(join(ROOT, "scripts"), (p) => /\.test\.mjs$/.test(p))];
  assert.ok(tests.length > 100, `test files found: ${tests.length}`);
  const found: string[] = [];
  for (const file of tests) {
    const text = readFileSync(file, "utf8");
    if (!/null/.test(text)) continue;
    for (const u of unawareNullAsserts(text, importedResultNames(file, text, modules))) found.push(`${relative(ROOT, file)}:${u.line} ${u.text}`);
  }
  assert.deepEqual(found, [], `assert the state first (if (f.X == null) … else …), as scripts/stance-variants-results.test.mjs does:\n${found.join("\n")}`);
});

test("positive control: the stance-variants test as it was before 87d463a7 is flagged on both of its null lines", () => {
  const before = [
    'test("until scored, the file is null", async () => {',
    '  const f = await import("../src/lib/weak2/stance-variants-results.ts").catch(() => null);',
    "  if (f) {",
    "    assert.equal(f.weak1FastHistory, null);",
    "    assert.equal(f.weak2MakerHistory, null);",
    "  }",
  ].join("\n");
  const modules = resultsModules();
  const names = importedResultNames(join(ROOT, "scripts/x.test.mjs"), before, modules);
  assert.deepEqual(names.sort(), ["weak1FastHistory", "weak2MakerHistory"]);
  assert.deepEqual(unawareNullAsserts(before, names).map((u) => [u.line, u.name]), [[4, "weak1FastHistory"], [5, "weak2MakerHistory"]]);
});

test("the state-aware forms pass: an if on the export's null, a ternary, and an import of something else", () => {
  const names = ["bets14Forward"];
  assert.deepEqual(unawareNullAsserts("if (f.bets14Forward == null) {\n  assert.equal(f.bets14Forward, null);\n} else assert.ok(f.bets14Forward.verdict);", names), []);
  assert.deepEqual(unawareNullAsserts("const x = f.bets14Forward === null ? 1 : 2;\nassert.equal(f.bets14Forward, null);", names), []);
  assert.deepEqual(unawareNullAsserts("assert.equal(other.thing, null);", names), []);
  assert.equal(unawareNullAsserts("assert.ok(r.bets14Forward === null);", names).length, 1);
  assert.equal(unawareNullAsserts("assert.strictEqual(bets14Forward, null, 'not yet');", names).length, 1);
});
