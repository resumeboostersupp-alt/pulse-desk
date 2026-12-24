// weak6 (W6, 2026-12-24): which tests a builder must run for the files its branch changed. The briefs ask for "every
// test that imports or greps a file you change", but no tool listed them, and a builder picked them by memory. The one
// red CI run since weak4 (audit18 08:49Z) was data-status/registry.test.ts: it reads every file in migrations/ by
// listing the folder, so no test named the new migration 0353, and the builder never ran it. This finds, for each
// changed file, the tests that name it (its path, its file name, or its import stem) and the tests that list its
// folder (a readdir of a path ending in that folder's name). Pure: text in, lists out; scripts/related-tests.mjs reads
// the files and git.

/** A test file, by the repo's conventions (src *.test.ts(x) and scripts/*.test.mjs). */
export const isTestFile = (f) => /\.test\.(ts|tsx|mts|mjs)$/.test(f) && !f.startsWith("node_modules/");

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The ways a test can name a changed file: its repo path, its file name (as a string or import), and its import stem
 * ("./foo", "@/lib/foo", "../foo.ts" for src/lib/foo.ts). A stem shorter than 4 characters ("db", "kv") is only
 * matched as an import path ending, never as a bare word, so short names do not drag in every test.
 */
export function namePatterns(file) {
  const parts = file.split("/");
  const name = parts[parts.length - 1];
  const stem = name.replace(/\.(d\.)?(ts|tsx|mts|cts|mjs|js|json|sql|css|yml|yaml|md)$/, "");
  const out = [new RegExp(esc(file)), new RegExp(`["'\`/]${esc(name)}["'\`]`)];
  if (stem !== name) out.push(new RegExp(`["'\`]([.@~][^"'\`]*/)${stem.length < 4 ? "" : "?"}${esc(stem)}(\\.(ts|tsx|mjs|js))?["'\`]`));
  // src/lib/foo/index.ts is imported as ".../foo".
  if (stem === "index" && parts.length > 1) out.push(new RegExp(`/${esc(parts[parts.length - 2])}["'\`]`));
  return out;
}

/**
 * Whether a test lists the changed file's folder: it calls readdir (or a glob) and has a string path ending in the
 * folder's name ("../../../migrations/", "migrations", ".github/workflows"). Only folders below the repo root count; a
 * root file is named or not at all.
 */
export function listsFolderOf(file, text) {
  const parts = file.split("/");
  if (parts.length < 2) return false;
  if (!/\breaddir(Sync)?\b|\bglob(Sync)?\b|\bopendir(Sync)?\b/.test(text)) return false;
  const dir = parts.slice(0, -1).join("/");
  const last = parts[parts.length - 2];
  return new RegExp(`["'\`]([^"'\`]*/)?${esc(dir)}/?["'\`]`).test(text) || new RegExp(`["'\`]([^"'\`]*/)?${esc(last)}/?["'\`]`).test(text);
}

/**
 * For each changed file, the tests that name it or list its folder; a changed test is its own related test. `tests` is
 * a list of { file, text }. Returns { byFile: Map<file, test[]>, all: test[] } (sorted, each test once).
 */
export function relatedTests(changed, tests) {
  const byFile = new Map();
  const all = new Set();
  for (const file of changed) {
    const hits = new Set();
    if (isTestFile(file)) hits.add(file);
    const pats = namePatterns(file);
    for (const t of tests) {
      if (t.file === file) continue;
      if (pats.some((p) => p.test(t.text)) || listsFolderOf(file, t.text)) hits.add(t.file);
    }
    const list = [...hits].sort();
    byFile.set(file, list);
    for (const h of list) all.add(h);
  }
  return { byFile, all: [...all].sort() };
}

/**
 * One hop further (weak6): the source files (not tests) that import a changed file, so their tests count too. weak6's
 * own change showed the need: weak5/story-ticks.test.ts reads weak3/stance-ticks.ts only through story-ticks.server.ts.
 * `sources` is a list of { file, text } of non-test source files. Returns the importers, sorted, each once.
 */
export function importersOf(changed, sources) {
  const out = new Set();
  const code = changed.filter((f) => /\.(ts|tsx|mts|mjs)$/.test(f) && !isTestFile(f));
  for (const file of code) {
    const name = file.split("/").pop();
    const stem = name.replace(/\.(ts|tsx|mts|mjs)$/, "");
    // An import or a dynamic import of a path ending in the file's stem (with or without its extension).
    const imp = new RegExp(`(?:from\\s*|import\\(\\s*)["'][^"']*/${esc(stem)}(?:\\.(?:ts|tsx|mjs|js))?["']`);
    for (const s of sources) if (s.file !== file && !isTestFile(s.file) && imp.test(s.text)) out.add(s.file);
  }
  for (const f of changed) out.delete(f);
  return [...out].sort();
}

/** The changed files among `git diff --name-status` lines (added, changed, renamed, copied; a deleted file still counts). */
export function changedFiles(nameStatus) {
  const out = new Set();
  for (const line of String(nameStatus ?? "").split("\n")) {
    const parts = line.trim().split("\t");
    if (parts.length < 2) continue;
    const file = parts[parts.length - 1];
    if (!file.startsWith("node_modules/")) out.add(file);
  }
  return [...out].sort();
}

/** Batches of at most `size` files, for `node --test` runs that keep the machine's load low. */
export function batches(files, size = 5) {
  const out = [];
  for (let i = 0; i < files.length; i += size) out.push(files.slice(i, i + size));
  return out;
}
