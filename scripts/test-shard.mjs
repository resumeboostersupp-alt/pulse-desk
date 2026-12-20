// One shard of the test script (cicd3, 2026-12-20). CI ran package.json's whole "test" script in one job (21.7 min of
// a 24-min job, run 49 of ci.yml on main 2026-12-20) and then again with the clock ahead; split into TEST_SHARDS
// parallel jobs, each runs every part of the script with node's own --test-shard=<i>/<n> (node assigns each test file
// to exactly one shard), so the same files run, in the same way, in a quarter of the wall time.
//   node scripts/test-shard.mjs <i> <n>          (CI's ci-tests job; exits 1 when any part failed)
// scripts/clock-ahead-run.mjs applies the same shard when TEST_SHARD="<i>/<n>" is set.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The parts of the test script, split on its top-level "&&" (the script has no quotes holding one). */
export const parts = (s) => s.split(/\s+&&\s+/).map((p) => p.trim()).filter(Boolean);

/** A "<i>/<n>" shard, checked: 1 <= i <= n <= 16; null for none or a malformed one. */
export function parseShard(v) {
  const m = /^(\d+)\/(\d+)$/.exec(String(v ?? "").trim());
  if (!m) return null;
  const i = Number(m[1]);
  const n = Number(m[2]);
  return i >= 1 && n >= 1 && i <= n && n <= 16 ? { i, n } : null;
}

/** One part of the script with node's --test-shard added right after its --test flag; unchanged when there is none. */
export function shardCommand(cmd, shard) {
  if (!shard) return cmd;
  let done = false;
  const out = cmd.replace(/(^|\s)--test(?=\s|$)/, (m, pre) => {
    done = true;
    return `${pre}--test --test-shard=${shard.i}/${shard.n}`;
  });
  if (!done) throw new Error(`a test part has no --test flag to shard: ${cmd.slice(0, 80)}`);
  return out;
}

export const testScript = () => JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).scripts.test;

// cicd4 (2026-12-20): node's --test-shard deals files out by their place in the list, so the four shards took 370 to
// 458 s (median of 16 runs) while the slowest file alone took 11 s and most took under 1 s. A part that names its files
// one by one (no glob, no quotes) is now split by measured time instead (scripts/test-timings.json, longest first onto
// the least-loaded shard); every file still runs in exactly one shard (planShards' test). A part with a glob, or no
// timings file, keeps node's own --test-shard.

/** The measured per-file times ({ files: { [path]: ms } }), or null when the file is missing or unreadable. */
export function readTimings(url = new URL("./test-timings.json", import.meta.url)) {
  try {
    const t = JSON.parse(readFileSync(url, "utf8"));
    return t && typeof t.files === "object" && t.files ? t : null;
  } catch {
    return null;
  }
}

/**
 * Expands a word the way sh does for the simple case the test script uses: a `*` in the last path segment only
 * (e.g. src/lib/outside/*.test.ts), matches sorted, dot-files left out; a word with no `*` is itself. null for any
 * other glob shape (the part is then left to node's --test-shard).
 */
export function expandWord(word, root = process.cwd(), list = (dir) => readdirSync(dir)) {
  if (!word.includes("*")) return [word];
  const slash = word.lastIndexOf("/");
  const dir = slash < 0 ? "." : word.slice(0, slash);
  const pat = word.slice(slash + 1);
  if (dir.includes("*") || /[?[\]{}]/.test(word)) return null;
  const re = new RegExp(`^${pat.split("*").map((x) => x.replace(/[.+^${}()|\\]/g, "\\$&")).join("[^/]*")}$`);
  let names;
  try {
    names = list(join(root, dir));
  } catch {
    return null;
  }
  const hits = names.filter((n) => !n.startsWith(".") && re.test(n)).sort();
  return hits.length ? hits.map((n) => (slash < 0 ? n : `${dir}/${n}`)) : null;
}

/** A part's leading words (node and its flags) and its test files (globs expanded, each once), or null when it cannot be split safely. */
export function splitPart(cmd, root = process.cwd(), list) {
  if (/['"?{}[\]$`\\|;<>&()]/.test(cmd)) return null; // quotes or shell syntax: leave it to node
  const words = cmd.trim().split(/\s+/);
  if (words[0] !== "node") return null;
  const at = words.indexOf("--test");
  if (at < 0) return null;
  const rest = words.slice(at + 1);
  if (!rest.length || rest.some((w) => w.startsWith("-"))) return null;
  const files = [];
  for (const w of rest) {
    const got = expandWord(w, root, list);
    if (!got) return null;
    for (const f of got) {
      if (!/\.test\.(?:ts|tsx|mts|mjs|js)$/.test(f)) return null;
      if (!files.includes(f)) files.push(f);
    }
  }
  return { head: words.slice(0, at + 1), files };
}

/**
 * Deals `files` into `n` shards by time: longest first, each onto the shard with the least time so far (ties: the
 * lower shard). A file with no measured time counts as the median measured time (1 s when none is known). Returns n
 * lists, each in the files' original order; together they hold every file exactly once.
 */
export function planShards(files, timesMs, n) {
  const known = files.map((f) => timesMs?.[f]).filter((x) => Number.isFinite(x) && x >= 0).sort((a, b) => a - b);
  const fallback = known.length ? known[Math.floor(known.length / 2)] : 1000;
  const weight = (f) => (Number.isFinite(timesMs?.[f]) && timesMs[f] >= 0 ? timesMs[f] : fallback);
  const order = files.map((f, k) => ({ f, k, w: weight(f) })).sort((a, b) => b.w - a.w || a.f.localeCompare(b.f) || a.k - b.k);
  const load = Array(n).fill(0);
  const out = Array.from({ length: n }, () => []);
  for (const x of order) {
    let best = 0;
    for (let i = 1; i < n; i++) if (load[i] < load[best]) best = i;
    load[best] += x.w;
    out[best].push(x);
  }
  return out.map((list) => list.sort((a, b) => a.k - b.k).map((x) => x.f));
}

/**
 * One shard of one part: balanced by time when the part names its files and timings exist, else node's --test-shard.
 * Returns the command, or null when this shard has no file of the part (the part is skipped: a bare --test would run
 * every test file node can find).
 */
export function balancedCommand(cmd, shard, timings) {
  if (!shard) return cmd;
  const sp = timings ? splitPart(cmd) : null;
  if (!sp) return shardCommand(cmd, shard);
  const mine = planShards(sp.files, timings.files, shard.n)[shard.i - 1];
  return mine.length ? [...sp.head, ...mine].join(" ") : null;
}

/**
 * cicd4: node runs 3 test files at once on CI's 4-CPU runner (its default, CPUs - 1), but 231 of the 860 files spend
 * about 10 s after their last test waiting on a PGlite timer (2,446 of 4,304 s of file time in run 50664113290), which
 * uses no CPU. More files at once fill that wait (8 at once: test steps 199-226 s, from 370-458 s; 6 at once: 204-341 s;
 * the one test 8 pushed over its wall-clock budget now runs in the quiet lane, see lanes). TEST_CONCURRENCY (CI sets it) adds --test-concurrency=<n> after the
 * part's --test flag: the same files run in the same separate processes, more of them side by side.
 */
export function withConcurrency(cmd, n) {
  const k = Number(n);
  if (!Number.isInteger(k) || k < 1 || k > 32) return cmd;
  return cmd.replace(/(^|\s)--test(?=\s|$)/, (m, pre) => `${pre}--test --test-concurrency=${k}`);
}

/**
 * cicd4: a test file that times its own code against a wall-clock budget (performance.now(), or an assertion on "ms <")
 * must not share the CPU with other files: under 8 files at once and the moved clock, ux1.test.ts's "ten years of
 * daily closes replay in well under a second" took 3,176 ms against its 3,000 ms budget (dispatch run 50665774605). Such
 * files run after the rest of the shard, one at a time.
 */
export const measuresWallClock = (text) => /performance\.now\(\)/.test(text) || /assert\.ok\([^;]*\bms\s*</.test(text);

/**
 * Splits one planned command into the main lane (at `concurrency`) and the quiet lane (wall-clock files, one at a time,
 * after it). `isQuiet(file)` says which; a command that cannot be split stays one lane. Every file stays in exactly one.
 */
export function lanes(cmd, concurrency, isQuiet) {
  const sp = splitPart(cmd);
  if (!sp || !isQuiet) return [withConcurrency(cmd, concurrency)];
  const quiet = sp.files.filter((f) => isQuiet(f));
  const rest = sp.files.filter((f) => !quiet.includes(f));
  const out = [];
  if (rest.length) out.push(withConcurrency([...sp.head, ...rest].join(" "), concurrency));
  if (quiet.length) out.push(withConcurrency([...sp.head, ...quiet].join(" "), 1));
  return out;
}

/** Whether a test file on disk measures wall-clock time (unreadable: no). */
export function quietFile(file, root = process.cwd()) {
  try {
    return measuresWallClock(readFileSync(join(root, file), "utf8"));
  } catch {
    return false;
  }
}

/** The timing reporter's flags, added after a part's --test flag when TEST_TIMINGS_DIR is set (TAP stays on stdout). */
export function withTimingReporter(cmd, out) {
  if (!out) return cmd;
  const rep = fileURLToPath(new URL("./test-timing-reporter.mjs", import.meta.url));
  return cmd.replace(/(^|\s)--test(?=\s|$)/, (m, pre) => `${pre}--test --test-reporter=tap --test-reporter-destination=stdout --test-reporter=${rep} --test-reporter-destination=${out}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const shard = parseShard(`${process.argv[2]}/${process.argv[3]}`);
  if (!shard) {
    console.error("usage: node scripts/test-shard.mjs <i> <n>");
    process.exit(2);
  }
  const list = parts(testScript());
  const timings = process.env.TEST_SHARD_PLAN === "node" ? null : readTimings();
  const dir = process.env.TEST_TIMINGS_DIR || "";
  if (dir) mkdirSync(dir, { recursive: true });
  let failed = 0;
  list.forEach((p, k) => {
    const planned = balancedCommand(p, shard, timings);
    if (planned == null) {
      console.log(`\n=== shard ${shard.i}/${shard.n}, part ${k + 1} of ${list.length}: no file of this part falls in this shard`);
      return;
    }
    lanes(planned, process.env.TEST_CONCURRENCY, quietFile).forEach((laneCmd, lane) => {
    const cmd = withTimingReporter(laneCmd, dir ? join(dir, `timings-${shard.i}-of-${shard.n}-part-${k + 1}${lane ? "-quiet" : ""}.json`) : "");
    console.log(`\n=== shard ${shard.i}/${shard.n}, part ${k + 1} of ${list.length}: ${cmd.slice(0, 140)}${cmd.length > 140 ? " …" : ""}`);
    // Every part runs even when an earlier one failed, so one run names every failing test.
    const r = spawnSync(cmd, { shell: true, stdio: "inherit" });
    if (r.status !== 0) failed += 1;
    });
  });
  console.log(`\nshard ${shard.i}/${shard.n}: ${failed ? `${failed} of ${list.length} parts failed` : `all ${list.length} parts passed`}`);
  process.exitCode = failed ? 1 : 0;
}
