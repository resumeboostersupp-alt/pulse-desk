// A node --test reporter (cicd4, 2026-12-20) that writes each test file's time as JSON: the file's own run (process
// start to exit, the file-level "test:complete" node emits) and the sum of its top-level tests. CI's test shards add it
// beside the usual TAP output (scripts/test-shard.mjs, TEST_TIMINGS_DIR), so the shard plan can be balanced by measured
// time (scripts/test-timings.json, scripts/test-timings-update.mjs). It never changes a test's result.
//   node --test --test-reporter=tap --test-reporter-destination=stdout \
//     --test-reporter=./scripts/test-timing-reporter.mjs --test-reporter-destination=timings.json <files>

/** Folds reporter events into { [file]: { fileMs, testsMs, tests, failed } }. Exported for its test. */
export function foldTimings(events) {
  const out = {};
  const row = (f) => (out[f] ??= { fileMs: null, testsMs: 0, tests: 0, failed: 0 });
  for (const e of events) {
    const d = e?.data;
    const file = typeof d?.file === "string" ? d.file : null;
    if (!file || e.type !== "test:complete" || d.nesting !== 0) continue;
    const ms = Number(d.details?.duration_ms);
    if (!Number.isFinite(ms)) continue;
    const r = row(file);
    // The file-level test is named after the file (as given on the command line, relative or absolute).
    if (file === d.name || file.endsWith(`/${d.name}`)) r.fileMs = Math.round(ms);
    else {
      r.testsMs += ms;
      r.tests += 1;
      if (d.details?.passed === false || d.details?.error) r.failed += 1;
    }
  }
  for (const r of Object.values(out)) r.testsMs = Math.round(r.testsMs);
  return out;
}

/** Makes a file path relative to the repository (CI's absolute checkout path is left out). */
export function relFile(file, root = process.cwd()) {
  const f = String(file).split("\\").join("/");
  const r = String(root).split("\\").join("/").replace(/\/+$/, "");
  return f.startsWith(`${r}/`) ? f.slice(r.length + 1) : f.replace(/^\.\//, "");
}

export default async function* timingReporter(source) {
  const events = [];
  for await (const e of source) if (e.type === "test:complete") events.push({ type: e.type, data: { file: e.data.file, name: e.data.name, nesting: e.data.nesting, details: { duration_ms: e.data.details?.duration_ms, passed: e.data.details?.passed, error: e.data.details?.error ? true : undefined } } });
  const folded = foldTimings(events);
  const rel = {};
  for (const [f, r] of Object.entries(folded)) rel[relFile(f)] = r;
  yield `${JSON.stringify(rel)}\n`;
}
